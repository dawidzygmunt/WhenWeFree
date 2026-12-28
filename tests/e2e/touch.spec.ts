import { expect, join, selected, slot, test } from "./fixtures";

test("tapping selects, swiping only scrolls", async ({ page, context, slug, savedSlots }) => {
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 450 });
  await join(page, slug);
  const target = slot(page, "2027-01-11:1050");
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  const x = box.x + 10;
  const y = box.y + 5;
  const scrollBefore = await page.evaluate(() => window.scrollY);

  const cdp = await context.newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", points: { x: number; y: number }[]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  await touch("touchStart", [{ x, y }]);
  for (let step = 1; step <= 8; step++) {
    await touch("touchMove", [{ x, y: y - step * 12 }]);
    await page.waitForTimeout(20);
  }
  await touch("touchEnd", []);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(scrollBefore);
  await expect(selected(page)).toHaveCount(0);

  await target.tap();
  await expect(selected(page)).toHaveCount(1);
  await page.getByText("12.01", { exact: true }).tap();
  await expect(selected(page)).toHaveCount(9);
  await expect.poll(savedSlots).toHaveLength(9);
});
