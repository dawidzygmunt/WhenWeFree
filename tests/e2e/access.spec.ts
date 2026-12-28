import { expect, test } from "./fixtures";

test("the home page leads to signing up", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("wspólny czas");
  await expect(page.getByRole("link", { name: /Zacznij za darmo/ })).toHaveAttribute("href", "/sign-up");
});

for (const path of ["/dashboard", "/events/new"]) {
  test(`${path} sends guests to sign in`, async ({ request }) => {
    const response = await request.get(path, {
      maxRedirects: 0,
      headers: { accept: "text/html", "sec-fetch-dest": "document" },
    });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toContain("/sign-in");
  });
}

test("guests cannot use the organiser's API", async ({ request, slug }) => {
  expect((await request.get("/api/events")).status()).toBe(401);
  expect((await request.post("/api/events", { data: {} })).status()).toBe(401);
  expect((await request.delete(`/api/events/${slug}`)).status()).toBe(401);
});

test("an unknown event is explained", async ({ page }) => {
  await page.goto("/event/nie-ma");
  await expect(page.getByText("Wydarzenie nie zostało znalezione")).toBeVisible();
});

test("the heatmap is available without joining", async ({ page, slug }) => {
  await page.goto(`/event/${slug}`);
  await page.getByRole("button", { name: "Zobacz wszystkich" }).click();
  await expect(page.getByText("Wspólna dostępność")).toBeVisible();
});
