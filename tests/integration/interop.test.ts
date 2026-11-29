import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { addLesson, addSection, createCourse, publishCourse } from "@/lib/services/courses";
import { completeLesson, enroll, getPlayer } from "@/lib/services/learning";
import { postAnnouncement, createDiscussionPost, listDiscussion } from "@/lib/services/admin";
import {
  applyStatementToProgress,
  getScormRuntime,
  handlePaymentWebhook,
  importScormPackage,
  listStatements,
  processOutbox,
  setScormCmi,
  storeStatement,
  verifyPaymentSignature,
} from "@/lib/services/interop";
import { askTutor } from "@/lib/services/tutor";
import { prisma } from "@/lib/db";
import { resetDb, seed, type Seeded } from "./helpers";

let s: Seeded;

beforeEach(async () => {
  await resetDb();
  s = await seed();
});

async function publishedCourse(content = "Lead time is the delay between ordering and delivery. Inventory buffers absorb demand spikes.") {
  const course = await createCourse(s.instructor, { title: "Operations" });
  const section = await addSection(s.instructor, course.id, "One");
  const lesson = await addLesson(s.instructor, section.id, { title: "Lead time", type: "text", content, durationMin: 10 });
  await publishCourse(s.instructor, course.id);
  return { course, lesson };
}

const manifest = `<?xml version="1.0"?>
<manifest identifier="PKG-1" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <organizations default="ORG-1"><organization identifier="ORG-1">
    <title>Safety</title><item identifier="I1" identifierref="R1"><title>Module</title></item>
  </organization></organizations>
  <resources><resource identifier="R1" type="webcontent" adlcp:scormtype="sco" href="launch.html" /></resources>
</manifest>`;

describe("xAPI", () => {
  it("stores valid statements, rejects invalid ones and can complete a lesson", async () => {
    const { course, lesson } = await publishedCourse();
    await enroll(s.learner, course.id);

    const statement = {
      actor: { mbox: "mailto:lee@acme.test" },
      verb: { id: "https://adlnet.gov/expapi/verbs/completed" },
      object: { id: `https://lms.test/lessons/${lesson.id}` },
      result: { completion: true, score: { scaled: 0.9 } },
    };
    const stored = await storeStatement(s.learner, statement);
    expect(stored.duplicate).toBe(false);

    const again = await storeStatement(s.learner, { ...statement, id: stored.statementId });
    expect(again.duplicate).toBe(true);
    expect(await listStatements(s.instructor)).toHaveLength(1);

    await applyStatementToProgress(s.learner, lesson.id, { ...statement, id: "stmt-2" });
    const player = await getPlayer(s.learner, course.id);
    expect(player.percent).toBe(100);

    await expect(storeStatement(s.learner, { actor: {}, verb: { id: "nope" }, object: {} })).rejects.toThrow(/verb/);
  });
});

describe("SCORM", () => {
  it("imports a manifest, refuses unknown CMI keys and completes the lesson on 'completed'", async () => {
    const { course, lesson } = await publishedCourse();
    await enroll(s.learner, course.id);

    const imported = await importScormPackage(s.instructor, { courseId: course.id, lessonId: lesson.id, manifestXml: manifest });
    expect(imported.manifest.launchHref).toBe("launch.html");

    await expect(setScormCmi(s.instructor, imported.registration.id, { "cmi.weird": "x" })).rejects.toThrow(/not writable/);

    const runtime = await setScormCmi(s.instructor, imported.registration.id, {
      "cmi.core.lesson_status": "completed",
      "cmi.core.score.raw": "88",
    });
    expect(runtime.completed).toBe(true);

    const registration = await prisma.scormRegistration.findUniqueOrThrow({ where: { id: imported.registration.id } });
    expect(registration.score).toBe(88);
    expect(registration.completedAt).not.toBeNull();

    const launch = await getScormRuntime(s.instructor, imported.registration.id);
    expect(launch.packageOriginConfigured).toBe(false);
    expect(launch.launchUrl).toBeNull();
  });
});

describe("payments", () => {
  it("verifies signatures, is idempotent and revokes access on refund", async () => {
    const { course } = await publishedCourse();
    const paidEvent = {
      id: "evt_paid_1",
      type: "payment.paid",
      data: { userId: s.learner.id, courseId: course.id, amountCents: 4900, currency: "USD" },
    };
    const body = JSON.stringify(paidEvent);

    const previousSecret = process.env.STRIPE_WEBHOOK_SECRET;
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
    const signature = createHmac("sha256", "whsec_test").update(body).digest("hex");
    expect(verifyPaymentSignature(body, signature)).toBe(true);
    expect(verifyPaymentSignature(body + " ", signature)).toBe(false);
    await expect(handlePaymentWebhook(body, "deadbeef")).rejects.toThrow(/signature/);

    const first = await handlePaymentWebhook(body, signature);
    expect(first.duplicate).toBe(false);
    const replay = await handlePaymentWebhook(body, signature);
    expect(replay.duplicate).toBe(true);

    const payment = await prisma.payment.findFirstOrThrow({ where: { providerId: "evt_paid_1" } });
    expect(payment.status).toBe("paid");
    const enrollment = await prisma.enrollment.findUniqueOrThrow({
      where: { userId_courseId: { userId: s.learner.id, courseId: course.id } },
    });
    expect(enrollment.status).toBe("active");

    const refundBody = JSON.stringify({
      id: "evt_refund_1",
      type: "payment.refunded",
      data: { userId: s.learner.id, courseId: course.id, amountCents: 4900, paymentId: payment.id },
    });
    await handlePaymentWebhook(
      refundBody,
      createHmac("sha256", "whsec_test").update(refundBody).digest("hex"),
    );
    const refunded = await prisma.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
    expect(refunded.status).toBe("refunded");
    await expect(completeLesson(s.learner, (await prisma.lesson.findFirstOrThrow({ where: { section: { courseId: course.id } } })).id, { manual: true })).rejects.toThrow(/refund/);

    if (previousSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = previousSecret;
  });
});

describe("outbox, announcements and discussion", () => {
  it("queues an announcement per active learner and drains it idempotently", async () => {
    const { course, lesson } = await publishedCourse();
    await enroll(s.learner, course.id);

    const announcement = await postAnnouncement(s.instructor, course.id, { title: "Welcome", body: "Starts Monday" });
    expect(announcement.title).toBe("Welcome");
    expect(await prisma.outbox.count({ where: { type: "announcement.email" } })).toBe(1);

    // Two queued messages: the enrollment welcome and the announcement.
    const drained = await processOutbox();
    expect(drained.sent).toBe(2);
    expect(await prisma.outbox.count({ where: { status: "pending" } })).toBe(0);

    const post = await createDiscussionPost(s.learner, lesson.id, "Question about lead times?");
    expect((await listDiscussion(lesson.id))[0]?.author).toBe("Lee Learner");
    expect(post.body).toContain("lead times");
  });
});

describe("grounded tutor", () => {
  it("answers from the lesson with citations and refuses off-topic questions", async () => {
    const { course } = await publishedCourse();
    await enroll(s.learner, course.id);

    const answer = await askTutor(s.learner, course.id, "What is lead time?");
    expect(answer.refused).toBe(false);
    expect(answer.answer.toLowerCase()).toContain("lead time");
    expect(answer.citations[0]?.lessonTitle).toBe("Lead time");

    const offTopic = await askTutor(s.learner, course.id, "How do I bake sourdough bread?");
    expect(offTopic.refused).toBe(true);
    expect(offTopic.citations).toEqual([]);
  });

  it("enforces the daily usage cap", async () => {
    const { course } = await publishedCourse();
    await enroll(s.learner, course.id);
    const day = new Date().toISOString().slice(0, 10);
    await prisma.tutorUsage.create({ data: { userId: s.learner.id, day, count: 40 } });
    await expect(askTutor(s.learner, course.id, "What is lead time?")).rejects.toThrow(/limit/);
  });
});
