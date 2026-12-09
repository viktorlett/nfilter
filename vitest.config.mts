import path from "node:path";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

const env = loadEnv("test", process.cwd(), "");
const TEST_DATABASE_URL =
  env.TEST_DATABASE_URL ?? "mysql://nfilter:nfilter@localhost:3306/nfilter_test?allowPublicKeyRetrieval=true";

const shared = {
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // `server-only` throws outside the Next.js server bundle; it is a no-op in tests.
      "server-only": path.resolve(import.meta.dirname, "tests/setup/empty.ts"),
    },
  },
};

export default defineConfig({
  test: {
    projects: [
      {
        ...shared,
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        ...shared,
        test: {
          name: "api",
          include: ["tests/api/**/*.test.ts"],
          environment: "node",
          env: { DATABASE_URL: TEST_DATABASE_URL, MOCK_PROVIDER_LOG: "off" },
          globalSetup: ["tests/setup/global-db.ts"],
          setupFiles: ["tests/setup/api.ts"],
          // Every API test file shares one MySQL test database, so files run one at a time.
          fileParallelism: false,
        },
      },
    ],
  },
});
