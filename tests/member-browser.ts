import { reportBlacklistConfiguration } from "../src/blacklist-status.js";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { packageZip } from "./addon-fixture.js";
import { loseUploadResponse, publishFiles } from "./addon-files-browser.js";
import { expect, type Page } from "@playwright/test";
import { Client, PASS, type harness } from "./harness.js";
import { myTikas, openMyTikas } from "./nav.js";
import { transaction } from "../src/db.js";
import { importReport } from "../src/blacklist.js";

type MeasurePage = (page: Page) => Promise<(restart?: boolean) => Promise<void>>;

export async function memberBrowser(
  page: Page,
  h: Awaited<ReturnType<typeof harness>>,
  checkpoint: () => Promise<void>,
  measurePage: MeasurePage,
) {
  process.env.ADDON_SUBMISSIONS_ENABLED = "1";
  const url = h.cfg.origin;
  await expect(page.getByRole("link", {name: "Open my weekly agenda"})).toHaveAttribute("href", "/availability.html");
  const staffAccount = page.getByRole("heading", {name: "Your staff account"});
  await checkpoint();
  await page.goto(url + "/addon.html");
  await expect(
    page.getByText("Waiting for the first verified release."),
  ).toBeVisible();
  await h.pool.query(
    "INSERT INTO addon_releases VALUES('1.0.0',now(),'Original',$1,$2)",
    ["0".repeat(64), Buffer.from("browser fixture")],
  );
  await checkpoint();
  await page.reload();
  await expect(
    page.getByRole("link", { name: "Download OlympusMytikas-1.0.0.zip" }),
  ).toBeVisible();
  const archive = await publishAddon(page, h, measurePage);
  await registeredAccountDownload(page, h, archive, measurePage);
  await checkpoint();
  await page.goto(url + "/blacklist.html");
  await expect(page.getByText("Waiting for a current worker status report.")).toBeVisible();
  await expect(page.getByText("No reports imported.")).toBeVisible();
  await reportBlacklistConfiguration(h.pool, false, {DISCORD_GUILD_ID:"34"});
  await checkpoint(); await page.reload();
  await expect(page.getByText("Configure the bot token and blacklist channel ID on the worker to read Discord history.")).toBeVisible();
  const configured = {DISCORD_BOT_TOKEN:"fixture-only", DISCORD_GUILD_ID:"34", DISCORD_BLACKLIST_CHANNEL_ID:"12"};
  await reportBlacklistConfiguration(h.pool,false,configured);
  await checkpoint(); await page.reload();
  await expect(page.getByText("Waiting for the worker’s first successful Discord history check.")).toBeVisible();
  await h.pool.query("INSERT INTO integration_health VALUES('blacklist-history',now())");
  await reportBlacklistConfiguration(h.pool,true,configured);
  await checkpoint(); await page.reload();
  await expect(page.getByText("Discord history checks are current.")).toBeVisible();
  await expect(page.getByText("No reports imported.")).toBeVisible();
  await h.pool.query("UPDATE integration_health SET succeeded_at=now()-interval '16 minutes' WHERE lane='blacklist-history'");
  await checkpoint(); await page.reload();
  await expect(page.getByText(/Discord history checks are overdue/)).toBeVisible();
  await transaction(h.pool, async (c) => {
    await importReport(
      c,
      {
        id: "12345",
        channel_id: "12",
        author: { id: "432" },
        timestamp: new Date(),
        content: "Name: Absent\nSurname: Character\nReason: Officer fixture",
      },
      "34",
      "12",
    );
  });
  await checkpoint();
  await page.reload();
  await expect(page.getByText("Officer fixture")).toBeVisible();
  const blockedMember = new Client(url);
  await blockedMember.signup("Absent Character");
  const application = (await blockedMember.application()).application;
  await h.pool.query("INSERT INTO blacklist_checkpoint VALUES('12','12345')");
  await h.pool.query(
    "INSERT INTO blacklist_checks VALUES('absent character',current_date,now(),'MATCH',true)",
  );
  await h.pool.query(
    "INSERT INTO blacklist_warnings(character_key,character_name,delivered_id) VALUES ('absent character','Absent Character',NULL),('absent character','Absent Character','7654')",
  );
  await h.pool.query("INSERT INTO blacklist_reports SELECT '12346',guild_id,channel_id,reporter_id,reported_at,'Past Report','past report','Old report',now(),$1,'Corrected' FROM blacklist_reports WHERE message_id='12345'",[h.admin.id]);
  await transaction(h.pool, c => importReport(c, {
    id: "12348", channel_id: "12", author: {id: "678"}, timestamp: new Date(),
    content: "Name: Absent\nSurname: Neighbor\nReason: Neighbor report",
  }, "34", "12"));
  await checkpoint();
  await page.reload();

  const table = page.getByRole("table", {name: "Blacklist reports"});
  const reportRow = (name: string) => table.getByRole("row").filter({
    has: page.getByRole("rowheader", {name, exact: true}),
  });
  const target = reportRow("Absent Character"), neighbor = reportRow("Absent Neighbor"), past = reportRow("Past Report");
  await expect(page.getByRole("table")).toHaveCount(1);
  await expect(table.getByRole("columnheader")).toHaveText(["Character", "Report", "Guild checks", "Moderation"]);
  await expect(table.getByRole("rowheader")).toHaveCount(3);
  const bot = page.getByRole("region", {name: "Discord bot"});
  await expect(bot).toContainText("Last successful Discord history check");
  await expect(bot).toContainText("Last processed channel message 12345");
  await expect(target).toContainText("Officer fixture");
  await expect(target).toContainText("Reported by 432");
  await expect(target).toContainText("MATCH");
  await expect(target.getByRole("link", {name: "Source message"})).toHaveAttribute("href", "https://discord.com/channels/34/12/12345");
  await expect(target.getByRole("link", {name: /Application/})).toHaveAttribute("href", "/admin.html#" + application.id);
  await expect(neighbor).toContainText("Neighbor report");
  await expect(neighbor).toContainText("Awaiting armory check");
  await expect(neighbor).toContainText("No matching application.");
  await expect(neighbor.getByRole("link", {name: "Source message"})).toHaveAttribute("href", "https://discord.com/channels/34/12/12348");
  await expect(past).toContainText("Corrected");
  await expect(past.getByText("Void report", {exact:true})).toHaveCount(0);
  const region = page.getByRole("region", {name: "Report history"});
  await region.focus();
  await expect(region).toBeFocused();
  const layout = await region.evaluate(el => {
    el.scrollLeft = el.scrollWidth;
    return { scrollLeft: el.scrollLeft, viewport: innerWidth, pageWidth: document.documentElement.scrollWidth };
  });
  expect(layout.scrollLeft).toBeGreaterThan(0);
  expect(layout.pageWidth).toBeLessThanOrEqual(layout.viewport + 1);

  const search = page.getByRole("search");
  await search.getByLabel("Character name").fill("Absent");
  await checkpoint();
  await search.getByRole("button", {name: "Search"}).click();
  await expect(table.getByRole("rowheader")).toHaveCount(2);
  await expect(past).toHaveCount(0);
  await expect(target.getByText(/Warning #.*Pending/)).toBeVisible();
  await expect(target.getByText(/Warning #.*Delivered/)).toBeVisible();
  const targetReason = target.getByLabel("Correction reason");
  await expect(targetReason).toBeHidden();
  await target.getByText("Void report", {exact: true}).focus();
  await page.keyboard.press("Enter");
  await expect(targetReason).toBeVisible();
  await expect(neighbor.getByLabel("Correction reason")).toBeHidden();
  await targetReason.fill("Wrong character");
  await target.getByRole("button", { name: "Void mistaken report" }).click();
  await expect(target).toContainText("Wrong character");
  await expect(target).toContainText("Voided by " + h.admin.id);
  await expect(target.getByRole("rowheader")).toBeFocused();
  await expect(target.getByText(/Warning #.*Withdrawn/)).toBeVisible();
  await expect(target.getByText(/Warning #.*Delivered/)).toBeVisible();
  await expect(neighbor.getByText("Void report", {exact:true})).toBeVisible();
  await expect(neighbor).not.toContainText("Wrong character");
  // A reconciliation scan can later confirm Discord accepted the withdrawn job.
  await h.pool.query(
    "UPDATE blacklist_warnings SET delivered_id='7655' WHERE character_key='absent character' AND withdrawn_at IS NOT NULL",
  );
  await checkpoint();
  await page.reload();
  await expect(target.getByText(/Warning #.*Delivered/)).toHaveCount(2);
  await expect(target.getByText(/Warning #.*Withdrawn/)).toHaveCount(0);
  await search.getByLabel("Character name").fill("No such fixture");
  await checkpoint();
  await search.getByRole("button", {name:"Search"}).click();
  await expect(page.getByText("No matching reports.")).toBeVisible();
  await expect(page.getByRole("rowheader")).toHaveCount(0);
  for (const width of [390, 1200]) {
    await page.setViewportSize({ width, height: 844 });
    await checkpoint();
    await page.goto(url + "/account.html?discord=cancelled");
    await expect(
      page.getByRole("heading", { name: "Member Home" }),
    ).toBeVisible();
    await expect(page.getByText("Current release · 1.0.1")).toBeVisible();
    await expect(staffAccount).toBeVisible();
  }
  await page.route("**/api/discord", (route) =>
    route.fulfill({
      json: {
        configured: true,
        invite: "https://discord.gg/fixture",
        membership: "confirmed",
        link: { username: "BrowserFixture" },
        checkedAt: new Date().toISOString(),
      },
    }),
  );
  await checkpoint();
  await page.reload();
  await expect(staffAccount).toBeVisible();
  await page.unroute("**/api/discord");
  await page.route("**/api/discord", (route) =>
    route.fulfill({
      json: { configured: true, invite: "https://discord.gg/fixture" },
    }),
  );
  await page.route("**/api/discord/link", (route) =>
    route.fulfill({
      json: { url: url + "/account.html?discord=cancelled#linked" },
    }),
  );
  await page.getByRole("button", {name: "Unlink Discord"}).click();
  await expect(page.getByRole("button", {name: "Link Discord account"})).toBeVisible();
  await expect(staffAccount).toBeVisible();
  await checkpoint();
  await page.getByRole("button", { name: "Link Discord account" }).click();
  await expect(page).toHaveURL(/#linked$/);
  await checkpoint();
  await page.unroute("**/api/discord");
  await page.unroute("**/api/discord/link");
  // Exercise direct visits when the session expires.
  for (const name of ["addon", "blacklist"]) {
    await page.route(name === "addon" ? "**/api/addon" : "**/api/blacklist*", (route) =>
      route.fulfill({ status: 403, json: { error: "Denied" } }),
    );
    await checkpoint();
    await page.goto(url + "/" + name + ".html");
    await expect(page.getByText("Denied")).toBeVisible();
    await page.unroute(name === "addon" ? "**/api/addon" : "**/api/blacklist*");
  }
  await applicantRevocation(page, h, archive, measurePage);
  await pausedMembership(page, h, checkpoint);
  await page.setViewportSize({ width: 390, height: 844 });
  await checkpoint();
  await page.goto(url + "/account.html");
  await expect(staffAccount).toBeVisible();
}

async function publishAddon(adminPage: Page, h: Awaited<ReturnType<typeof harness>>, measurePage: MeasurePage) {
  const staff = new Client(h.cfg.origin);
  await staff.login();
  const context = await adminPage.context().browser()!.newContext();
  const [name, value] = staff.cookie.split("=");
  await context.addCookies([{name: name!, value: value!, url: h.cfg.origin}]);
  const page = await context.newPage();
  const checkpoint = await measurePage(page);
  try {
    await page.goto(h.cfg.origin + "/addon.html");
    await publishFiles(page);
    await page.getByLabel("Upload type").selectOption("release");
    return await submitRelease(page, h, checkpoint);
  } finally {
    await checkpoint(false);
    await context.close();
  }
}

async function submitRelease(page: Page, h: Awaited<ReturnType<typeof harness>>, checkpoint: () => Promise<void>) {
  const version = "1.0.1", archive = packageZip(version);
  const file = {name: "Guild officer’s build (final).zip", mimeType: "application/zip", buffer: archive};
  const form = page.getByRole("form", {name: "Submit an Olympus release"});
  const fileField = form.getByLabel("Addon ZIP");
  const notesField = form.getByLabel("Release notes"), publish = form.getByRole("button", {name: "Submit for review"});
  const alert = page.locator("#message");
  const versionField = form.getByLabel("Release version");
  await versionField.fill(version);
  await notesField.fill("Player-visible changes");
  await expect(fileField).toHaveAccessibleDescription(/OlympusMytikas\.toc/);
  await fileField.setInputFiles({...file, buffer: Buffer.alloc(8_000_001)});
  await publish.click();
  await expect(alert).toContainText("8 MB");
  await fileField.setInputFiles(file);
  await notesField.fill("  ");
  await publish.click();
  await expect(alert).toContainText("Describe the player-visible changes");
  await notesField.fill("é".repeat(1025));
  await publish.click();
  await expect(alert).toContainText("2,048 UTF-8 bytes");
  const notes = "Édition été\nTarget fixes & bindings";
  await notesField.fill(notes);
  await fileField.setInputFiles({...file, buffer: packageZip("version missing")});
  const refused = page.waitForResponse(r => r.url().endsWith("/api/admin/addon/releases"));
  await publish.click();
  expect((await refused).status()).toBe(400);
  await expect(alert).toContainText(/version/i);
  await expect(notesField).toHaveValue(notes);

  await fileField.setInputFiles(file);
  const request = page.waitForRequest(r => r.url().endsWith("/api/admin/addon/releases"));
  let resume!: () => void;
  const held = new Promise<void>(resolve => { resume = resolve; });
  await page.route("**/api/admin/addon/releases", async route => {
    await held;
    await route.continue();
  }, {times: 1});
  try {
    await publish.focus();
    await page.keyboard.press("Enter");
    const headers = (await request).headers();
    expect(headers["x-addon-version"]).toBe(version);
    expect(headers["x-addon-sha256"]).toBe(createHash("sha256").update(archive).digest("hex"));
    await expect(form.getByRole("status")).toContainText("Uploading and verifying " + file.name);
    await expect(publish).toBeDisabled();
  } finally { resume(); }
  await expect(alert).toHaveText(/Version 1.0.1 · Queued/);
  await expect(page.getByText("Version 1.0.1 · Queued", {exact:true})).toBeVisible();
  await expect(page.getByRole("link", {name: "Download OlympusMytikas-1.0.1.zip"})).toHaveCount(0);
  await expect(fileField).toHaveValue("");

  const skip = form.getByRole("button", {name:"Skip checksum verification"});
  await skip.click();
  await versionField.fill("0.8.0");
  await notesField.fill("Minor fixes");
  await fileField.setInputFiles({...file, buffer: packageZip("0.8.0")});
  const skipped = page.waitForRequest(r => r.url().endsWith("/api/admin/addon/releases"));
  await publish.click();
  const skipHeaders = (await skipped).headers();
  expect(skipHeaders["x-addon-checksum-mode"]).toBe("skip");
  expect(skipHeaders["x-addon-sha256"]).toBeUndefined();
  await expect(alert).toHaveText(/Version 0.8.0 · Queued/);
  await expect(skip).toHaveAttribute("aria-pressed","false");

  const changed = packageZip(version, zip => zip.addFile("OlympusMytikas/README.txt", Buffer.from("Changed package")));
  await versionField.fill(version);
  await notesField.fill("Revised release notes");
  await fileField.setInputFiles({...file, buffer: changed});
  await publish.click();
  await expect(alert).toContainText("already has a submission with different ZIP bytes or notes");
  await expect(publish).toBeEnabled();

  // The response is lost after staging. A retry returns the same submission.
  await versionField.fill("0.9.1");
  await fileField.setInputFiles({...file, buffer: packageZip("0.9.1")});
  await loseUploadResponse(page, "/api/admin/addon/releases");
  const lostResponse = page.waitForResponse(r => r.url().endsWith("/api/admin/addon/releases"));
  await publish.click();
  expect((await lostResponse).status()).toBe(202);
  await expect(alert).toContainText("Submission could not be confirmed.");
  const replay = page.waitForResponse(r => r.url().endsWith("/api/admin/addon/releases"));
  await publish.click();
  expect((await replay).status()).toBe(200);
  await expect(alert).toHaveText(/Version 0.9.1 · Queued/);
  await expect(page.getByText("Version 0.9.1 · Queued", {exact:true})).toHaveCount(1);

  // Exercise every user-facing phase as the external worker advances the fixture.
  const refresh = page.getByRole("button", {name: "Refresh status"});
  await h.pool.query("UPDATE addon_submissions SET status='review', archive_id=51, pr_number=2 WHERE version=$1", [version]);
  await refresh.click();
  await expect(page.getByRole("link", {name:"Pull request #2"})).toHaveAttribute("href", "https://github.com/Mytikas-Monster/OlympusMytikas/pull/2");
  await h.pool.query("UPDATE addon_submissions SET status='blocked', detail='Archive requires review' WHERE version=$1", [version]);
  await refresh.click();
  await expect(page.getByText("Archive requires review")).toBeVisible();
  await transaction(h.pool, async client => {
    await client.query("INSERT INTO addon_releases(version,published_at,notes,sha256,archive) SELECT version,now(),notes,sha256,archive FROM addon_submissions WHERE version=$1",[version]);
    await client.query("UPDATE addon_submissions SET status='published',detail=NULL,archive=NULL,curseforge_file_id=77 WHERE version=$1",[version]);
  });
  await refresh.click();
  await expect(page.getByRole("link", {name:"GitHub release v1.0.1"})).toHaveAttribute("href", "https://github.com/Mytikas-Monster/OlympusMytikas/releases/tag/v1.0.1");
  await expect(page.getByText("CurseForge file #77")).toBeVisible();
  await checkpoint();
  const destination = await page.getByRole("link", {name:"Submission #1", exact:true}).getAttribute("href");
  process.env.ADDON_SUBMISSIONS_ENABLED = "0";
  await page.goto(h.cfg.origin + "/account.html");
  await page.goto(h.cfg.origin + "/addon.html" + destination);
  await expect(page.getByText("Olympus release submissions are paused.")).toBeVisible();
  await expect(page.getByRole("link", {name:"GitHub release v1.0.1"})).toBeVisible();
  await expect(form).toHaveCount(0);
  process.env.ADDON_SUBMISSIONS_ENABLED = "1";
  await page.reload();
  await expect(page.getByRole("heading", {name: "Current release · 1.0.1"})).toBeVisible();
  await versionField.fill(version);
  await notesField.fill("Revised release notes");
  await fileField.setInputFiles(file);
  // A sign-out in another tab invalidates an already open upload form.
  const account = await page.context().newPage();
  try {
    await account.goto(new URL("/account.html",page.url()).href);
    await account.getByRole("button", {name:"Sign out",exact:true}).click();
    await expect(account.getByRole("button", {name:"Sign in",exact:true})).toBeVisible();
  } finally { await account.close(); }
  const expired = page.waitForResponse(r => r.url().endsWith("/api/admin/addon/releases"));
  await publish.click();
  expect((await expired).status()).toBe(403);
  await expect(alert).toContainText("Session token missing or expired.");
  return archive;
}

async function registeredAccountDownload(page: Page, h: Awaited<ReturnType<typeof harness>>, archive: Buffer, measurePage: MeasurePage) {
  const email = "registered-no-application@example.test";
  await h.pool.query(
    "INSERT INTO users(email,password_hash,role,email_verified_at,activation_exempt) SELECT $1,password_hash,'USER',now(),false FROM users WHERE id=$2",
    [email,h.admin.id],
  );
  const context = await page.context().browser()!.newContext();
  try {
    const member = await context.newPage();
    const checkpoint = await measurePage(member);
    await member.goto(h.cfg.origin + "/account.html");
    await expect(member.getByRole("button", {name:"Sign in",exact:true})).toBeVisible();
    // Visitors get only the public tabs; the public addon files stay reachable by their direct link.
    const nav = member.getByRole("navigation", {name: "Main navigation"});
    await expect(nav.getByRole("link")).toHaveText(["The summit", "Our fighters", "Your account"]);
    await expect(myTikas(member)).toHaveCount(0);
    await checkpoint();
    await member.goto(h.cfg.origin + "/addon.html");
    await expect(member.getByText("Sign in to see member releases.")).toBeVisible();
    await expect(member.getByRole("link", {name: "guild-setup.lua", exact:true})).toBeVisible();
    await expect(member.getByRole("link", {name: "officer-list.txt", exact:true})).toHaveCount(0);
    await expect(member.getByRole("complementary", {name: "Admin publishing"})).toHaveCount(0);
    await expect(member.getByRole("form", {name: "Submit an Olympus release"})).toHaveCount(0);
    await checkpoint();
    await member.getByRole("link", {name: "Member Home", exact:true}).click();
    await member.locator("#login-email").fill(email);
    await member.locator("#login-password").fill(PASS);
    await member.getByRole("button", {name: "Sign in", exact:true}).click();
    await expect(member.getByText("There is no guild application associated with your account.")).toBeVisible();
    await checkpoint();
    await openMyTikas(member);
    await member.getByRole("link", {name:"Mytikas Addon", exact:true}).click();
    const privateLink = member.getByRole("link", {name:"officer-list.txt", exact:true});
    await expect(privateLink).toBeVisible();
    const privateUrl = new URL((await privateLink.getAttribute("href"))!, member.url());
    expect(await (await context.request.get(privateUrl.href)).text()).toBe("synthetic private list");
    await expect(member.getByRole("button", {name:/Make (public|private)/})).toHaveCount(0);
    const [download] = await Promise.all([
      member.waitForEvent("download"),
      member.getByRole("link", {name: "Download OlympusMytikas-1.0.1.zip"}).click(),
    ]);
    expect(download.suggestedFilename()).toBe("OlympusMytikas-1.0.1.zip");
    expect(await readFile((await download.path())!)).toEqual(archive);
    await expect(member.getByRole("form", {name: "Submit an Olympus release"})).toHaveCount(0);
    await checkpoint(false);
  } finally { await context.close(); }
}

async function pausedMembership(page: Page, h: Awaited<ReturnType<typeof harness>>, checkpoint: () => Promise<void>) {
  const url = h.cfg.origin;
  const approved = new Client(url), reopened = new Client(url), staff = new Client(url);
  await staff.login();
  expect((await approved.signup("Pause Approved")).status).toBe(201);
  expect((await reopened.signup("Pause Reopened")).status).toBe(201);
  const approvedId = (await approved.application()).application.id;
  const reopenedId = (await reopened.application()).application.id;
  expect((await staff.request(`/api/admin/applications/${approvedId}/approve`, {})).status).toBe(200);
  expect((await staff.request(`/api/admin/applications/${reopenedId}/reject`, {})).status).toBe(200);
  expect((await staff.request(`/api/admin/applications/${reopenedId}/reopen`, {})).status).toBe(200);

  const context = page.context();
  const staffCookies = await context.cookies();
  const previous = process.env.MEMBERSHIP_DECISIONS_PAUSED;
  const previousAddon = process.env.ADDON_DOWNLOADS_PAUSED;
  const notice = page.locator("#workspace [role=status]");
  try {
    process.env.MEMBERSHIP_DECISIONS_PAUSED = "1";
    delete process.env.ADDON_DOWNLOADS_PAUSED;
    await checkpoint();
    await page.goto(url + "/account.html");
    await expect(page.getByRole("heading", {name: "Your staff account"})).toBeVisible();
    await expect(notice).toContainText("temporarily paused");
    await openMyTikas(page);
    await expect(page.getByRole("link", {name: "Raid Roster", exact: true})).toBeVisible();
    await expect(notice).toContainText("Addon downloads are temporarily paused.");
    await page.getByRole("link", {name: "Mytikas Addon", exact: true}).click();
    await expect(page.getByRole("form", {name: "Publish addon files"})).toBeVisible();
    await page.getByLabel("Upload type").selectOption("release");
    await expect(page.getByRole("form", {name: "Submit an Olympus release"})).toBeVisible();
    await expect(page.getByText("Addon downloads are temporarily paused.")).toBeVisible();
    await expect(page.getByRole("link", {name: /^Download OlympusMytikas/})).toHaveCount(0);
    const publicFile = page.getByRole("listitem").filter({hasText:"guild-setup.lua"});
    await expect(publicFile.getByRole("link")).toHaveCount(0);
    const managed = (await staff.request("/api/admin/addon-files")).data;
    const downloadUrl = "/api/addon-files/" + managed.find((item:{filename:string}) => item.filename === "guild-setup.lua").id;
    await publicFile.getByRole("button",{name:"Make private"}).click();
    await expect(publicFile.getByRole("button",{name:"Make public"})).toBeVisible();
    const signedOut = new Client(url);
    expect((await signedOut.request(downloadUrl)).status).toBe(503);
    process.env.ADDON_DOWNLOADS_PAUSED = "0";
    expect((await signedOut.request(downloadUrl)).status).toBe(404);
    delete process.env.ADDON_DOWNLOADS_PAUSED;
    await checkpoint();
    await page.goto(url + "/admin.html#" + approvedId);
    await expect(notice).toContainText("temporarily paused");
    const detail = page.locator("#detail");
    await expect(detail.getByText("Submission notifications")).toBeVisible();
    await detail.getByText("Submission history (1)").click();
    await expect(detail.getByRole("heading", {name: "Revision 1 · Pause Approved"})).toBeVisible();
    await expect(detail.getByRole("heading", {name: "Application timeline"})).toBeVisible();
    await expect(detail.getByRole("button")).toHaveCount(0);
    await expect(detail.getByLabel("Review note", {exact: false})).toHaveCount(0);
    await expect(page.getByText("Edit Raid Rosters", {exact: true})).toBeVisible();

    await context.clearCookies();
    await checkpoint();
    await page.goto(url + "/account.html");
    await expect(notice).toContainText("You can still apply");
    await expect(page.getByRole("button", {name: "Create account & apply"})).toBeEnabled();
    for (const client of [approved, reopened]) {
      const [name, value] = client.cookie.split("=");
      await context.addCookies([{name: name!, value: value!, url}]);
      await checkpoint();
      await page.reload();
      await expect(page.getByText("Current guild rules", {exact: true})).toBeVisible();
      await expect(notice).toContainText("temporarily paused");
      if (client === approved) {
        await expect(page.getByText("APPROVED", {exact: true})).toBeVisible();
        await expect(page.getByRole("button", {name: "Check now"})).toHaveCount(0);
        await expect(page.getByText(/Automatic checks run every/)).toHaveCount(0);
        await expect(page.getByRole("link", {name: "Open character in the armory"})).toBeVisible();
        await expect(page.getByRole("heading", {name: "Mytikas Addon"})).toHaveCount(0);
        process.env.ADDON_DOWNLOADS_PAUSED = "0";
        await checkpoint();
        await page.reload();
        await expect(notice).toContainText("Membership decisions");
        await expect(notice).not.toContainText("Addon downloads");
        await expect(page.getByRole("button", {name: "Check now"})).toHaveCount(0);
        await openMyTikas(page);
        await page.getByRole("link", {name: "Mytikas Addon", exact: true}).click();
        await expect(page.getByRole("link", {name: "Download OlympusMytikas-1.0.1.zip"})).toBeVisible();
        await expect(page.getByRole("form", {name: "Submit an Olympus release"})).toHaveCount(0);

        process.env.MEMBERSHIP_DECISIONS_PAUSED = "0";
        process.env.ADDON_DOWNLOADS_PAUSED = "1";
        await checkpoint();
        await page.goto(url + "/account.html");
        await expect(notice).toHaveText("Addon downloads are temporarily paused.");
        await expect(page.getByRole("button", {name: "Check now"})).toBeVisible();
        await openMyTikas(page);
        await expect(page.getByRole("link", {name: "Mytikas Addon", exact: true})).toBeVisible();
        process.env.MEMBERSHIP_DECISIONS_PAUSED = "1";
        delete process.env.ADDON_DOWNLOADS_PAUSED;
      } else {
        await page.getByRole("checkbox").check();
        await page.getByRole("button", {name: "Resubmit application"}).click();
        await expect(page.getByText("Your revised application has been submitted.")).toBeVisible();
        await expect(page.getByText("Submission history (2)")).toBeVisible();
      }
    }
  } finally {
    if (previous === undefined) delete process.env.MEMBERSHIP_DECISIONS_PAUSED;
    else process.env.MEMBERSHIP_DECISIONS_PAUSED = previous;
    if (previousAddon === undefined) delete process.env.ADDON_DOWNLOADS_PAUSED;
    else process.env.ADDON_DOWNLOADS_PAUSED = previousAddon;
    await context.clearCookies();
    await context.addCookies(staffCookies);
  }
}

async function applicantRevocation(adminPage: Page, h: Awaited<ReturnType<typeof harness>>, archive: Buffer, measurePage: MeasurePage) {
  // Absent Character is now awaiting review after the administrator's correction.
  const url = h.cfg.origin;
  const context = await adminPage.context().browser()!.newContext();
  try {
    const applicant = await context.newPage();
    const checkpoint = await measurePage(applicant);
    await applicant.goto(url + "/account.html");
    await applicant.locator("#login-email").fill("absent.character@example.test");
    await applicant.locator("#login-password").fill(PASS);
    await applicant.getByRole("button", { name: "Sign in", exact: true }).click();
    await openMyTikas(applicant);
    const nav = applicant.getByRole("navigation");
    const addonTab = nav.getByRole("link", { name: "Mytikas Addon", exact: true });
    const addonCard = applicant.getByRole("heading", { name: "Mytikas Addon", exact: true });
    await expect(addonTab).toBeVisible();
    await expect(addonCard).toBeVisible();
    await expect(applicant.getByText("Current guild rules", {exact: true})).toBeVisible();
    await expect(nav.getByRole("link", { name: "Blacklist", exact: true })).toHaveCount(0);
    await checkpoint();
    await addonTab.click();
    const downloadLink = applicant.getByRole("link", {name: "Download OlympusMytikas-1.0.1.zip"});
    await expect(downloadLink).toBeVisible();
    await expect(applicant.getByRole("form", {name:"Submit an Olympus release"})).toHaveCount(0);
    const bookmark = new URL((await downloadLink.getAttribute("href"))!, url).href;
    const download = await context.request.get(bookmark);
    expect(download.status()).toBe(200);
    expect(await download.body()).toEqual(archive);

    const reason = "Private officer finding for this fixture.";
    await transaction(h.pool, c => importReport(c, {
      id: "12347", channel_id: "12", author: {id: "432"}, timestamp: new Date(),
      content: "Name: Absent\nSurname: Character\nReason: " + reason,
    }, "34", "12"));
    // A previously displayed link and a direct visit must enforce the new report immediately.
    const denied = await context.request.get(bookmark);
    expect(denied.status()).toBe(403);
    expect(denied.headers()["cache-control"]).toContain("no-store");
    await checkpoint();
    await applicant.reload();
    await expect(applicant.getByText("Member releases are unavailable for this account.")).toBeVisible();
    await expect(applicant.getByRole("link", {name: "guild-setup.lua", exact:true})).toBeVisible();
    await expect(applicant.getByRole("link", {name: "officer-list.txt", exact:true})).toHaveCount(0);
    await expect(downloadLink).toHaveCount(0);
    await checkpoint();
    await applicant.getByRole("link", { name: "Member Home", exact: true }).click();
    await expect(applicant.getByText("BLACKLISTED", {exact: true})).toBeVisible();
    await expect(applicant.getByText("Current guild rules", {exact: true})).toBeVisible();
    await openMyTikas(applicant);
    await expect(addonTab).toBeVisible();
    await expect(addonCard).toHaveCount(0);
    await expect(applicant.getByText(reason, {exact: true})).toHaveCount(0);
    await checkpoint();
    await applicant.goto(url + "/blacklist.html?q=Absent");
    await expect(applicant.getByRole("alert")).toHaveText("Admin permission required.");
    await expect(applicant.getByRole("table")).toHaveCount(0);
    await expect(applicant.getByRole("region", {name:"Report history"})).toHaveCount(0);
    await expect(applicant.getByRole("link", {name:"Source message"})).toHaveCount(0);
    await expect(applicant.getByText(reason, {exact: true})).toHaveCount(0);
    // Administration of visibility and eligibility to receive private bytes are independent.
    try {
      await h.pool.query("UPDATE users SET role='ADMIN' WHERE email=$1", ["absent.character@example.test"]);
      await checkpoint();
      await applicant.goto(url + "/addon.html");
      const secret = applicant.getByRole("listitem").filter({hasText:"officer-list.txt"});
      await expect(secret.getByText("officer-list.txt",{exact:true})).toBeVisible();
      await expect(secret.getByRole("link")).toHaveCount(0);
      await secret.getByRole("button",{name:"Make public"}).click();
      await expect(secret.getByRole("link",{name:"officer-list.txt"})).toBeVisible();
      await secret.getByRole("button",{name:"Make private"}).click();
      await expect(secret.getByRole("button",{name:"Make public"})).toBeVisible();
      await expect(secret.getByRole("link")).toHaveCount(0);
    } finally {
      await h.pool.query("UPDATE users SET role='USER' WHERE email=$1", ["absent.character@example.test"]);
    }
    await checkpoint(false);
  } finally {
    await context.close();
  }
}
