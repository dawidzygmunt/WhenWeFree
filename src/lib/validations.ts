import { differenceInCalendarDays, parseISO } from "date-fns";
import { z } from "zod";

export const MAX_EVENT_DAYS = 60;
export const MAX_PARTICIPANTS = 100;
// Full grid of the longest event with the shortest slots
export const MAX_SLOTS = MAX_EVENT_DAYS * 24 * 4;

/** YYYY-MM-DD that exists in the calendar (rejects e.g. 2027-02-31). */
function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const createEventSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Tytuł jest wymagany")
      .max(100, "Tytuł może mieć maksymalnie 100 znaków"),
    description: z
      .string()
      .max(500, "Opis może mieć maksymalnie 500 znaków")
      .optional(),
    startDate: z.string().refine(isCalendarDate, "Nieprawidłowa data początkowa"),
    endDate: z.string().refine(isCalendarDate, "Nieprawidłowa data końcowa"),
    startTime: z
      .number()
      .int()
      .min(0, "Godzina początkowa musi być między 0:00 a 23:59")
      .max(1439, "Godzina początkowa musi być między 0:00 a 23:59"),
    // 1440 = 24:00, the end of the day
    endTime: z
      .number()
      .int()
      .min(1, "Godzina końcowa musi być między 0:01 a 24:00")
      .max(1440, "Godzina końcowa musi być między 0:01 a 24:00"),
    slotDuration: z
      .number()
      .refine(
        (val) => [15, 30, 60].includes(val),
        "Czas trwania slotu musi wynosić 15, 30 lub 60 minut"
      )
      .optional(),
    timezone: z.string().refine(isTimeZone, "Nieprawidłowa strefa czasowa").optional(),
  })
  .refine((data) => data.startDate <= data.endDate, {
    message: "Data końcowa musi być późniejsza lub równa dacie początkowej",
    path: ["endDate"],
  })
  .refine(
    (data) =>
      differenceInCalendarDays(parseISO(data.endDate), parseISO(data.startDate)) <
      MAX_EVENT_DAYS,
    {
      message: `Wydarzenie może trwać maksymalnie ${MAX_EVENT_DAYS} dni`,
      path: ["endDate"],
    }
  )
  .refine((data) => data.startTime < data.endTime, {
    message: "Godzina końcowa musi być późniejsza niż godzina początkowa",
    path: ["endTime"],
  });

export const createParticipantSchema = z.object({
  name: z
    .string()
    .trim()
    .normalize("NFC")
    .min(1, "Imię jest wymagane")
    .max(50, "Imię może mieć maksymalnie 50 znaków")
    .regex(/^[\p{L}\p{M}\p{N}\s'’.-]+$/u, "Imię zawiera niedozwolone znaki"),
});

export const timeSlotSchema = z.object({
  date: z.string().refine(isCalendarDate, "Nieprawidłowa data slotu"),
  time: z.number().int().min(0).max(1439),
});

export const updateAvailabilitySchema = z.object({
  participantId: z.string().min(1, "ID uczestnika jest wymagane"),
  token: z.string().min(1, "Brak uprawnień do edycji").max(200),
  slots: z.array(timeSlotSchema).max(MAX_SLOTS, "Zbyt wiele slotów"),
});

export type CreateEventInput = z.infer<typeof createEventSchema>;
export type CreateParticipantInput = z.infer<typeof createParticipantSchema>;
export type UpdateAvailabilityInput = z.infer<typeof updateAvailabilitySchema>;
