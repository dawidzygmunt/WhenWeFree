import { afterEach, describe, expect, it, vi } from "vitest";
import {
  dedupeSlots,
  getAllSlots,
  getParticipantSlots,
  isSlotInGrid,
} from "@/lib/availability";
import { utcDateKey } from "@/lib/time-utils";

const grid = {
  startDate: "2027-01-10",
  endDate: "2027-01-11",
  startTime: 960,
  endTime: 1020,
  slotDuration: 30,
};

afterEach(() => vi.unstubAllEnvs());

describe("getAllSlots", () => {
  it.each(["America/New_York", "Europe/Warsaw", "Pacific/Auckland"])(
    "keeps the event's days in %s",
    (tz) => {
      vi.stubEnv("TZ", tz);
      expect(getAllSlots(grid)).toEqual([
        { date: "2027-01-10", time: 960 },
        { date: "2027-01-10", time: 990 },
        { date: "2027-01-11", time: 960 },
        { date: "2027-01-11", time: 990 },
      ]);
      expect(utcDateKey(new Date("2027-01-10"))).toBe("2027-01-10");
    }
  );
});

describe("isSlotInGrid", () => {
  it("accepts every slot of the grid", () => {
    expect(getAllSlots(grid).every((slot) => isSlotInGrid(grid, slot))).toBe(true);
  });

  it.each([
    { date: "2027-01-09", time: 960 },
    { date: "2027-01-12", time: 960 },
    { date: "2027-01-10", time: 930 },
    { date: "2027-01-10", time: 1020 },
    { date: "2027-01-10", time: 975 },
  ])("rejects %o", (slot) => {
    expect(isSlotInGrid(grid, slot)).toBe(false);
  });
});

it("dedupeSlots removes repeated slots", () => {
  const slot = { date: "2027-01-10", time: 960 };
  expect(dedupeSlots([slot, { ...slot }])).toEqual([slot]);
});

it("getParticipantSlots returns only the participant's slots within the grid", () => {
  const availability = {
    "2027-01-09": { 960: ["a"] },
    "2027-01-10": { 960: ["a", "b"], 990: ["b"] },
  };
  expect(getParticipantSlots(grid, availability, "a")).toEqual([
    { date: "2027-01-10", time: 960 },
  ]);
});
