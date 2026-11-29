export const ROLES = ["owner", "admin", "instructor", "ta", "learner"] as const;
export type Role = (typeof ROLES)[number];

export type Action =
  | "content:read"
  | "course:create"
  | "course:update"
  | "course:publish"
  | "course:delete"
  | "enrollment:manage"
  | "grade:write"
  | "report:read"
  | "member:manage"
  | "org:manage";

const ALL: Action[] = [
  "content:read",
  "course:create",
  "course:update",
  "course:publish",
  "course:delete",
  "enrollment:manage",
  "grade:write",
  "report:read",
  "member:manage",
  "org:manage",
];

const PERMISSIONS: Record<Role, readonly Action[]> = {
  owner: ALL,
  admin: ALL,
  instructor: ["content:read", "course:create", "course:update", "course:publish", "enrollment:manage", "grade:write", "report:read"],
  ta: ["content:read", "grade:write", "report:read"],
  learner: ["content:read"],
};

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

/** Deny by default: an unknown role or action grants nothing. */
export function can(role: string, action: Action): boolean {
  if (!isRole(role)) return false;
  return PERMISSIONS[role].includes(action);
}

/** Tenant scope check for every resource read/write. */
export function sameOrg(userOrgId: string, resourceOrgId: string): boolean {
  return userOrgId.length > 0 && userOrgId === resourceOrgId;
}

/**
 * Instructors may only manage their own courses; admins/owners may manage any
 * course in their org. TAs cannot manage courses at all.
 */
export function canManageCourse(role: string, userId: string, courseInstructorId: string): boolean {
  if (role === "owner" || role === "admin") return true;
  if (role === "instructor") return userId === courseInstructorId;
  return false;
}

export function lessonVisibleTo(input: {
  isPreview: boolean;
  enrolled: boolean;
  released: boolean;
  role: string;
}): boolean {
  if (can(input.role, "course:update")) return true;
  if (input.isPreview) return true;
  return input.enrolled && input.released;
}
