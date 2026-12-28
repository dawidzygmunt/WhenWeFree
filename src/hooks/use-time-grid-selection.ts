"use client";

import { useState, useCallback, useRef } from "react";

interface TimeSlot {
  date: string;
  time: number;
}

interface UseTimeGridSelectionOptions {
  onSelectionChange: (slots: TimeSlot[]) => void;
  existingSelection: Set<string>;
  disabled?: boolean;
  dates: string[]; // Array of date keys in order
  times: number[]; // Array of time slots in order
}

interface SelectionState {
  isSelecting: boolean;
  mode: "select" | "deselect";
  startSlot: { dateIndex: number; timeIndex: number } | null;
  endSlot: { dateIndex: number; timeIndex: number } | null;
}

// Touch tracking for distinguishing tap from scroll
interface TouchState {
  startX: number;
  startY: number;
  slotKey: string;
  moved: boolean;
}

const TOUCH_MOVE_THRESHOLD = 10; // pixels - if finger moves more than this, it's a scroll not a tap

export function createSlotKey(date: string, time: number): string {
  return `${date}:${time}`;
}

export function parseSlotKey(key: string): TimeSlot {
  const [date, timeStr] = key.split(":");
  return { date, time: parseInt(timeStr, 10) };
}

function getSlotIndices(
  slotKey: string,
  dates: string[],
  times: number[]
): { dateIndex: number; timeIndex: number } | null {
  const { date, time } = parseSlotKey(slotKey);
  const dateIndex = dates.indexOf(date);
  const timeIndex = times.indexOf(time);

  if (dateIndex === -1 || timeIndex === -1) return null;
  return { dateIndex, timeIndex };
}

function getSlotsInRectangle(
  start: { dateIndex: number; timeIndex: number },
  end: { dateIndex: number; timeIndex: number },
  dates: string[],
  times: number[]
): Set<string> {
  const slots = new Set<string>();

  const minDateIndex = Math.min(start.dateIndex, end.dateIndex);
  const maxDateIndex = Math.max(start.dateIndex, end.dateIndex);
  const minTimeIndex = Math.min(start.timeIndex, end.timeIndex);
  const maxTimeIndex = Math.max(start.timeIndex, end.timeIndex);

  for (let di = minDateIndex; di <= maxDateIndex; di++) {
    for (let ti = minTimeIndex; ti <= maxTimeIndex; ti++) {
      slots.add(createSlotKey(dates[di], times[ti]));
    }
  }

  return slots;
}

export function useTimeGridSelection({
  onSelectionChange,
  existingSelection,
  disabled = false,
  dates,
  times,
}: UseTimeGridSelectionOptions) {
  const [state, setState] = useState<SelectionState>({
    isSelecting: false,
    mode: "select",
    startSlot: null,
    endSlot: null,
  });

  const containerRef = useRef<HTMLDivElement>(null);

  // Touch uses tap-to-toggle, so dragging a finger can scroll the page
  const touchStateRef = useRef<TouchState | null>(null);

  const getSlotFromElement = useCallback((element: Element | null): string | null => {
    if (!element) return null;
    const slotElement = element.closest("[data-time-slot]");
    return slotElement?.getAttribute("data-time-slot") || null;
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (disabled) return;

      const slotKey = getSlotFromElement(e.target as Element);
      if (!slotKey) return;

      const indices = getSlotIndices(slotKey, dates, times);
      if (!indices) return;

      if (e.pointerType === "touch") {
        // A second finger means a gesture such as pinch zoom, not a tap
        touchStateRef.current = e.isPrimary
          ? { startX: e.clientX, startY: e.clientY, slotKey, moved: false }
          : null;
        return;
      }

      e.preventDefault();

      const mode = existingSelection.has(slotKey) ? "deselect" : "select";

      setState({
        isSelecting: true,
        mode,
        startSlot: indices,
        endSlot: indices,
      });

      // Capture pointer for smooth dragging
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    [disabled, existingSelection, getSlotFromElement, dates, times]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (e.pointerType === "touch") {
        const touch = touchStateRef.current;
        if (
          touch &&
          (Math.abs(e.clientX - touch.startX) > TOUCH_MOVE_THRESHOLD ||
            Math.abs(e.clientY - touch.startY) > TOUCH_MOVE_THRESHOLD)
        ) {
          touch.moved = true;
        }
        return;
      }

      if (!state.isSelecting || disabled) return;

      const element = document.elementFromPoint(e.clientX, e.clientY);
      const slotKey = getSlotFromElement(element);

      if (!slotKey) return;

      const indices = getSlotIndices(slotKey, dates, times);
      if (!indices) return;

      setState((prev) => ({
        ...prev,
        endSlot: indices,
      }));
    },
    [state.isSelecting, disabled, getSlotFromElement, dates, times]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent) => {
      if (e.pointerType === "touch") {
        const touch = touchStateRef.current;
        touchStateRef.current = null;
        if (!touch || touch.moved) return;

        const newSelection = new Set(existingSelection);
        if (!newSelection.delete(touch.slotKey)) newSelection.add(touch.slotKey);
        onSelectionChange(Array.from(newSelection).map(parseSlotKey));
        return;
      }

      if (!state.isSelecting || !state.startSlot || !state.endSlot) return;

      // Compute rectangle selection
      const rectangleSlots = getSlotsInRectangle(state.startSlot, state.endSlot, dates, times);

      // Apply selection/deselection
      const newSelection = new Set(existingSelection);

      rectangleSlots.forEach((slotKey) => {
        if (state.mode === "select") {
          newSelection.add(slotKey);
        } else {
          newSelection.delete(slotKey);
        }
      });

      // Convert to array and call callback
      const slots = Array.from(newSelection).map(parseSlotKey);
      onSelectionChange(slots);

      // Release pointer capture
      try {
        (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if already released
      }

      setState({
        isSelecting: false,
        mode: "select",
        startSlot: null,
        endSlot: null,
      });
    },
    [state, existingSelection, onSelectionChange, dates, times]
  );

  // Prevent context menu during selection
  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    if (state.isSelecting) {
      e.preventDefault();
    }
  }, [state.isSelecting]);

  // The browser took over the pointer, e.g. to scroll: drop the gesture
  const handlePointerCancel = useCallback(() => {
    touchStateRef.current = null;
    setState({
      isSelecting: false,
      mode: "select",
      startSlot: null,
      endSlot: null,
    });
  }, []);

  // Bulk selection functions for mobile
  const selectColumn = useCallback(
    (dateIndex: number) => {
      if (disabled || dateIndex < 0 || dateIndex >= dates.length) return;

      const dateKey = dates[dateIndex];
      const columnSlots = times.map((time) => createSlotKey(dateKey, time));

      // Check if all slots in column are already selected
      const allSelected = columnSlots.every((slot) => existingSelection.has(slot));

      const newSelection = new Set(existingSelection);
      if (allSelected) {
        // Deselect all in column
        columnSlots.forEach((slot) => newSelection.delete(slot));
      } else {
        // Select all in column
        columnSlots.forEach((slot) => newSelection.add(slot));
      }

      const slots = Array.from(newSelection).map(parseSlotKey);
      onSelectionChange(slots);
    },
    [disabled, dates, times, existingSelection, onSelectionChange]
  );

  const selectRow = useCallback(
    (timeIndex: number) => {
      if (disabled || timeIndex < 0 || timeIndex >= times.length) return;

      const time = times[timeIndex];
      const rowSlots = dates.map((dateKey) => createSlotKey(dateKey, time));

      // Check if all slots in row are already selected
      const allSelected = rowSlots.every((slot) => existingSelection.has(slot));

      const newSelection = new Set(existingSelection);
      if (allSelected) {
        // Deselect all in row
        rowSlots.forEach((slot) => newSelection.delete(slot));
      } else {
        // Select all in row
        rowSlots.forEach((slot) => newSelection.add(slot));
      }

      const slots = Array.from(newSelection).map(parseSlotKey);
      onSelectionChange(slots);
    },
    [disabled, dates, times, existingSelection, onSelectionChange]
  );

  // Select all rows within an hour (from startTimeIndex for slotsPerHour count)
  const selectHour = useCallback(
    (startTimeIndex: number, slotsPerHour: number) => {
      if (disabled) return;

      // Collect all slots in this hour
      const hourSlots: string[] = [];
      for (let i = 0; i < slotsPerHour && (startTimeIndex + i) < times.length; i++) {
        const time = times[startTimeIndex + i];
        dates.forEach((dateKey) => {
          hourSlots.push(createSlotKey(dateKey, time));
        });
      }

      // Check if all slots in hour are already selected
      const allSelected = hourSlots.every((slot) => existingSelection.has(slot));

      const newSelection = new Set(existingSelection);
      if (allSelected) {
        // Deselect all in hour
        hourSlots.forEach((slot) => newSelection.delete(slot));
      } else {
        // Select all in hour
        hourSlots.forEach((slot) => newSelection.add(slot));
      }

      const slots = Array.from(newSelection).map(parseSlotKey);
      onSelectionChange(slots);
    },
    [disabled, dates, times, existingSelection, onSelectionChange]
  );

  const selectAll = useCallback(() => {
    if (disabled) return;

    const allSlots: string[] = [];
    dates.forEach((dateKey) => {
      times.forEach((time) => {
        allSlots.push(createSlotKey(dateKey, time));
      });
    });

    const slots = allSlots.map(parseSlotKey);
    onSelectionChange(slots);
  }, [disabled, dates, times, onSelectionChange]);

  const clearAll = useCallback(() => {
    if (disabled) return;
    onSelectionChange([]);
  }, [disabled, onSelectionChange]);

  // Calculate slot state for rendering
  const getSlotState = useCallback(
    (slotKey: string): "empty" | "selected" | "selecting" | "deselecting" => {
      const isSelected = existingSelection.has(slotKey);

      if (state.isSelecting && state.startSlot && state.endSlot) {
        const previewSlots = getSlotsInRectangle(state.startSlot, state.endSlot, dates, times);
        const isInPreview = previewSlots.has(slotKey);

        if (isInPreview) {
          return state.mode === "select" ? "selecting" : "deselecting";
        }
      }

      return isSelected ? "selected" : "empty";
    },
    [state, existingSelection, dates, times]
  );

  return {
    containerRef,
    state,
    getSlotState,
    // Bulk selection functions
    selectColumn,
    selectRow,
    selectHour,
    selectAll,
    clearAll,
    handlers: {
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerUp,
      onPointerCancel: handlePointerCancel,
      onContextMenu: handleContextMenu,
    },
  };
}
