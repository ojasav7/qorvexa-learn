import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { addLesson, addSection, createCourse } from "@/lib/services/courses";
import { addCohortMember, createCohort, listAudit, listCohorts } from "@/lib/services/admin";
import { createUser, listUsers, updateMemberRole } from "@/lib/services/accounts";
import { resetDb, seed } from "./helpers";

beforeEach(resetDb);

async function courseForCohorts() {
  const seeded = await seed();
  const course = await createCourse(seeded.instructor, { title: "Cohort course", priceCents: 0 });
  const section = await addSection(seeded.instructor, course.id, "Only week");
  await addLesson(seeded.instructor, section.id, { title: "Intro", type: "text", content: "Hello" });
  return { ...seeded, course };
}

describe("cohort admin", () => {
  it("creates a cohort, adds a member and enrolls them from the cohort source", async () => {
    const { instructor, learner, course } = await courseForCohorts();
    const cohort = await createCohort(instructor, course.id, { name: "Autumn", seats: 5 });
    expect(cohort.seats).toBe(5);

    const member = await addCohortMember(instructor, cohort.id, learner.email);
    expect(member.userId).toBe(learner.id);

    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_courseId: { userId: learner.id, courseId: course.id } },
    });
    expect(enrollment?.source).toBe("cohort");
    expect(enrollment?.status).toBe("active");

    const cohorts = await listCohorts(instructor, course.id);
    expect(cohorts).toHaveLength(1);
    expect(cohorts[0]?._count.members).toBe(1);
    expect(cohorts[0]?.members[0]?.user.email).toBe(learner.email);
  });

  it("enforces seats, unknown emails and tenant scope", async () => {
    const { owner, instructor, learner, other, course } = await courseForCohorts();
    const single = await createCohort(instructor, course.id, { name: "Single seat", seats: 1 });
    await addCohortMember(instructor, single.id, learner.email);

    await createUser(owner, {
      email: `waiting-${Date.now()}@acme.test`,
      name: "Waiting Learner",
      role: "learner",
      password: "Password123!",
    });
    const waiting = (await listUsers(owner)).find((user) => user.name === "Waiting Learner");
    await expect(addCohortMember(instructor, single.id, waiting!.email)).rejects.toMatchObject({ status: 409 });

    await expect(addCohortMember(instructor, single.id, "nobody@acme.test")).rejects.toMatchObject({ status: 404 });
    await expect(addCohortMember(other, single.id, learner.email)).rejects.toMatchObject({ status: 404 });
    await expect(listCohorts(other, course.id)).rejects.toMatchObject({ status: 404 });
  });

  it("refuses empty cohort names and keeps learners out", async () => {
    const { instructor, learner, course } = await courseForCohorts();
    await expect(createCohort(instructor, course.id, { name: "   " })).rejects.toMatchObject({ status: 400 });
    await expect(createCohort(learner, course.id, { name: "Sneaky" })).rejects.toMatchObject({ status: 403 });
  });
});

describe("team roles", () => {
  it("changes a role and records it in the org audit log with the actor", async () => {
    const { owner, learner } = await seed();
    await updateMemberRole(owner, learner.id, "instructor");

    const updated = await prisma.user.findUnique({ where: { id: learner.id } });
    expect(updated?.role).toBe("instructor");

    const entries = await listAudit(owner, 50);
    const roleChange = entries.find((entry) => entry.action === "member.role_changed");
    expect(roleChange?.actor.name).toBe(owner.name);
    expect(roleChange?.meta).toContain("instructor");
  });

  it("keeps non-managers and other organizations out", async () => {
    const { instructor, learner, other, owner } = await seed();
    await expect(updateMemberRole(instructor, learner.id, "admin")).rejects.toMatchObject({ status: 403 });
    await expect(updateMemberRole(other, learner.id, "admin")).rejects.toMatchObject({ status: 404 });
    await expect(updateMemberRole(owner, learner.id, "owner")).resolves.toBeUndefined();
  });
});

describe("audit log", () => {
  it("is scoped to the caller's organization", async () => {
    const { owner, other } = await seed();
    const mine = await listAudit(owner, 100);
    const theirs = await listAudit(other, 100);

    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((entry) => entry.orgId === owner.orgId)).toBe(true);
    expect(theirs.every((entry) => entry.orgId === other.orgId)).toBe(true);
    expect(theirs.some((entry) => entry.orgId === owner.orgId)).toBe(false);
  });

  it("requires report permission", async () => {
    const { learner } = await seed();
    await expect(listAudit(learner, 10)).rejects.toMatchObject({ status: 403 });
  });
});
