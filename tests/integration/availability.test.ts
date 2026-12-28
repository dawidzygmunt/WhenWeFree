import { describe, expect, it, vi } from "vitest";
import { getAllSlots } from "@/lib/availability";
import { prisma } from "@/lib/prisma";
import { MAX_SLOTS } from "@/lib/validations";
import { api, joinAs, seedEvent } from "../support/api";

const slot = (date: string, time: number) => ({ date, time });
const first = slot("2027-01-10", 960);
const last = slot("2027-01-12", 1050);

const stored = async () =>
  (await prisma.availability.findMany({ orderBy: [{ date: "asc" }, { startTime: "asc" }] })).map(
    (a) => ({
      date: a.date.toISOString().slice(0, 10),
      time: a.startTime,
      end: a.endTime,
    })
  );

async function setup() {
  const { slug } = await seedEvent();
  return { slug, jan: await joinAs(slug, "Jan") };
}

describe("PUT /api/events/[slug]/availability", () => {
  it("replaces the previous selection", async () => {
    const { slug, jan } = await setup();
    await api.save(slug, { ...jan, slots: [first] });
    expect((await api.save(slug, { ...jan, slots: [last] })).status).toBe(200);
    expect(await stored()).toEqual([{ ...last, end: 1080 }]);
    await api.save(slug, { ...jan, slots: [] });
    expect(await stored()).toEqual([]);
  });

  it("does not touch other participants", async () => {
    const { slug, jan } = await setup();
    const ewa = await joinAs(slug, "Ewa");
    await api.save(slug, { ...ewa, slots: [first] });
    await api.save(slug, { ...jan, slots: [] });
    expect(await stored()).toHaveLength(1);
  });

  it("requires the participant's own token", async () => {
    const { slug, jan } = await setup();
    const ewa = await joinAs(slug, "Ewa");
    const other = await seedEvent();
    await api.save(slug, { ...jan, slots: [first] });

    const attempts = [
      api.save(slug, { ...jan, token: "wrong", slots: [] }),
      api.save(slug, { ...jan, token: ewa.token, slots: [] }),
      api.save(slug, { ...jan, participantId: "missing", slots: [] }),
      api.save(other.slug, { ...jan, slots: [] }),
      api.save("missing", { ...jan, slots: [] }),
    ];
    for (const { status } of await Promise.all(attempts)) expect(status).toBe(403);
    expect(await stored()).toHaveLength(1);
  });

  it("refuses participants who have no token yet", async () => {
    const event = await seedEvent();
    const { id } = await prisma.participant.create({
      data: { name: "Stary", eventId: event.id },
    });
    const { status } = await api.save(event.slug, {
      participantId: id,
      token: "anything",
      slots: [],
    });
    expect(status).toBe(403);
  });

  it.each([
    ["day before the event", slot("2027-01-09", 960)],
    ["day after the event", slot("2027-01-13", 960)],
    ["too early", slot("2027-01-10", 930)],
    ["at the end time", slot("2027-01-10", 1080)],
    ["between slots", slot("2027-01-10", 975)],
    ["nonexistent day", slot("2027-02-31", 960)],
    ["fractional time", slot("2027-01-10", 960.5)],
  ])("rejects a slot: %s, and keeps the old selection", async (_, bad) => {
    const { slug, jan } = await setup();
    await api.save(slug, { ...jan, slots: [first] });
    expect((await api.save(slug, { ...jan, slots: [last, bad] })).status).toBe(400);
    expect(await stored()).toEqual([{ ...first, end: 990 }]);
  });

  it("ignores repeated slots", async () => {
    const { slug, jan } = await setup();
    expect((await api.save(slug, { ...jan, slots: [first, first] })).status).toBe(200);
    expect(await stored()).toHaveLength(1);
  });

  it("rejects incomplete, malformed and oversized requests", async () => {
    const { slug, jan } = await setup();
    const { token, participantId } = jan;
    const bodies = [
      {},
      { participantId, slots: [] },
      { token, slots: [] },
      { ...jan },
      { ...jan, slots: "x" },
      { ...jan, slots: Array(MAX_SLOTS + 1).fill(first) },
    ];
    for (const body of bodies) expect((await api.save(slug, body)).status).toBe(400);
    expect((await api.save(slug, null, { rawBody: "{" })).status).toBe(400);
  });

  it("runs simultaneous saves one after another", async () => {
    const { slug, jan } = await setup();
    for (let i = 0; i < 10; i++) {
      const results = await Promise.all([
        api.save(slug, { ...jan, slots: [first] }),
        api.save(slug, { ...jan, slots: [first, last] }),
        api.save(slug, { ...jan, slots: [last] }),
      ]);
      expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    }
  });

  it("keeps the old selection when saving fails halfway", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { slug, jan } = await setup();
    await api.save(slug, { ...jan, slots: [first] });
    // Makes the insert fail after the old slots were deleted
    await prisma.$executeRaw`ALTER TABLE "Availability" ADD CONSTRAINT "test_fail" CHECK ("startTime" <> 1050)`;
    try {
      expect((await api.save(slug, { ...jan, slots: [last] })).status).toBe(500);
    } finally {
      await prisma.$executeRaw`ALTER TABLE "Availability" DROP CONSTRAINT "test_fail"`;
    }
    expect(await stored()).toEqual([{ ...first, end: 990 }]);
  });

  it("saves the full grid of the largest possible event", async () => {
    const grid = {
      startDate: "2027-01-01",
      endDate: "2027-03-01",
      startTime: 0,
      endTime: 1440,
      slotDuration: 15,
    };
    const { slug } = await seedEvent({
      ...grid,
      startDate: new Date(grid.startDate),
      endDate: new Date(grid.endDate),
    });
    const jan = await joinAs(slug, "Jan");
    const slots = getAllSlots(grid);
    expect(slots).toHaveLength(MAX_SLOTS);
    expect((await api.save(slug, { ...jan, slots })).status).toBe(200);
    expect(await prisma.availability.count()).toBe(MAX_SLOTS);
  });

  it("limits saves per address", async () => {
    for (let i = 0; i < 300; i++) await api.save("x", {}, { ip: "192.0.2.9" });
    expect((await api.save("x", {}, { ip: "192.0.2.9" })).status).toBe(429);
  });
});

describe("GET /api/events/[slug]/availability", () => {
  it("returns the heatmap with names", async () => {
    const { slug, jan } = await setup();
    await api.save(slug, { ...jan, slots: [first] });
    expect(await api.getAvailability(slug)).toEqual({
      status: 200,
      body: {
        availability: { "2027-01-10": { 960: [jan.participantId] } },
        participantNames: { [jan.participantId]: "Jan" },
        totalParticipants: 1,
      },
    });
  });

  it("returns 404 for an unknown event and 500 when the database fails", async () => {
    expect((await api.getAvailability("missing")).status).toBe(404);
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(prisma.event, "findUnique").mockRejectedValue(new Error("db"));
    expect((await api.getAvailability("x")).status).toBe(500);
  });
});
