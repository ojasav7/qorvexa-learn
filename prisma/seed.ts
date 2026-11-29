export {};

/**
 * Demo seed. Idempotent: if the demo org exists it exits without touching data.
 * Run with `npm run seed` (after `npm run db:push`).
 */
process.env.DATABASE_URL ??= "file:./dev.db";
process.env.SESSION_SECRET ??= "seed-only-secret-seed-only-secret-32";
process.env.AI_TUTOR_ENABLED ??= "true";

const { prisma } = await import("../src/lib/db");
const { registerOrg, createUser } = await import("../src/lib/services/accounts");
const { createCourse, addSection, addLesson, publishCourse } = await import("../src/lib/services/courses");
const { createQuiz, addQuestion, startAttempt, submitAttempt } = await import("../src/lib/services/assessments");
const { enroll, completeLesson } = await import("../src/lib/services/learning");
const { createCohort, addCohortMember, postAnnouncement } = await import("../src/lib/services/admin");
const { createAssignment, submitAssignment, gradeSubmission } = await import("../src/lib/services/assignments");

const existing = await prisma.organization.findUnique({ where: { slug: "demo" } });
if (existing) {
  console.log("Demo organization already exists — nothing to do.");
  console.log("Sign in as admin@demo.test / Demo1234!");
  await prisma.$disconnect();
  process.exit(0);
}

const owner = await registerOrg({
  orgName: "Demo Academy",
  orgSlug: "demo",
  name: "Dana Owner",
  email: "admin@demo.test",
  password: "Demo1234!",
});

const instructor = await createUser(owner, {
  email: "tess@demo.test",
  name: "Tess Instructor",
  role: "instructor",
  password: "Demo1234!",
});
const lee = await createUser(owner, { email: "lee@demo.test", name: "Lee Learner", role: "learner", password: "Demo1234!" });
const mia = await createUser(owner, { email: "mia@demo.test", name: "Mia Learner", role: "learner", password: "Demo1234!" });
await createUser(owner, { email: "tao@demo.test", name: "Tao Assistant", role: "ta", password: "Demo1234!" });

const course = await createCourse(instructor, {
  title: "Supply Chain Fundamentals",
  summary: "How goods, information and money actually move — and where they get stuck.",
  description:
    "A practical introduction to supply chains: demand, lead time, inventory, cross-docking and the metrics that reveal trouble before your customers do.",
  priceCents: 4900,
  certificateValidityMonths: 24,
});

const foundations = await addSection(instructor, course.id, "Foundations");
const intro = await addLesson(instructor, foundations.id, {
  title: "What a supply chain is",
  type: "text",
  durationMin: 8,
  content:
    "A supply chain is the network that turns raw materials into something a customer will pay for. Every link holds inventory, does work, and adds delay.\n\nThree numbers explain most of the behaviour you will see:\n\n1. Demand — how much customers want, and how much that changes week to week.\n2. Lead time — how long it takes an order to become available stock.\n3. Safety stock — the buffer you hold because the first two are never certain.\n\nWhen lead time grows, safety stock must grow with it. That is why a small port delay becomes a warehouse full of extra pallets a month later.",
});
const video = await addLesson(instructor, foundations.id, {
  title: "A tour of a distribution centre",
  type: "video",
  durationMin: 6,
  videoUrl: "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
  content: "Watch how inbound goods are received, staged and put away. Notice where inventory waits.",
});

const operations = await addSection(instructor, course.id, "Operations");
const quizLesson = await addLesson(instructor, operations.id, {
  title: "Knowledge check: flow and buffers",
  type: "quiz",
  durationMin: 10,
});
const quiz = await createQuiz(instructor, quizLesson.id, { passPercent: 70, timeLimitMin: 10, maxAttempts: 3 });
const question1 = await addQuestion(instructor, quiz.id, {
  prompt: "Which practice moves goods directly from inbound to outbound without putaway?",
  type: "single",
  options: ["Cross-docking", "Cycle counting", "Batch picking"],
  correct: ["Cross-docking"],
  explanation: "Cross-docking removes the putaway and picking steps entirely.",
});
const question2 = await addQuestion(instructor, quiz.id, {
  prompt: "Safety stock protects against demand variability and lead-time uncertainty.",
  type: "truefalse",
  options: ["true", "false"],
  correct: ["true"],
  explanation: "Both sources of uncertainty are exactly what a buffer absorbs.",
});
const fillRate = await addLesson(instructor, operations.id, {
  title: "Reading a fill-rate report",
  type: "text",
  durationMin: 7,
  content:
    "Fill rate is the share of demand you satisfied from stock. A 96% fill rate sounds good until you learn which 4% missed: if it is your largest account, the revenue impact is not 4%.\n\nAlways pair fill rate with:\n\n- stockout days per SKU,\n- backorder age,\n- expedite spend.\n\nA metric without its cost is a story, not a control.",
});

const assignmentLesson = await addLesson(instructor, operations.id, {
  title: "Assignment: fill-rate memo",
  type: "assignment",
  durationMin: 20,
  content: "Write a one-page memo to a warehouse director explaining what their 96% fill rate does and does not tell them.",
});
await createAssignment(instructor, assignmentLesson.id, {
  title: "Fill-rate memo",
  instructions:
    "Write one page (300–500 words). Name the metric, name its cost, and recommend one action. Use the course language: fill rate, stockout days, backorder age, expedite spend.",
  dueAt: new Date(Date.now() + 7 * 86_400_000),
});

await publishCourse(instructor, course.id);

// A second, free course so the catalog is not a single card.
const pricing = await createCourse(instructor, {
  title: "Pricing for Operators",
  summary: "Turn cost-to-serve into prices that survive a bad quarter.",
  priceCents: 0,
});
const pricingSection = await addSection(instructor, pricing.id, "Unit economics");
await addLesson(instructor, pricingSection.id, {
  title: "Contribution margin, not markup",
  type: "text",
  durationMin: 5,
  content: "Markup protects a percentage. Contribution margin protects the business. Start from the cash each order leaves behind.",
});
await publishCourse(instructor, pricing.id);

// The paid course needs a settled payment before enrollment (same rule the app enforces).
for (const [index, learner] of [lee, mia].entries()) {
  await prisma.payment.create({
    data: {
      orgId: owner.orgId,
      userId: learner.id,
      courseId: course.id,
      amountCents: course.priceCents,
      providerId: `seed-${course.id}-${index}`,
    },
  });
}
await enroll(lee, course.id);
await enroll(mia, course.id);
await enroll(lee, pricing.id);

await completeLesson(lee, intro.id, { watchedPercent: 100, manual: true });
await completeLesson(lee, video.id, { watchedPercent: 100 });
await submitAssignment(lee, assignmentLesson.id, {
  content:
    "A 96% fill rate hides which demand missed. Our largest account drove 60% of the 4% gap, so revenue at risk is far above 4%. Stockout days rose from 3 to 11 and expedite spend doubled. Recommendation: ring-fence 2 weeks of safety stock for the top five SKUs and report fill rate by account tier, not just in aggregate.",
});

// Mia finishes the course through the real timer + grading path, earning a certificate.
await completeLesson(mia, intro.id, { watchedPercent: 100, manual: true });
await completeLesson(mia, video.id, { watchedPercent: 100 });
const attempt = await startAttempt(mia, quizLesson.id);
await submitAttempt(mia, attempt.attemptId, { [question1.id]: "Cross-docking", [question2.id]: "true" });
const miaSubmission = await submitAssignment(mia, assignmentLesson.id, {
  content:
    "Fill rate alone is not a control. Pair it with stockout days by account tier, backorder age and expedite spend. Recommendation: report fill rate weekly by tier and hold two weeks of safety stock for the five SKUs that caused 80% of stockout days.",
});
await gradeSubmission(instructor, miaSubmission.id, { score: 95, feedback: "Clear recommendation. Name the cost of the gap explicitly next time." });
await completeLesson(mia, fillRate.id, { watchedPercent: 100, manual: true });

const cohort = await createCohort(instructor, course.id, { name: "Autumn cohort", seats: 25 });
await addCohortMember(instructor, cohort.id, mia.email);
await postAnnouncement(instructor, course.id, {
  title: "Welcome to Supply Chain Fundamentals",
  body: "Start with the foundations section, then take the knowledge check. The pass mark is 70%.",
});

console.log("Seeded Demo Academy.");
console.log("  owner      admin@demo.test / Demo1234!");
console.log("  instructor tess@demo.test  / Demo1234!");
console.log("  learner    lee@demo.test   / Demo1234!");
console.log("  learner    mia@demo.test   / Demo1234! (completed, certificate issued)");
console.log(`Course: /courses/${course.slug}`);

await prisma.$disconnect();
