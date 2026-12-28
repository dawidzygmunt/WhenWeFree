import { expect, join, selected, SLOT, slot, test } from "./fixtures";

test("two people mark their time and see the common slot", async ({ page, browser, slug, savedSlots }) => {
  await join(page, slug, "Jan");
  await slot(page, "2027-01-10:960").hover();
  await page.mouse.down();
  await slot(page, "2027-01-11:990").hover();
  await page.mouse.up();
  await expect(page.getByText("Zapisano")).toBeVisible();
  await expect(selected(page)).toHaveCount(4);
  await expect.poll(savedSlots).toHaveLength(4);

  const other = await browser.newContext();
  const ewa = await other.newPage();
  await join(ewa, slug, "Ewa");
  await slot(ewa, "2027-01-10:960").click();
  await expect(ewa.getByText("Zapisano")).toBeVisible();
  await ewa.getByRole("button", { name: "Zobacz wszystkich" }).click();
  await expect(slot(ewa, "2027-01-10:960")).toHaveAttribute("title", /^2 dostępnych/);
  await expect(slot(ewa, "2027-01-11:990")).toHaveAttribute("title", "1 dostępnych: Jan");
  await other.close();
});

test("the selection survives a reload", async ({ page, slug }) => {
  await join(page, slug);
  await slot(page, "2027-01-10:960").click();
  await expect(page.getByText("Zapisano")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Zalogowano jako:")).toBeVisible();
  await expect(selected(page)).toHaveCount(1);
});

test("a change made just before leaving is saved", async ({ page, slug, savedSlots }) => {
  await join(page, slug);
  await slot(page, "2027-01-10:960").click();
  await page.goto("about:blank");
  await expect.poll(savedSlots).toEqual(["2027-01-10:960"]);
});

test("a taken name is refused", async ({ page, browser, slug }) => {
  await join(page, slug, "Jan");
  const other = await browser.newContext();
  const intruder = await other.newPage();
  await intruder.goto(`/event/${slug}`);
  await intruder.getByLabel("Twoje imię").fill("Jan");
  await intruder.keyboard.press("Enter");
  await expect(intruder.getByText(/imię jest już zajęte/)).toHaveCount(1);
  await expect(intruder.getByLabel("Twoje imię")).toBeVisible();
  await other.close();
});

test("the edit link moves the participant to another device", async ({ page, context, browser, slug, savedSlots }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await join(page, slug);
  await slot(page, "2027-01-10:960").click();
  await expect(page.getByText("Zapisano")).toBeVisible();
  await page.getByRole("button", { name: /link do edycji/ }).click();
  await expect(page.getByText(/Skopiowano Twój link/)).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());

  const other = await browser.newContext();
  const phone = await other.newPage();
  await phone.goto(link);
  await expect(selected(phone)).toHaveCount(1);
  expect(phone.url()).not.toContain("#");
  await slot(phone, "2027-01-12:1170").click();
  await expect.poll(savedSlots).toEqual(["2027-01-10:960", "2027-01-12:1170"]);
  await other.close();
});

test.describe("in another time zone", () => {
  test.use({ timezoneId: "America/New_York" });

  test("days are the same as in Poland", async ({ page, slug, savedSlots }) => {
    await join(page, slug);
    await expect(page.locator(SLOT).first()).toHaveAttribute("data-time-slot", "2027-01-10:960");
    await expect(page.getByText("10.01", { exact: true })).toBeVisible();
    await expect(page.getByText("9.01", { exact: true })).toHaveCount(0);
    await page.locator(SLOT).first().click();
    await expect.poll(savedSlots).toEqual(["2027-01-10:960"]);
  });
});
