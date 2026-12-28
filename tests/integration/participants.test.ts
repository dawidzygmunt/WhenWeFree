import { describe, expect, it, vi } from "vitest";
import { hashEditToken } from "@/lib/edit-token";
import { prisma } from "@/lib/prisma";
import { MAX_PARTICIPANTS } from "@/lib/validations";
import { api, joinAs, seedEvent } from "../support/api";

const silenceErrors = () => vi.spyOn(console, "error").mockImplementation(() => {});

describe("POST /api/events/[slug]/participants", () => {
  it("adds the participant and stores only the hash of the token", async () => {
    const { slug } = await seedEvent();
    const { status, body } = await api.join(slug, "  Zoë ");
    expect(status).toBe(201);
    expect(body.participant).toEqual({ id: expect.any(String), name: "Zoë" });

    const stored = await prisma.participant.findFirstOrThrow();
    expect(stored.editTokenHash).toBe(hashEditToken(body.token));
    expect(JSON.stringify(stored)).not.toContain(body.token);
  });

  it("refuses a taken name and leaves its owner's access intact", async () => {
    const { slug } = await seedEvent();
    const jan = await joinAs(slug, "Jan");
    const { status, body } = await api.join(slug, "Jan");
    expect(status).toBe(409);
    expect(body.token).toBeUndefined();
    expect((await api.save(slug, { ...jan, slots: [] })).status).toBe(200);
  });

  it("allows the same name in another event", async () => {
    const [a, b] = [await seedEvent(), await seedEvent()];
    await joinAs(a.slug, "Jan");
    expect((await api.join(b.slug, "Jan")).status).toBe(201);
  });

  it("lets exactly one of two simultaneous requests have the name", async () => {
    const { slug } = await seedEvent();
    for (let i = 0; i < 10; i++) {
      const results = await Promise.all([api.join(slug, `N${i}`), api.join(slug, `N${i}`)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    }
  });

  it("lets one person take over a participant from before edit tokens", async () => {
    const event = await seedEvent();
    const old = await prisma.participant.create({
      data: {
        name: "Stary",
        eventId: event.id,
        availabilities: {
          create: { date: new Date("2027-01-10"), startTime: 960, endTime: 990 },
        },
      },
    });

    const results = await Promise.all([
      api.join(event.slug, "Stary"),
      api.join(event.slug, "Stary"),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 201)?.body.participant.id).toBe(old.id);
    expect(await prisma.availability.count()).toBe(1);
  });

  it(`stops at ${MAX_PARTICIPANTS} participants`, async () => {
    const event = await seedEvent();
    await prisma.participant.createMany({
      data: Array.from({ length: MAX_PARTICIPANTS }, (_, i) => ({
        name: `P${i}`,
        eventId: event.id,
        editTokenHash: i === 0 ? null : "x",
      })),
    });
    const { status, body } = await api.join(event.slug, "Nowy");
    expect(status).toBe(409);
    expect(body.error).toMatch(/maksymalną liczbę/);
    // Taking over an existing participant adds nobody
    expect((await api.join(event.slug, "P0")).status).toBe(201);
  });

  it.each([undefined, 5, "", "   ", "<script>", "a".repeat(51)])(
    "rejects the name %j",
    async (name) => {
      const { slug } = await seedEvent();
      expect((await api.join(slug, name)).status).toBe(400);
      expect(await prisma.participant.count()).toBe(0);
    }
  );

  it("rejects malformed JSON and unknown events", async () => {
    const { slug } = await seedEvent();
    expect((await api.join(slug, "", { rawBody: "{" })).status).toBe(400);
    expect((await api.join("missing", "Jan")).status).toBe(404);
  });

  it("limits attempts per address", async () => {
    const { slug } = await seedEvent();
    for (let i = 0; i < 30; i++) await api.join(slug, "", { ip: "192.0.2.1" });
    expect((await api.join(slug, "Jan", { ip: "192.0.2.1" })).status).toBe(429);
    expect((await api.join(slug, "Jan", { ip: "192.0.2.2" })).status).toBe(201);
  });

  it("returns 500 when the database fails", async () => {
    silenceErrors();
    const { slug } = await seedEvent();
    vi.spyOn(prisma.participant, "create").mockRejectedValue(new Error("db"));
    expect((await api.join(slug, "Jan")).status).toBe(500);
  });
});

describe("GET /api/events/[slug]/participants", () => {
  it("lists participants in the order they joined", async () => {
    const { slug } = await seedEvent();
    for (const name of ["Zenek", "Ala", "Marek"]) await joinAs(slug, name);
    const { status, body } = await api.listParticipants(slug);
    expect(status).toBe(200);
    expect(body.participants.map((p: { name: string }) => p.name)).toEqual([
      "Zenek",
      "Ala",
      "Marek",
    ]);
    expect(Object.keys(body.participants[0]).sort()).toEqual(["createdAt", "id", "name"]);
  });

  it("returns 404 for an unknown event and 500 when the database fails", async () => {
    expect((await api.listParticipants("missing")).status).toBe(404);
    silenceErrors();
    vi.spyOn(prisma.event, "findUnique").mockRejectedValue(new Error("db"));
    expect((await api.listParticipants("x")).status).toBe(500);
  });
});
