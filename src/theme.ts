import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Express, RequestHandler } from "express";
import { assertRole } from "./applications.js";
import { transaction, type Pool } from "./db.js";
import { HttpError } from "./validation.js";

export const themes = ["classic", "marble", "night", "warcamp", "highhall"];
const latest = "SELECT theme FROM site_theme_events ORDER BY id DESC LIMIT 1";

export async function activeTheme(pool: Pool): Promise<string> {
  return (await pool.query(latest)).rows[0]?.theme ?? "classic";
}

// Themes are stylesheets layered over the current UI; markup and behaviour never change.
export async function themeCss(theme: string, directory = resolve("public/themes")) {
  if (theme === "classic") return "";
  const files = ["base", theme].map((name) => readFile(resolve(directory, name + ".css"), "utf8"));
  return (await Promise.all(files)).join("\n");
}

export function installTheme(app: Express, pool: Pool, admin: RequestHandler) {
  app.get("/theme.css", async (_req, res) => {
    let css = "";
    try {
      css = await themeCss(await activeTheme(pool));
    } catch {
      console.error("Site theme unavailable; serving the current UI.");
    }
    // private keeps the CDN from storing it or replacing no-cache with its browser cache TTL, so a saved design
    // reaches every visitor on their next page load.
    res.set("Cache-Control", "private, no-cache").type("css").send(css);
  });
  app.get("/api/admin/theme", admin, async (_req, res) => {
    res.json({ theme: await activeTheme(pool) });
  });
  app.post("/api/admin/theme", admin, async (req, res) => {
    const theme = req.body.theme;
    if (!themes.includes(theme)) throw new HttpError(400, "Invalid site design.");
    await transaction(pool, async (c) => {
      await assertRole(c, req.user!.id, true);
      await c.query("INSERT INTO site_theme_events(theme,actor_id) VALUES ($1,$2)", [theme, req.user!.id]);
    });
    res.json({ theme });
  });
}
