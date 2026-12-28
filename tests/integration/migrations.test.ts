import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { TEST_DATABASE_URL } from "../support/database";

const root = path.resolve("prisma/migrations");
const [init, tokenAndDates] = readdirSync(root)
  .filter((name) => /^\d+_/.test(name))
  .sort()
  .map((name) => readFileSync(path.join(root, name, "migration.sql"), "utf8"));

const db = new Client({ connectionString: TEST_DATABASE_URL });

beforeAll(async () => {
  await db.connect();
  await db.query("DROP SCHEMA IF EXISTS migration_test CASCADE");
  await db.query("CREATE SCHEMA migration_test");
  await db.query("SET search_path TO migration_test");
});

afterAll(async () => {
  await db.query("DROP SCHEMA migration_test CASCADE");
  await db.end();
});

it("keeps the calendar days of data saved before dates became DATE", async () => {
  await db.query(init);
  await db.query(`
    INSERT INTO "User" VALUES ('u', 'c', 'a@example.com', NULL, now(), now());
    INSERT INTO "Event" VALUES ('e', 's', 'T', NULL, '2027-01-10', '2027-01-12',
      960, 1080, 30, 'Europe/Warsaw', now(), now(), 'u');
    INSERT INTO "Participant" VALUES ('p', 'Jan', now(), now(), 'e');
    INSERT INTO "Availability" VALUES ('a', '2027-01-11', 960, 990, now(), now(), 'p');
  `);

  await db.query(tokenAndDates);

  const { rows } = await db.query(`
    SELECT "startDate"::text, "endDate"::text, "date"::text, "editTokenHash"
    FROM "Event", "Participant", "Availability"
  `);
  expect(rows).toEqual([
    {
      startDate: "2027-01-10",
      endDate: "2027-01-12",
      date: "2027-01-11",
      editTokenHash: null,
    },
  ]);
});
