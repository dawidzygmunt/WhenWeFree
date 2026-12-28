import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { AvailabilityLegend } from "@/components/availability/availability-legend";
import { ParticipantList } from "@/components/availability/participant-list";
import { TimeGrid } from "@/components/availability/time-grid";
import type { TimeSlot } from "@/types";

type GridProps = Partial<React.ComponentProps<typeof TimeGrid>>;

/** Two days, 16:00-17:30 in half-hour slots */
function Grid({ onChange, initial = [], ...props }: GridProps & {
  onChange?: (slots: TimeSlot[]) => void;
  initial?: TimeSlot[];
}) {
  const [slots, setSlots] = useState(initial);
  return (
    <TimeGrid
      startDate="2027-01-10"
      endDate="2027-01-11"
      startTime={960}
      endTime={1050}
      slotDuration={30}
      selectedSlots={slots}
      onSelectionChange={(next) => {
        setSlots(next);
        onChange?.(next);
      }}
      {...props}
    />
  );
}

const cell = (key: string) => {
  const element = document.querySelector(`[data-time-slot="${key}"]`);
  if (!element) throw new Error(`no slot ${key}`);
  return element;
};
const selected = () =>
  [...document.querySelectorAll("[data-time-slot].bg-slot-available")]
    .map((e) => e.getAttribute("data-time-slot"))
    .sort();
const D1 = "2027-01-10";
const D2 = "2027-01-11";

function pointer(type: "Down" | "Move" | "Up" | "Cancel", key: string, init: object = {}) {
  const target = cell(key);
  vi.spyOn(document, "elementFromPoint").mockReturnValue(target);
  fireEvent[`pointer${type}`](target, {
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
    clientX: 0,
    clientY: 0,
    ...init,
  });
}
const drag = (from: string, to: string) => {
  pointer("Down", from);
  pointer("Move", to);
  pointer("Up", to);
};
const touch = { pointerType: "touch" };

describe("mouse selection", () => {
  it("toggles one slot with a click", () => {
    render(<Grid />);
    drag(`${D1}:960`, `${D1}:960`);
    expect(selected()).toEqual([`${D1}:960`]);
    drag(`${D1}:960`, `${D1}:960`);
    expect(selected()).toEqual([]);
  });

  it("selects a rectangle in any direction", () => {
    render(<Grid />);
    drag(`${D2}:990`, `${D1}:960`);
    expect(selected()).toEqual([`${D1}:960`, `${D1}:990`, `${D2}:960`, `${D2}:990`]);
  });

  it("deselects a rectangle when the drag starts on a selected slot", () => {
    render(<Grid initial={[{ date: D1, time: 960 }, { date: D1, time: 990 }, { date: D2, time: 1020 }]} />);
    drag(`${D1}:960`, `${D1}:1020`);
    expect(selected()).toEqual([`${D2}:1020`]);
  });

  it("previews the drag and saves only at its end", () => {
    const onChange = vi.fn();
    render(<Grid onChange={onChange} initial={[{ date: D2, time: 960 }]} />);
    pointer("Down", `${D1}:960`);
    pointer("Move", `${D1}:990`);
    expect(cell(`${D1}:990`).className).toContain("bg-slot-available/70");
    expect(onChange).not.toHaveBeenCalled();
    pointer("Up", `${D1}:990`);
    expect(onChange).toHaveBeenCalledTimes(1);

    pointer("Down", `${D2}:960`);
    expect(cell(`${D2}:960`).className).toContain("bg-slot-unavailable/70");
  });

  it("drops an interrupted drag", () => {
    const onChange = vi.fn();
    render(<Grid onChange={onChange} />);
    pointer("Down", `${D1}:960`);
    pointer("Cancel", `${D1}:960`);
    pointer("Up", `${D1}:960`);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("ignores moving without a pressed button and leaving the grid", () => {
    render(<Grid />);
    pointer("Move", `${D1}:960`);
    expect(selected()).toEqual([]);
    pointer("Down", `${D1}:960`);
    vi.spyOn(document, "elementFromPoint").mockReturnValue(document.body);
    fireEvent.pointerMove(cell(`${D1}:960`), { pointerType: "mouse" });
    pointer("Up", `${D1}:960`);
    expect(selected()).toEqual([`${D1}:960`]);
  });

  it("blocks the context menu only while dragging", () => {
    render(<Grid />);
    expect(fireEvent.contextMenu(cell(`${D1}:960`))).toBe(true);
    pointer("Down", `${D1}:960`);
    expect(fireEvent.contextMenu(cell(`${D1}:960`))).toBe(false);
  });
});

describe("touch selection", () => {
  it("toggles a slot with a tap, tolerating a small movement", () => {
    render(<Grid />);
    for (const expected of [[`${D1}:960`], []]) {
      pointer("Down", `${D1}:960`, touch);
      pointer("Move", `${D1}:960`, { ...touch, clientY: 5 });
      pointer("Up", `${D1}:960`, touch);
      expect(selected()).toEqual(expected);
    }
  });

  it.each([{ clientX: 40 }, { clientY: 40 }])("treats a swipe %o as scrolling", (move) => {
    render(<Grid />);
    pointer("Down", `${D1}:960`, touch);
    pointer("Move", `${D1}:990`, { ...touch, ...move });
    pointer("Up", `${D1}:990`, touch);
    expect(selected()).toEqual([]);
  });

  it("ignores gestures taken over by the browser and with two fingers", () => {
    render(<Grid />);
    pointer("Down", `${D1}:960`, touch);
    pointer("Cancel", `${D1}:960`, touch);
    pointer("Up", `${D1}:960`, touch);
    pointer("Down", `${D1}:960`, touch);
    pointer("Down", `${D1}:990`, { ...touch, isPrimary: false });
    pointer("Up", `${D1}:990`, { ...touch, isPrimary: false });
    pointer("Up", `${D1}:960`, touch);
    expect(selected()).toEqual([]);
  });
});

describe("headers", () => {
  it("selects and clears a whole day", () => {
    render(<Grid initial={[{ date: D1, time: 960 }]} />);
    fireEvent.click(screen.getByText("10.01"));
    expect(selected()).toEqual([`${D1}:1020`, `${D1}:960`, `${D1}:990`]);
    fireEvent.click(screen.getByText("10.01"));
    expect(selected()).toEqual([]);
  });

  it("selects and clears an hour on all days, also a partial one", () => {
    render(<Grid />);
    fireEvent.click(screen.getByText("16:00"));
    expect(selected()).toHaveLength(4);
    fireEvent.click(screen.getByText("17:00"));
    expect(selected()).toHaveLength(6);
    fireEvent.click(screen.getByText("16:00"));
    expect(selected()).toEqual([`${D1}:1020`, `${D2}:1020`]);
  });
});

it("does nothing when disabled", () => {
  const onChange = vi.fn();
  render(<Grid disabled onChange={onChange} />);
  drag(`${D1}:960`, `${D2}:990`);
  fireEvent.click(screen.getByText("10.01"));
  fireEvent.click(screen.getByText("16:00"));
  expect(onChange).not.toHaveBeenCalled();
});

describe("heatmap", () => {
  const people = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

  it.each([
    [0, "bg-slot-empty"],
    [1, "bg-slot-partial-25"],
    [2, "bg-slot-partial-50"],
    [3, "bg-slot-partial-75"],
    [4, "bg-slot-full"],
  ])("colours %i of 4 people as %s", (count, color) => {
    render(
      <Grid mode="view" totalParticipants={4} heatmapData={{ [D1]: { 960: people(count) } }} />
    );
    expect(cell(`${D1}:960`)).toHaveClass(color);
  });

  it("names the available people and cannot be edited", () => {
    const onChange = vi.fn();
    render(
      <Grid
        mode="view"
        isMobile
        onChange={onChange}
        totalParticipants={2}
        participantNames={{ p0: "Jan" }}
        heatmapData={{ [D1]: { 960: people(2) } }}
      />
    );
    expect(cell(`${D1}:960`)).toHaveAttribute("title", "2 dostępnych: Jan, p1");
    expect(cell(`${D2}:960`)).toHaveAttribute("title", "Nikt nie jest dostępny");
    drag(`${D1}:960`, `${D1}:960`);
    fireEvent.click(screen.getByText("10.01"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("renders without data", () => {
    render(<Grid mode="view" />);
    expect(cell(`${D1}:960`)).toHaveAttribute("title", "Nikt nie jest dostępny");
  });
});

describe("AvailabilityLegend and ParticipantList", () => {
  it("explains the colours of the current mode", () => {
    const { rerender } = render(<AvailabilityLegend mode="edit" />);
    expect(screen.getByText("Dostępny")).toBeVisible();
    rerender(<AvailabilityLegend mode="view" />);
    expect(screen.getByText("75%")).toBeVisible();
  });

  it("lists participants and marks the current one", () => {
    const { rerender } = render(<ParticipantList participants={[]} />);
    expect(screen.getByText("Brak uczestników")).toBeVisible();
    rerender(
      <ParticipantList
        participants={[{ id: "a", name: "Jan" }, { id: "b", name: "Ewa" }]}
        currentParticipantId="b"
      />
    );
    expect(screen.getByText("Uczestnicy (2)")).toBeVisible();
    expect(screen.getByText("Jan")).toHaveTextContent(/^Jan$/);
    expect(screen.getByText(/Ewa/)).toHaveTextContent("Ewa (Ty)");
  });
});
