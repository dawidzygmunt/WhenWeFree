import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Suspense } from "react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import EventPage from "@/app/event/[slug]/page";
import type { EventResponse } from "@/types";

const SLOT = "2027-01-10:960";
const jan = { id: "p1", token: "t1" };

/** Minimal in-memory replacement for the API */
let server: EventResponse;
let failures: Record<string, () => Response>;
let requests: { method: string; url: string; body?: Record<string, unknown> }[];

const json = (body: unknown, status = 200) => Response.json(body, { status });

function mark(id: string, slots: { date: string; time: number }[]) {
  server.availability = {};
  for (const { date, time } of slots) {
    ((server.availability[date] ??= {})[time] ??= []).push(id);
  }
}

beforeEach(() => {
  server = {
    event: {
      id: "e1",
      slug: "piwo",
      title: "Piwo",
      description: "Pod mostem",
      startDate: "2027-01-10",
      endDate: "2027-01-11",
      startTime: 960,
      endTime: 1020,
      slotDuration: 30,
      timezone: "Europe/Warsaw",
      createdAt: "2026-12-01T00:00:00.000Z",
    },
    participants: [],
    availability: {},
    totalParticipants: 0,
  };
  failures = {};
  requests = [];
  window.innerWidth = 1024;
  window.history.replaceState(null, "", "/event/piwo");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(toast, "error");
  vi.spyOn(toast, "success");

  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    requests.push({ method, url, body });
    if (failures[method]) return failures[method]();
    if (method === "POST") {
      server.participants.push({ id: jan.id, name: body.name });
      return json({ participant: { id: jan.id, name: body.name }, token: jan.token }, 201);
    }
    if (method === "PUT") {
      mark(body.participantId, body.slots);
      return json({ success: true });
    }
    return json(structuredClone(server));
  });
});

async function open() {
  await act(async () => {
    render(
      <Suspense>
        <EventPage params={Promise.resolve({ slug: "piwo" })} />
      </Suspense>
    );
  });
}
function returning(slots: { date: string; time: number }[] = []) {
  server.participants = [{ id: jan.id, name: "Jan" }];
  mark(jan.id, slots);
  localStorage.setItem("participant_e1", JSON.stringify({ ...jan, name: "Jan" }));
}
const cell = (key = SLOT) => document.querySelector(`[data-time-slot="${key}"]`)!;
const click = (key = SLOT) => {
  fireEvent.pointerDown(cell(key), { pointerType: "mouse" });
  fireEvent.pointerUp(cell(key), { pointerType: "mouse" });
};
const selectedCount = () =>
  document.querySelectorAll("[data-time-slot].bg-slot-available").length;
const saves = () => requests.filter((r) => r.method === "PUT");
const savedOnce = (n = 1) => waitFor(() => expect(saves()).toHaveLength(n), { timeout: 2000 });
const stored = () => JSON.parse(localStorage.getItem("participant_e1") ?? "null");

describe("loading", () => {
  it("shows the event details with its time zone", async () => {
    await open();
    expect(screen.getByRole("heading", { name: "Piwo" })).toBeVisible();
    expect(screen.getByText("Pod mostem")).toBeVisible();
    expect(screen.getByText("16:00 - 17:00 (Europe/Warsaw)")).toBeVisible();
    expect(screen.getByText(/10 sty.*11 sty 2027/)).toBeVisible();
  });

  it.each([
    [404, "Wydarzenie nie zostało znalezione"],
    [500, "Wystąpił błąd podczas pobierania wydarzenia"],
  ])("explains a %i response", async (status, message) => {
    failures.GET = () => json({}, status);
    await open();
    expect(screen.getByText(message)).toBeVisible();
    expect(screen.getByRole("link", { name: /Wróć/ })).toHaveAttribute("href", "/");
  });
});

describe("joining", () => {
  it("joins, remembers the token and enables editing", async () => {
    await open();
    click();
    expect(selectedCount()).toBe(0);

    await userEvent.type(screen.getByLabelText("Twoje imię"), "  Jan {Enter}");
    expect(await screen.findByText("Zalogowano jako:")).toBeVisible();
    expect(requests.find((r) => r.method === "POST")?.body).toEqual({ name: "Jan" });
    expect(stored()).toEqual({ ...jan, name: "Jan" });
    click();
    expect(selectedCount()).toBe(1);
  });

  it("asks for a name", async () => {
    await open();
    await userEvent.type(screen.getByLabelText("Twoje imię"), "  {Enter}");
    expect(toast.error).toHaveBeenCalledWith("Podaj swoje imię");
    expect(requests.some((r) => r.method === "POST")).toBe(false);
  });

  it("shows why joining failed and allows another try", async () => {
    failures.POST = () => json({ error: "To imię jest już zajęte." }, 409);
    await open();
    await userEvent.type(screen.getByLabelText("Twoje imię"), "Jan{Enter}");
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("To imię jest już zajęte.")
    );
    expect(stored()).toBeNull();
    expect(screen.getByRole("button", { name: "Dołącz" })).toBeEnabled();
  });
});

describe("returning participant", () => {
  it("takes the selection from the server, not from old local data", async () => {
    returning([{ date: "2027-01-11", time: 990 }]);
    localStorage.setItem(
      "participant_e1",
      JSON.stringify({ ...jan, name: "Jan", slots: [{ date: "2027-01-10", time: 960 }] })
    );
    await open();
    expect(cell("2027-01-11:990")).toHaveClass("bg-slot-available");
    expect(selectedCount()).toBe(1);
  });

  it("asks a participant from before edit tokens to join again", async () => {
    server.participants = [{ id: jan.id, name: "Jan" }];
    localStorage.setItem("participant_e1", JSON.stringify({ id: jan.id, name: "Jan", slots: [] }));
    await open();
    expect(screen.getByLabelText("Twoje imię")).toHaveValue("Jan");
  });

  it.each(["{zle", "null", '{"id":"removed","token":"x","name":"Jan"}'])(
    "opens normally with unusable local data %s",
    async (raw) => {
      localStorage.setItem("participant_e1", raw);
      await open();
      expect(screen.getByLabelText("Twoje imię")).toBeVisible();
    }
  );

  it("is recognised by the edit link, which leaves the address bar", async () => {
    server.participants = [{ id: jan.id, name: "Jan" }];
    window.history.replaceState(null, "", "/event/piwo?a=1#edit=p1.t1");
    await open();
    expect(screen.getByText("Zalogowano jako:")).toBeVisible();
    expect(window.location.href).toMatch(/\/event\/piwo\?a=1$/);
    expect(stored()).toEqual({ ...jan, name: "Jan" });
  });

  it("copies the edit link", async () => {
    returning();
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole("button", { name: /link do edycji/ }));
    expect(await navigator.clipboard.readText()).toBe(
      `${window.location.origin}/event/piwo#edit=p1.t1`
    );

    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    await user.click(screen.getByRole("button", { name: /link do edycji/ }));
    expect(toast.error).toHaveBeenCalledWith("Nie udało się skopiować linku");
  });
});

describe("saving", () => {
  it("saves a change with the token and confirms it", async () => {
    returning();
    await open();
    click();
    await savedOnce();
    expect(saves()[0].body).toEqual({
      participantId: "p1",
      token: "t1",
      slots: [{ date: "2027-01-10", time: 960 }],
    });
    expect(await screen.findByText("Zapisano")).toBeVisible();
  });

  it("drops old slots outside the event, which the API would reject", async () => {
    returning([
      { date: "2027-01-09", time: 960 },
      { date: "2027-01-10", time: 960 },
    ]);
    await open();
    click("2027-01-10:990");
    await savedOnce();
    expect(saves()[0].body?.slots).toHaveLength(2);
  });

  it("keeps the page usable when only the refresh after saving fails", async () => {
    returning();
    await open();
    failures.GET = () => json({ error: "x" }, 500);
    click();
    await savedOnce();
    expect(await screen.findByText("Zapisano")).toBeVisible();
    expect(selectedCount()).toBe(1);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("retries a change lost offline together with the next one", async () => {
    returning();
    await open();
    failures.PUT = () => {
      throw new TypeError("Failed to fetch");
    };
    click();
    await waitFor(
      () => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/połączenie/)),
      { timeout: 2000 }
    );
    delete failures.PUT;
    click("2027-01-11:960");
    await savedOnce(2);
    expect(saves()[1].body?.slots).toHaveLength(2);
  });

  it("returns to the join form when access was lost", async () => {
    returning();
    await open();
    failures.PUT = () => json({ error: "Nie masz uprawnień" }, 403);
    click();
    expect(await screen.findByLabelText("Twoje imię", {}, { timeout: 2000 })).toBeVisible();
    expect(stored()).toBeNull();
    expect(selectedCount()).toBe(0);
    expect(toast.error).toHaveBeenCalledWith("Nie masz uprawnień");
  });

  it("shows a general message when the error has no text", async () => {
    returning();
    await open();
    failures.PUT = () => new Response("<html>", { status: 502 });
    click();
    await waitFor(
      () => expect(toast.error).toHaveBeenCalledWith("Nie udało się zapisać zmian"),
      { timeout: 2000 }
    );
  });
});

describe("coming back to the tab", () => {
  const comeBack = () =>
    act(async () => void document.dispatchEvent(new Event("visibilitychange")));

  it("loads changes made on another device", async () => {
    returning();
    await open();
    mark("p1", [{ date: "2027-01-11", time: 960 }]);
    await comeBack();
    expect(cell("2027-01-11:960")).toHaveClass("bg-slot-available");
  });

  it("sends an unsaved change instead of overwriting it", async () => {
    returning();
    await open();
    click();
    await comeBack();
    expect(saves()).toHaveLength(1);
    expect(selectedCount()).toBe(1);
  });

  it("ignores a failed refresh", async () => {
    returning([{ date: "2027-01-10", time: 960 }]);
    await open();
    failures.GET = () => json({}, 500);
    await comeBack();
    expect(selectedCount()).toBe(1);
  });
});

describe("views", () => {
  it("shows the heatmap without joining", async () => {
    server.participants = [{ id: "p9", name: "Ewa" }];
    server.totalParticipants = 1;
    mark("p9", [{ date: "2027-01-10", time: 960 }]);
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Zobacz wszystkich" }));
    expect(cell()).toHaveAttribute("title", "1 dostępnych: Ewa");
    await userEvent.click(screen.getByRole("button", { name: "Edytuj dostępność" }));
    expect(cell()).not.toHaveAttribute("title");
  });

  it("offers selecting and clearing everything on a phone", async () => {
    window.innerWidth = 390;
    returning();
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Zaznacz wszystko" }));
    expect(selectedCount()).toBe(4);
    await userEvent.click(screen.getByRole("button", { name: "Wyczyść wszystko" }));
    expect(selectedCount()).toBe(0);
  });

  it("adapts when the window is resized", async () => {
    returning();
    await open();
    expect(screen.queryByText("Zaznacz wszystko")).toBeNull();
    window.innerWidth = 390;
    act(() => void window.dispatchEvent(new Event("resize")));
    expect(screen.getByText("Zaznacz wszystko")).toBeVisible();
  });
});
