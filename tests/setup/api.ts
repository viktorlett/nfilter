import { afterAll, beforeEach, vi } from "vitest";
import { closeDb } from "@/lib/db";
import { resetLoginLimits } from "@/lib/login-limit";
import { createUser, setTestUser } from "../helpers/auth";
import { resetDb } from "../helpers/db";

// Route handlers call `connection()` to opt out of prerendering. Outside a Next.js request it has nothing to do.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

// Every test starts with an empty database and one signed-in user (tester@example.com) who owns a workspace.
// call() sends that user's session cookie unless the test passes its own `cookie`.
beforeEach(async () => {
  await resetDb();
  resetLoginLimits();
  setTestUser(await createUser("tester@example.com", { name: "Tester" }));
});

afterAll(async () => {
  await closeDb();
});
