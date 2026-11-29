import { execFileSync } from "node:child_process";

/**
 * Every suite runs against an isolated SQLite file, never prisma/dev.db.
 * Done in globalSetup so `npm test` is a single cross-platform command.
 */
export default function setup() {
  execFileSync(process.execPath, ["scripts/prepare-test-db.mjs"], { stdio: "inherit" });
}
