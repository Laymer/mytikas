import { expect, type Page } from "@playwright/test";
import { Client } from "./harness.js";

export async function transitionBrowser(page: Page, origin: string, checkpoint: () => Promise<void>) {
  const panel = page.locator(".transition");
  const heading = panel.locator("summary");
  const directory = panel.getByLabel("Show members on Our fighters");
  const checks = panel.getByLabel("Accept membership in Armory checks");
  const save = panel.getByRole("button", { name: "Save transition settings" });
  const reload = panel.getByRole("button", { name: "Reload settings" });
  const status = panel.getByRole("status");
  const path = "/api/admin/guild-transition";
  await expect(heading).toContainText("Both guilds");
  await heading.focus();
  await page.keyboard.press("Enter");
  await expect(directory).toBeChecked();
  await expect(checks).toBeChecked();
  await expect(save).toBeDisabled();

  await directory.uncheck();
  await expect(status).toContainText("Public directory — Mytikas only. Armory checks — both guilds.");
  await panel.getByRole("button", { name: "Discard changes" }).click();
  await expect(directory).toBeChecked();
  await expect(directory).toBeFocused();
  await expect(save).toBeDisabled();

  await directory.uncheck();
  await save.click();
  await expect(heading).toContainText("Armory checks only");
  await expect(status).toContainText("Last saved");
  await checkpoint();
  await page.reload();
  await expect(heading).toContainText("Armory checks only");
  await heading.click();
  await expect(directory).not.toBeChecked();
  await expect(checks).toBeChecked();
  await checks.uncheck();
  await save.click();
  await expect(heading).toContainText("Mytikas only");

  // A concurrent save must never be overwritten by an older draft.
  const second = new Client(origin);
  await second.login();
  const { revision } = (await second.request(path)).data;
  await second.request(path, { showLegacy: true, allowLegacy: false, revision });
  await checks.check();
  await save.click();
  await expect(panel.getByRole("alert")).toContainText("settings changed");
  await expect(panel.getByRole("alert")).toBeFocused();
  await expect(save).toBeDisabled();
  await reload.click();
  await expect(heading).toContainText("Directory only");
  await expect(directory).toBeChecked();
  await expect(checks).not.toBeChecked();

  // An unavailable panel leaves the application queue functional.
  await page.route(origin + path, route => route.abort(), { times: 1 });
  await checkpoint();
  await page.reload();
  await expect(heading).toContainText("Settings unavailable");
  await expect(page.locator("#detail .tag")).toHaveText("REOPENED");
  await heading.click();
  await expect(directory).toBeDisabled();
  await reload.click();
  await expect(heading).toContainText("Directory only");

  await checks.check();
  await expect(status).toContainText("Public directory — both guilds.");
  await page.route(origin + path, route => route.abort(), { times: 1 });
  await save.click();
  await expect(panel.getByRole("alert")).toContainText("may have been saved");
  await expect(save).toBeDisabled();
  await reload.click();
  await expect(checks).not.toBeChecked();
  await checks.check();
  await save.click();
  await expect(heading).toContainText("Both guilds");
  await expect(save).toBeDisabled();
  await heading.click();
}
