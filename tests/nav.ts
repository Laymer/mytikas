import { expect, type Page } from "@playwright/test";

// Signed-in member pages sit in the My Tikas menu. Tests open it with its arrow button, which works
// with every pointer type, and close it with Escape before going on with the same page.
export const myTikas = (page: Page) =>
  page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "My Tikas menu" });

export async function openMyTikas(page: Page) {
  const toggle = myTikas(page);
  if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

export async function closeMyTikas(page: Page) {
  await page.keyboard.press("Escape");
  await expect(myTikas(page)).toHaveAttribute("aria-expanded", "false");
}
