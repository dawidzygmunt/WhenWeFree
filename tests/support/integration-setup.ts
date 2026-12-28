import { afterAll, afterEach, beforeEach, vi } from "vitest";
import { assertDisposable, TEST_DATABASE_URL } from "./database";
import { signIn } from "./auth";

assertDisposable(TEST_DATABASE_URL);
process.env.DATABASE_URL = TEST_DATABASE_URL;

// Clerk is the only thing replaced: handlers, validation and database are real
vi.mock("@clerk/nextjs/server", async () => {
  const { currentUserId } = await import("./auth");
  return { auth: async () => ({ userId: currentUserId() }) };
});

beforeEach(async () => {
  signIn(null);
  const { prisma } = await import("@/lib/prisma");
  // Everything else is removed by cascade
  await prisma.user.deleteMany();
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  const { prisma } = await import("@/lib/prisma");
  await prisma.$disconnect();
});
