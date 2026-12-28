import { Webhook } from "svix";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/webhooks/clerk/route";
import { prisma } from "@/lib/prisma";
import { seedEvent } from "../support/api";

const secret = `whsec_${Buffer.from("integration-test-secret").toString("base64")}`;
let requestHeaders = new Headers();

vi.mock("next/headers", () => ({ headers: async () => requestHeaders }));

async function send(
  type: string,
  data: object,
  { signedWith = secret, sentAt = new Date() } = {}
) {
  const payload = JSON.stringify({ type, data });
  requestHeaders = new Headers({
    "svix-id": "msg_1",
    "svix-timestamp": String(Math.floor(sentAt.getTime() / 1000)),
    "svix-signature": new Webhook(signedWith).sign("msg_1", sentAt, payload),
  });
  return POST(new Request("http://localhost", { method: "POST", body: payload }));
}

const email = (id: string, address: string) => ({ id, email_address: address });
const anna = {
  id: "anna",
  email_addresses: [email("e1", "anna@example.com")],
  primary_email_address_id: "e1",
  first_name: "Anna",
  last_name: "Nowak",
};

beforeEach(() => {
  vi.stubEnv("CLERK_WEBHOOK_SECRET", secret);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe("user.created and user.updated", () => {
  it("creates and then updates the user", async () => {
    expect((await send("user.created", anna)).status).toBe(200);
    expect(await prisma.user.findMany()).toMatchObject([
      { clerkId: "anna", email: "anna@example.com", name: "Anna Nowak" },
    ]);

    await send("user.updated", {
      ...anna,
      email_addresses: [email("e1", "new@example.com")],
      last_name: null,
    });
    expect(await prisma.user.findMany()).toMatchObject([
      { email: "new@example.com", name: "Anna" },
    ]);
  });

  it("uses the primary address, not the first one", async () => {
    await send("user.created", {
      ...anna,
      email_addresses: [email("e0", "old@example.com"), email("e1", "main@example.com")],
    });
    expect(await prisma.user.findMany()).toMatchObject([{ email: "main@example.com" }]);
  });

  it("replaces the placeholder of a user who created an event first", async () => {
    await prisma.user.create({
      data: { clerkId: "anna", email: "anna@placeholder.com" },
    });
    await send("user.created", anna);
    expect(await prisma.user.findMany()).toMatchObject([{ email: "anna@example.com" }]);
  });

  it("handles the same delivery twice", async () => {
    await send("user.created", anna);
    expect((await send("user.created", anna)).status).toBe(200);
    expect(await prisma.user.count()).toBe(1);
  });

  it("stores no name when Clerk has none and rejects a user without an e-mail", async () => {
    await send("user.created", { ...anna, first_name: null, last_name: null });
    expect((await prisma.user.findFirstOrThrow()).name).toBeNull();
    expect((await send("user.updated", { ...anna, email_addresses: [] })).status).toBe(400);
  });
});

describe("user.deleted", () => {
  it("deletes the user with their events, also when repeated", async () => {
    await seedEvent({}, "anna");
    await seedEvent({}, "other");
    expect((await send("user.deleted", { id: "anna" })).status).toBe(200);
    expect((await send("user.deleted", { id: "anna" })).status).toBe(200);
    expect(await prisma.user.findMany()).toMatchObject([{ clerkId: "other" }]);
    expect(await prisma.event.count()).toBe(1);
  });

  it("deletes nobody when the id is missing", async () => {
    await seedEvent({}, "anna");
    expect((await send("user.deleted", {})).status).toBe(200);
    expect(await prisma.user.count()).toBe(1);
  });

  it("fails when the database fails, so that Clerk retries", async () => {
    vi.spyOn(prisma.user, "deleteMany").mockRejectedValue(new Error("db"));
    await expect(send("user.deleted", { id: "anna" })).rejects.toThrow("db");
  });
});

describe("verification", () => {
  it("rejects a wrong signature and a replayed old request", async () => {
    const otherSecret = `whsec_${Buffer.from("another-secret").toString("base64")}`;
    const hourAgo = new Date(Date.now() - 3_600_000);
    expect((await send("user.created", anna, { signedWith: otherSecret })).status).toBe(400);
    expect((await send("user.created", anna, { sentAt: hourAgo })).status).toBe(400);
    expect(await prisma.user.count()).toBe(0);
  });

  it("rejects a request without signature headers", async () => {
    requestHeaders = new Headers();
    const response = await POST(new Request("http://localhost", { method: "POST", body: "{}" }));
    expect(response.status).toBe(400);
  });

  it("fails clearly when the secret is not configured", async () => {
    vi.stubEnv("CLERK_WEBHOOK_SECRET", "");
    expect((await send("user.created", anna)).status).toBe(500);
  });

  it("ignores other event types", async () => {
    expect((await send("session.created", { id: "s" })).status).toBe(200);
    expect(await prisma.user.count()).toBe(0);
  });
});
