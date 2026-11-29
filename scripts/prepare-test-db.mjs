// Creates/updates the isolated test database so `vitest` never wipes demo data.
// SQLite paths in DATABASE_URL are resolved relative to prisma/schema.prisma.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";

mkdirSync(path.join(process.cwd(), "tests", ".tmp"), { recursive: true });

// Run the Prisma CLI with node directly: `npx` is a .cmd shim on Windows and
// cannot be spawned without a shell.
execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate"], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: "file:../tests/.tmp/test.db" },
});
