import { randomUUID } from "node:crypto";
import { test as base, expect, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E_DATABASE_URL } from "../support/database";

export const SLOT = "[data-time-slot]";

interface Fixtures {
  db: Client;
  /** Slug of a new event: 10-12 January 2027, 16:00-20:00, half-hour slots */
  slug: string;
  /** Slots saved on the server */
  savedSlots: () => Promise<string[]>;
}

export const test = base.extend<Fixtures>({
  // Every test is a separate client for the rate limit, and Clerk stays offline
  context: async ({ context }, provide) => {
    await context.setExtraHTTPHeaders({ "x-forwarded-for": randomUUID() });
    await context.route("https://clerk.example.com/**", (route) => route.abort());
    await provide(context);
  },
  db: async ({}, provide) => {
    const client = new Client({ connectionString: E2E_DATABASE_URL });
    await client.connect();
    await provide(client);
    await client.end();
  },
  slug: async ({ db }, provide) => {
    const id = randomUUID();
    await db.query(
      `INSERT INTO "User" ("id", "clerkId", "email", "updatedAt") VALUES ($1, $1, $1, now())`,
      [id]
    );
    await db.query(
      `INSERT INTO "Event" ("id", "slug", "title", "startDate", "endDate", "startTime", "endTime", "updatedAt", "creatorId")
       VALUES ($1, $1, 'Testowe spotkanie', '2027-01-10', '2027-01-12', 960, 1200, now(), $1)`,
      [id]
    );
    await provide(id);
  },
  savedSlots: async ({ db, slug }, provide) => {
    await provide(async () => {
      const { rows } = await db.query(
        `SELECT a."date"::text || ':' || a."startTime" AS slot FROM "Availability" a
         JOIN "Participant" p ON p."id" = a."participantId"
         WHERE p."eventId" = $1 ORDER BY a."date", a."startTime"`,
        [slug]
      );
      return rows.map((row) => row.slot);
    });
  },
});

export async function join(page: Page, slug: string, name = "Jan") {
  await page.goto(`/event/${slug}`);
  await page.getByLabel("Twoje imię").fill(name);
  await page.getByRole("button", { name: "Dołącz" }).click();
  await expect(page.getByText("Zalogowano jako:")).toBeVisible();
}

export const slot = (page: Page, key: string) => page.locator(`[data-time-slot="${key}"]`);
export const selected = (page: Page) => page.locator(`${SLOT}.bg-slot-available`);
export { expect };
