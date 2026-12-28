import { parseISO } from "date-fns";
import type { AvailabilityHeatmapData, TimeSlot } from "@/types";
import { generateDateRange, generateTimeSlots, getDateKey } from "@/lib/time-utils";

export interface EventGrid {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  startTime: number;
  endTime: number;
  slotDuration: number;
}

/** Whether the slot is one of the cells of the event's grid. */
export function isSlotInGrid(grid: EventGrid, slot: TimeSlot): boolean {
  return (
    // ISO dates sort chronologically as strings
    slot.date >= grid.startDate &&
    slot.date <= grid.endDate &&
    slot.time >= grid.startTime &&
    slot.time < grid.endTime &&
    (slot.time - grid.startTime) % grid.slotDuration === 0
  );
}

export function getAllSlots(grid: EventGrid): TimeSlot[] {
  const times = generateTimeSlots(grid.startTime, grid.endTime, grid.slotDuration);
  return generateDateRange(parseISO(grid.startDate), parseISO(grid.endDate)).flatMap(
    (day) => times.map((time) => ({ date: getDateKey(day), time }))
  );
}

export function dedupeSlots(slots: TimeSlot[]): TimeSlot[] {
  return [...new Map(slots.map((s) => [`${s.date}:${s.time}`, s])).values()];
}

/**
 * Slots saved by one participant. Slots outside the grid (saved before the API
 * validated them) are dropped, because the API would reject them on the next save.
 */
export function getParticipantSlots(
  grid: EventGrid,
  availability: AvailabilityHeatmapData,
  participantId: string
): TimeSlot[] {
  return Object.entries(availability).flatMap(([date, times]) =>
    Object.entries(times)
      .filter(([, ids]) => ids.includes(participantId))
      .map(([time]) => ({ date, time: Number(time) }))
      .filter((slot) => isSlotInGrid(grid, slot))
  );
}
