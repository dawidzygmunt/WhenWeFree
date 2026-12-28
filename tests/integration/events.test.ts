import { describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { signIn } from "../support/auth";
import { api, joinAs, seedEvent, validEvent } from "../support/api";

const silenceErrors = () => vi.spyOn(console, "error").mockImplementation(() => {});

describe("POST /api/events", () => {
  it("requires signing in", async () => {
    expect((await api.createEvent(validEvent)).status).toBe(401);
    expect(await prisma.event.count()).toBe(0);
  });

  it("stores the event and returns plain dates", async () => {
    signIn("anna");
    const { status, body } = await api.createEvent({
      ...validEvent,
      title: "  Wyjście na piwo  ",
      description: "Opis",
      timezone: "America/New_York",
    });

    expect(status).toBe(201);
    expect(body.event).toMatchObject({
      ...validEvent,
      title: "Wyjście na piwo",
      description: "Opis",
      timezone: "America/New_York",
    });
    const stored = await prisma.event.findUniqueOrThrow({
      where: { slug: body.event.slug },
      include: { creator: true },
    });
    expect(stored.creator.clerkId).toBe("anna");
    expect(stored.startDate.toISOString()).toBe("2027-01-10T00:00:00.000Z");
  });

  it("fills in the defaults", async () => {
    signIn("anna");
    const { slotDuration, ...rest } = validEvent;
    const { body } = await api.createEvent(rest);
    expect(slotDuration).toBe(30);
    expect(body.event).toMatchObject({
      slotDuration: 30,
      timezone: "Europe/Warsaw",
      description: null,
    });
  });

  it("gives events with the same title different, URL-safe slugs", async () => {
    signIn("anna");
    const title = `Żółć & "Test" / ${"x".repeat(60)}`;
    const slugs = await Promise.all(
      [1, 2].map(async () => (await api.createEvent({ ...validEvent, title })).body.event.slug)
    );
    expect(slugs[0]).not.toBe(slugs[1]);
    for (const slug of slugs) expect(slug).toMatch(/^[\w-]{9,39}$/);
  });

  it("accepts a title without any latin letters", async () => {
    signIn("anna");
    const { status, body } = await api.createEvent({ ...validEvent, title: "Привет" });
    expect(status).toBe(201);
    expect((await api.getEvent(body.event.slug)).body.event.title).toBe("Привет");
  });

  it("reuses the existing user", async () => {
    signIn("anna");
    await prisma.user.create({ data: { clerkId: "anna", email: "anna@example.com" } });
    await api.createEvent(validEvent);
    expect(await prisma.user.findMany()).toMatchObject([{ email: "anna@example.com" }]);
  });

  it("handles a new user creating several events at once", async () => {
    signIn("anna");
    const results = await Promise.all(
      Array.from({ length: 5 }, () => api.createEvent(validEvent))
    );
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    expect(await prisma.user.count()).toBe(1);
  });

  it.each([
    [{ title: "" }, "Tytuł jest wymagany"],
    [{ endDate: "2027-01-01" }, /Data końcowa/],
    [{ endDate: "2027-06-01" }, /maksymalnie 60 dni/],
    [{ startTime: 1080 }, /Godzina końcowa/],
    [{ slotDuration: 45 }, /15, 30 lub 60/],
  ])("rejects %o with a readable message", async (change, message) => {
    signIn("anna");
    const { status, body } = await api.createEvent({ ...validEvent, ...change });
    expect(status).toBe(400);
    expect(body.error).toMatch(message);
    expect(await prisma.event.count()).toBe(0);
  });

  it("rejects malformed JSON", async () => {
    signIn("anna");
    expect((await api.createEvent(null, { rawBody: "{" })).status).toBe(400);
  });

  it("limits how many events a user creates per minute", async () => {
    signIn("spammer");
    for (let i = 0; i < 20; i++) {
      expect((await api.createEvent({})).status).toBe(400);
    }
    expect((await api.createEvent(validEvent)).status).toBe(429);
    signIn("someone-else");
    expect((await api.createEvent(validEvent)).status).toBe(201);
  });

  it("hides the details of an unexpected error", async () => {
    silenceErrors();
    signIn("anna");
    vi.spyOn(prisma.event, "create").mockRejectedValue(new Error("secret detail"));
    const { status, body } = await api.createEvent(validEvent);
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain("secret");
  });
});

describe("GET /api/events", () => {
  it("requires signing in", async () => {
    expect((await api.listEvents()).status).toBe(401);
  });

  it("is empty for a user without an account in the database", async () => {
    signIn("new");
    expect(await api.listEvents()).toEqual({ status: 200, body: { events: [] } });
  });

  it("returns only the user's events, newest first, with participant counts", async () => {
    const older = await seedEvent({ createdAt: new Date("2026-01-01") }, "anna");
    const newer = await seedEvent({ createdAt: new Date("2026-02-01") }, "anna");
    await seedEvent({}, "other");
    await joinAs(older.slug, "Jan");

    signIn("anna");
    const { body } = await api.listEvents();
    expect(body.events).toMatchObject([
      { slug: newer.slug, _count: { participants: 0 } },
      { slug: older.slug, startDate: "2027-01-10", _count: { participants: 1 } },
    ]);
    expect(body.events).toHaveLength(2);
  });

  it("returns 500 when the database fails", async () => {
    silenceErrors();
    signIn("anna");
    vi.spyOn(prisma.user, "findUnique").mockRejectedValue(new Error("db"));
    expect((await api.listEvents()).status).toBe(500);
  });
});

describe("GET /api/events/[slug]", () => {
  it("returns 404 for an unknown event", async () => {
    expect((await api.getEvent("missing")).status).toBe(404);
  });

  it("combines the availability of all participants", async () => {
    const { slug } = await seedEvent();
    const jan = await joinAs(slug, "Jan");
    const ewa = await joinAs(slug, "Ewa");
    await api.save(slug, { ...jan, slots: [{ date: "2027-01-10", time: 960 }] });
    await api.save(slug, {
      ...ewa,
      slots: [
        { date: "2027-01-10", time: 960 },
        { date: "2027-01-12", time: 1050 },
      ],
    });

    const { status, body } = await api.getEvent(slug);
    expect(status).toBe(200);
    expect(body.event).toMatchObject({ startDate: "2027-01-10", endDate: "2027-01-12" });
    expect(body.totalParticipants).toBe(2);
    expect(body.participants).toHaveLength(2);
    expect(body.availability["2027-01-10"][960].sort()).toEqual(
      [jan.participantId, ewa.participantId].sort()
    );
    expect(body.availability["2027-01-12"]).toEqual({ 1050: [ewa.participantId] });
  });

  it("does not reveal tokens, the owner or e-mail addresses", async () => {
    const { slug, creatorId } = await seedEvent();
    const { token } = await joinAs(slug, "Jan");
    const text = JSON.stringify((await api.getEvent(slug)).body);
    for (const secret of [token, creatorId, "owner@example.com", "Hash"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("returns 500 when the database fails", async () => {
    silenceErrors();
    vi.spyOn(prisma.event, "findUnique").mockRejectedValue(new Error("db"));
    expect((await api.getEvent("x")).status).toBe(500);
  });
});

describe("DELETE /api/events/[slug]", () => {
  it("lets the owner delete the event with everything in it", async () => {
    const { slug } = await seedEvent({}, "anna");
    const jan = await joinAs(slug, "Jan");
    await api.save(slug, { ...jan, slots: [{ date: "2027-01-10", time: 960 }] });

    signIn("anna");
    expect((await api.deleteEvent(slug)).status).toBe(200);
    expect(await prisma.event.count()).toBe(0);
    expect(await prisma.participant.count()).toBe(0);
    expect(await prisma.availability.count()).toBe(0);
    expect(await prisma.user.count()).toBe(1);
  });

  it("refuses everyone else", async () => {
    const { slug } = await seedEvent({}, "anna");
    await seedEvent({}, "other");

    expect((await api.deleteEvent(slug)).status).toBe(401);
    signIn("other");
    expect((await api.deleteEvent(slug)).status).toBe(403);
    signIn("no-account");
    expect((await api.deleteEvent(slug)).status).toBe(404);
    expect(await prisma.event.count({ where: { slug } })).toBe(1);
  });

  it("returns 404 for an unknown event", async () => {
    await seedEvent({}, "anna");
    signIn("anna");
    expect((await api.deleteEvent("missing")).status).toBe(404);
  });

  it("returns 500 when the database fails", async () => {
    silenceErrors();
    signIn("anna");
    vi.spyOn(prisma.user, "findUnique").mockRejectedValue(new Error("db"));
    expect((await api.deleteEvent("x")).status).toBe(500);
  });
});
