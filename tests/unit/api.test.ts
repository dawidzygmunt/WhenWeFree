import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { errorResponse, isUniqueViolation, parseBody, rateLimit } from "@/lib/api";

const post = (body: string, headers = {}) =>
  new Request("http://localhost", { method: "POST", body, headers });

describe("parseBody", () => {
  const schema = z.object({ n: z.number("to nie liczba") });

  it("returns valid data", async () => {
    expect(await parseBody(post('{"n":1,"extra":2}'), schema)).toEqual({ data: { n: 1 } });
  });

  it.each([
    ["{", "Nieprawidłowy format danych"],
    ["", "Nieprawidłowy format danych"],
    ['{"n":"x"}', "to nie liczba"],
  ])("answers 400 to %j", async (body, error) => {
    const { response } = await parseBody(post(body), schema);
    expect(response?.status).toBe(400);
    expect(await response?.json()).toEqual({ error });
  });
});

describe("rateLimit", () => {
  const from = (ip?: string) => post("{}", ip ? { "x-forwarded-for": ip } : {});

  it("counts per action and first forwarded address", () => {
    expect(rateLimit(from("1.1.1.1"), "a", 1)).toBeNull();
    expect(rateLimit(from("1.1.1.1, 9.9.9.9"), "a", 1)?.status).toBe(429);
    expect(rateLimit(from("1.1.1.1"), "b", 1)).toBeNull();
    expect(rateLimit(from("2.2.2.2"), "a", 1)).toBeNull();
  });

  it("still limits requests without an address", () => {
    expect(rateLimit(from(), "c", 1)).toBeNull();
    expect(rateLimit(from(), "c", 1)?.status).toBe(429);
  });
});

it("recognises only unique constraint errors", () => {
  expect(isUniqueViolation({ code: "P2002" })).toBe(true);
  for (const error of [{ code: "P2025" }, new Error("P2002"), null, "P2002"]) {
    expect(isUniqueViolation(error)).toBe(false);
  }
});

it("errorResponse sets the status and message", async () => {
  const response = errorResponse("Nie", 418);
  expect([response.status, await response.json()]).toEqual([418, { error: "Nie" }]);
});

describe("isRateLimited memory", () => {
  beforeEach(() => vi.resetModules());
  const HOUR = 3_600_000;

  it("drops expired entries first and keeps active ones", async () => {
    const { isRateLimited } = await import("@/lib/rate-limit");
    for (let i = 0; i < 9_999; i++) isRateLimited(`old${i}`, 1, 0);
    isRateLimited("active", 1, HOUR);
    isRateLimited("new", 1, HOUR);
    expect(isRateLimited("active", 1, HOUR)).toBe(true);
  });

  it("stays bounded when all entries are active", async () => {
    const { isRateLimited } = await import("@/lib/rate-limit");
    for (let i = 0; i < 10_001; i++) isRateLimited(`k${i}`, 1, 0);
    expect(isRateLimited("k10000", 1, 0)).toBe(true);
    expect(isRateLimited("k0", 1, 0)).toBe(false);
  });
});

describe("prisma client", () => {
  beforeEach(() => {
    vi.resetModules();
    delete (globalThis as { prisma?: unknown }).prisma;
  });
  afterEach(() => vi.unstubAllEnvs());

  it("fails clearly without DATABASE_URL", async () => {
    vi.stubEnv("DATABASE_URL", "");
    await expect(import("@/lib/prisma")).rejects.toThrow(/DATABASE_URL/);
  });

  it("is shared between reloads in development", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://localhost/x");
    const first = (await import("@/lib/prisma")).prisma;
    vi.resetModules();
    expect((await import("@/lib/prisma")).prisma).toBe(first);
  });
});
