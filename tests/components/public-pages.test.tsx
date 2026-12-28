import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SignInPage from "@/app/(auth)/sign-in/[[...sign-in]]/page";
import SignUpPage from "@/app/(auth)/sign-up/[[...sign-up]]/page";
import EventError from "@/app/event/[slug]/error";
import Home from "@/app/page";
import { Header } from "@/components/layout/header";
import { session } from "../support/clerk-ui";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));
vi.mock("@clerk/nextjs", () => import("../support/clerk-ui"));

beforeEach(() => {
  session.signedIn = false;
});

describe("Header", () => {
  it("offers signing in to guests", () => {
    render(<Header />);
    expect(screen.getByRole("link", { name: "Zaloguj się" })).toHaveAttribute("href", "/sign-in");
    expect(screen.queryByRole("link", { name: "Dashboard" })).toBeNull();
  });

  it("shows navigation and marks the current page", () => {
    session.signedIn = true;
    render(<Header />);
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveClass("text-primary");
    expect(screen.getByRole("link", { name: "Nowe wydarzenie" })).not.toHaveClass("text-primary");
    expect(screen.queryByRole("link", { name: "Zaloguj się" })).toBeNull();
  });

  it("opens the mobile menu and closes it after choosing a page", async () => {
    session.signedIn = true;
    render(<Header />);
    await userEvent.click(screen.getByRole("button", { name: "Otwórz menu" }));
    const links = screen.getAllByRole("link", { name: "Dashboard" });
    expect(links).toHaveLength(2);
    links[1].addEventListener("click", (e) => e.preventDefault());
    await userEvent.click(links[1]);
    expect(screen.getAllByRole("link", { name: "Dashboard" })).toHaveLength(1);
  });

  it("offers signing in from the mobile menu", async () => {
    render(<Header />);
    await userEvent.click(screen.getByRole("button", { name: "Otwórz menu" }));
    expect(screen.getAllByRole("link", { name: "Zarejestruj się" })).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Zamknij menu" })).toBeVisible();
  });
});

it("home page leads to signing up", () => {
  render(<Home />);
  expect(screen.getByRole("link", { name: /Zacznij za darmo/ })).toHaveAttribute("href", "/sign-up");
});

it("sign-in and sign-up pages render Clerk's forms", () => {
  render(<><SignInPage /><SignUpPage /></>);
  expect(screen.getByText("Formularz logowania")).toBeVisible();
  expect(screen.getByText("Formularz rejestracji")).toBeVisible();
});

it("event error screen allows trying again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const reset = vi.fn();
  render(<EventError error={new Error("x")} reset={reset} />);
  await userEvent.click(screen.getByRole("button", { name: "Spróbuj ponownie" }));
  expect(reset).toHaveBeenCalled();
});
