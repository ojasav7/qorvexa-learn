import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    globalSetup: ["./tests/global-setup.ts"],
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 20_000,
    hookTimeout: 20_000,
    fileParallelism: false,
    env: {
      // Isolated test database created by scripts/prepare-test-db.mjs.
      DATABASE_URL: "file:../tests/.tmp/test.db",
      SESSION_SECRET: "vitest-session-secret-0123456789abcdef",
      AI_TUTOR_ENABLED: "true",
    },
  },
});
