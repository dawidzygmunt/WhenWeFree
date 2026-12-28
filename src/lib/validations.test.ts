import { describe, expect, it } from "vitest";
import {
  createEventSchema,
  createParticipantSchema,
  timeSlotSchema,
} from "@/lib/validations";

const event = {
  title: "Piwo",
  startDate: "2027-01-10",
  endDate: "2027-01-12",
  startTime: 960,
  endTime: 1380,
};
const isValidEvent = (change: object) =>
  createEventSchema.safeParse({ ...event, ...change }).success;

describe("createEventSchema", () => {
  it("accepts an event that ends at 24:00", () => {
    expect(isValidEvent({ endTime: 1440 })).toBe(true);
    expect(isValidEvent({ endTime: 1441 })).toBe(false);
  });

  it("limits the length to 60 days", () => {
    expect(isValidEvent({ startDate: "2027-01-01", endDate: "2027-03-01" })).toBe(true);
    expect(isValidEvent({ startDate: "2027-01-01", endDate: "2027-03-02" })).toBe(false);
    expect(isValidEvent({ endDate: "9999-01-01" })).toBe(false);
  });

  it.each([
    { title: "   " },
    { endDate: "2027-01-09" },
    { startDate: "2027-13-45" },
    { startTime: 1380 },
    { startTime: 960.5 },
    { timezone: "Mars/Base" },
  ])("rejects %o", (change) => {
    expect(isValidEvent(change)).toBe(false);
  });
});

describe("createParticipantSchema", () => {
  it.each(["Zoë", "Müller", "O'Brien", "Łukasz", "Анна", "Jan 2", "J. Kowalska-Nowak"])(
    "accepts %s",
    (name) => {
      expect(createParticipantSchema.parse({ name })).toEqual({ name });
    }
  );

  it.each(["", "   ", "<b>x</b>", "a".repeat(51)])("rejects %j", (name) => {
    expect(createParticipantSchema.safeParse({ name }).success).toBe(false);
  });

  it("treats differently encoded names as the same", () => {
    expect(createParticipantSchema.parse({ name: " Zoe\u0308 " }).name).toBe("Zoë");
  });
});

describe("timeSlotSchema", () => {
  it.each([
    { date: "2027-02-31", time: 960 },
    { date: "2027-13-45", time: 960 },
    { date: "2027-01-10", time: 960.5 },
  ])("rejects %o", (slot) => {
    expect(timeSlotSchema.safeParse(slot).success).toBe(false);
  });
});
