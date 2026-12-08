import { afterAll, beforeEach, vi } from "vitest";
import { resetDb } from "../helpers/db";

// Route handlers call `connection()` to opt out of prerendering. Outside a Next.js request it has nothing to do.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await globalThis.__nfilterPool?.end();
  globalThis.__nfilterPool = undefined;
});
