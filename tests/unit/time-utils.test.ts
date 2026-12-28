import { describe, expect, it } from "vitest";
import * as time from "@/lib/time-utils";
import { cn } from "@/lib/utils";

describe("time conversion", () => {
  it.each([
    [0, "00:00"],
    [545, "09:05"],
    [1439, "23:59"],
    [1440, "24:00"],
  ])("%i minutes is %s", (minutes, text) => {
    expect(time.formatTimeForDisplay(minutes)).toBe(text);
    expect(time.minutesToTimeString(minutes)).toBe(text);
    expect(time.timeStringToMinutes(text)).toBe(minutes);
  });

  it.each([
    [0, "12:00 AM"],
    [545, "9:05 AM"],
    [720, "12:00 PM"],
    [1380, "11:00 PM"],
  ])("%i minutes is %s on a 12-hour clock", (minutes, text) => {
    expect(time.formatTimeForDisplay(minutes, "12h")).toBe(text);
  });
});

describe("generateTimeSlots", () => {
  it("excludes the end time", () => {
    expect(time.generateTimeSlots(960, 1050, 30)).toEqual([960, 990, 1020]);
    expect(time.generateTimeSlots(960, 960, 30)).toEqual([]);
  });
});

describe("dates", () => {
  const day = new Date(2027, 0, 9);

  it("formats in Polish", () => {
    expect(time.formatDateForDisplay(day)).toBe("sobota, 9 stycznia");
    expect(time.formatDateForDisplay("2027-01-09")).toBe("sobota, 9 stycznia");
    expect(time.formatShortDate(day)).toBe("sob. 9.01");
    expect(time.formatShortDate("2027-01-09")).toBe("sob. 9.01");
  });

  it("covers every day once, also across a clock change", () => {
    const days = time.generateDateRange(new Date(2027, 2, 27), new Date(2027, 2, 29));
    expect(days.map(time.getDateKey)).toEqual(["2027-03-27", "2027-03-28", "2027-03-29"]);
  });

  it("detects overlapping ranges, including shared ends", () => {
    const d = (n: number) => new Date(2027, 0, n);
    expect(time.dateRangesOverlap(d(1), d(3), d(3), d(5))).toBe(true);
    expect(time.dateRangesOverlap(d(1), d(2), d(3), d(5))).toBe(false);
  });
});

it("slot keys round-trip", () => {
  const slot = { date: "2027-01-09", time: 960 };
  expect(time.parseSlotKey(time.createSlotKey(slot.date, slot.time))).toEqual(slot);
  expect(time.createSlotKey(new Date(2027, 0, 9), 960)).toBe("2027-01-09:960");
  expect(time.getSlotEndTime(960, 30)).toBe(990);
});

it("cn lets later Tailwind classes win", () => {
  expect(cn("p-2", false, "p-4")).toBe("p-4");
});
