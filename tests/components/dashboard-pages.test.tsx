import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DashboardLayout from "@/app/(dashboard)/layout";
import DashboardPage from "@/app/(dashboard)/dashboard/page";
import NewEventPage from "@/app/(dashboard)/events/new/page";
import { session } from "../support/clerk-ui";

const router = { push: vi.fn(), back: vi.fn() };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/dashboard",
}));
vi.mock("@clerk/nextjs", () => import("../support/clerk-ui"));

// The calendar is a third-party widget; the form only needs the range it reports
vi.mock("@/components/ui/calendar", () => ({
  Calendar: ({ onSelect }: { onSelect: (range?: { from: Date; to?: Date }) => void }) => {
    const from = new Date(2027, 0, 1);
    return (
      <>
        <button onClick={() => onSelect(undefined)}>Wyczyść</button>
        <button onClick={() => onSelect({ from })}>Tylko początek</button>
        <button onClick={() => onSelect({ from, to: new Date(2027, 2, 1) })}>60 dni</button>
        <button onClick={() => onSelect({ from, to: new Date(2027, 2, 2) })}>61 dni</button>
      </>
    );
  },
}));

const fetchMock = vi.fn<typeof fetch>();
const event = (slug: string, change = {}) => ({
  id: slug,
  slug,
  title: `Wydarzenie ${slug}`,
  description: null,
  startDate: "2027-01-10",
  endDate: "2027-01-12",
  startTime: 960,
  endTime: 1440,
  createdAt: "2026-12-01T00:00:00.000Z",
  _count: { participants: 3 },
  ...change,
});

beforeEach(() => {
  session.signedIn = true;
  router.push.mockReset();
  router.back.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(toast, "error");
  vi.spyOn(toast, "success");
});

describe("dashboard", () => {
  const open = async (...events: object[]) => {
    fetchMock.mockResolvedValueOnce(Response.json({ events }));
    render(<DashboardPage />);
    await screen.findAllByRole("link", { name: /wydarzenie/i });
  };
  const deleteButton = (slug: string) =>
    screen.getByRole("button", { name: `Usuń wydarzenie Wydarzenie ${slug}` });

  it("lists events with their dates, hours and participants", async () => {
    await open(event("a", { description: "Opis" }), event("b", { endDate: "2027-01-10" }));
    expect(screen.getByText("Opis")).toBeVisible();
    expect(screen.getByText("Brak opisu")).toBeVisible();
    expect(screen.getByText(/10 sty - 12 sty 2027/)).toBeVisible();
    expect(screen.getByText("10 sty")).toBeVisible();
    expect(screen.getAllByText("16:00 - 24:00")).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: "Zobacz" })[0]).toHaveAttribute("href", "/event/a");
  });

  it("invites to create the first event", async () => {
    await open();
    expect(screen.getByText("Brak wydarzeń")).toBeVisible();
  });

  it.each([
    ["a server error", () => Promise.resolve(Response.json({ error: "x" }, { status: 500 }))],
    ["no connection", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("reports %s", async (_, respond) => {
    fetchMock.mockImplementationOnce(respond);
    render(<DashboardPage />);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Nie udało się pobrać wydarzeń")
    );
  });

  it("copies the event link, or says that it could not", async () => {
    const user = userEvent.setup();
    await open(event("a"));
    await user.click(screen.getByRole("button", { name: "Kopiuj link" }));
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/event/a`);

    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    await user.click(screen.getByRole("button", { name: "Kopiuj link" }));
    expect(toast.error).toHaveBeenCalledWith("Nie udało się skopiować linku");
  });

  it("deletes an event after confirmation", async () => {
    await open(event("a"), event("b"));
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.stubGlobal("confirm", confirm);

    await userEvent.click(deleteButton("a"));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce(Response.json({ success: true }));
    await userEvent.click(deleteButton("a"));
    expect(fetchMock).toHaveBeenLastCalledWith("/api/events/a", { method: "DELETE" });
    await waitFor(() => expect(screen.queryByText("Wydarzenie a")).toBeNull());
    expect(screen.getByText("Wydarzenie b")).toBeVisible();
  });

  it("keeps the event when deleting fails", async () => {
    vi.stubGlobal("confirm", () => true);
    await open(event("a"));
    fetchMock.mockResolvedValueOnce(Response.json({}, { status: 403 }));
    await userEvent.click(deleteButton("a"));
    expect(toast.error).toHaveBeenCalledWith("Nie udało się usunąć wydarzenia");
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    await userEvent.click(deleteButton("a"));
    expect(toast.error).toHaveBeenCalledWith("Wystąpił błąd podczas usuwania");
    expect(screen.getByText("Wydarzenie a")).toBeVisible();
  });
});

describe("new event form", () => {
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  const submit = () => user.click(screen.getByRole("button", { name: "Utwórz wydarzenie" }));
  const sentBody = () => JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
  const choose = async (index: number, name: string) => {
    const box = screen.getAllByRole("combobox")[index];
    box.focus();
    await user.keyboard("{Enter}");
    await user.click(await screen.findByRole("option", { name }));
  };

  it("sends the default range and the creator's time zone", async () => {
    vi.useFakeTimers({ now: new Date(2027, 0, 10, 23, 30), toFake: ["Date"] });
    fetchMock.mockResolvedValueOnce(Response.json({ event: {} }, { status: 201 }));
    render(<NewEventPage />);
    await user.type(screen.getByLabelText(/Tytuł/), " Piwo ");
    await submit();
    expect(sentBody()).toEqual({
      title: "Piwo",
      startDate: "2027-01-10",
      endDate: "2027-01-17",
      startTime: 960,
      endTime: 1380,
      slotDuration: 30,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/dashboard"));
  });

  it("sends the chosen hours, including 24:00, slot length and description", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ event: {} }, { status: 201 }));
    render(<NewEventPage />);
    await user.type(screen.getByLabelText(/Tytuł/), "Piwo");
    await user.type(screen.getByLabelText(/Opis/), "Opis");
    await choose(0, "08:30");
    await choose(1, "24:00");
    await choose(2, "15 minut");
    await submit();
    expect(sentBody()).toMatchObject({
      description: "Opis",
      startTime: 510,
      endTime: 1440,
      slotDuration: 15,
    });
  });

  it("never offers an end before the start", async () => {
    render(<NewEventPage />);
    screen.getAllByRole("combobox")[1].focus();
    await user.keyboard("{Enter}");
    const options = within(await screen.findByRole("listbox")).getAllByRole("option");
    expect(options[0]).toHaveTextContent("16:30");
    expect(options.at(-1)).toHaveTextContent("24:00");
  });

  it("requires a title", async () => {
    render(<NewEventPage />);
    await submit();
    expect(toast.error).toHaveBeenCalledWith("Podaj tytuł wydarzenia");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["Wyczyść", "Wybierz zakres dat"],
    ["Tylko początek", "Wybierz zakres dat"],
    ["61 dni", "Wydarzenie może trwać maksymalnie 60 dni"],
  ])("does not send the range: %s", async (range, message) => {
    render(<NewEventPage />);
    await user.type(screen.getByLabelText(/Tytuł/), "Piwo");
    await user.click(screen.getByRole("button", { name: /\d{4} - / }));
    await user.click(screen.getByRole("button", { name: range }));
    await user.keyboard("{Escape}");
    await submit();
    expect(toast.error).toHaveBeenCalledWith(message);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepts a range of exactly 60 days", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ event: {} }, { status: 201 }));
    render(<NewEventPage />);
    await user.type(screen.getByLabelText(/Tytuł/), "Piwo");
    await user.click(screen.getByRole("button", { name: /\d{4} - / }));
    await user.click(screen.getByRole("button", { name: "60 dni" }));
    await user.keyboard("{Escape}");
    await submit();
    expect(sentBody()).toMatchObject({ startDate: "2027-01-01", endDate: "2027-03-01" });
  });

  it("shows the server's message and stays on the form", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: "Za długie" }, { status: 400 }));
    render(<NewEventPage />);
    await user.type(screen.getByLabelText(/Tytuł/), "Piwo");
    await submit();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Za długie"));
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Utwórz wydarzenie" })).toBeEnabled();
  });

  it("goes back on cancel", async () => {
    render(<NewEventPage />);
    await user.click(screen.getByRole("button", { name: "Anuluj" }));
    expect(router.back).toHaveBeenCalled();
  });
});

it("dashboard layout wraps the page with the navigation", () => {
  render(<DashboardLayout>Treść</DashboardLayout>);
  expect(screen.getByRole("main")).toHaveTextContent("Treść");
  expect(screen.getByRole("link", { name: "Nowe wydarzenie" })).toBeVisible();
});
