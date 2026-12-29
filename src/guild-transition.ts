import type { PoolClient } from "pg";
import type { Pool } from "./db.js";
import { HttpError } from "./validation.js";

export const currentGuild = { name: "Mytikas", slug: "mytikas" };
export const legacyGuild = { name: "Olympus Mytikas", slug: "olympus-mytikas" };

const fields = 'id::text AS revision, show_legacy AS "showLegacy", allow_legacy AS "allowLegacy", created_at AS "updatedAt"';

export async function guildSettings(db: Pool | PoolClient) {
  const { rows } = await db.query(
    `SELECT ${fields} FROM guild_transition_events ORDER BY id DESC LIMIT 1`,
  );
  return rows[0] ?? { revision: "0", showLegacy: true, allowLegacy: true, updatedAt: null };
}

// Read the policy on each request. If the database is unavailable the public
// directory may still serve Mytikas, but never a potentially hidden roster.
export async function showLegacyFighters(pool: Pool): Promise<boolean> {
  try {
    return (await guildSettings(pool)).showLegacy;
  } catch {
    return false;
  }
}

// Only evaluate a legacy match when committing the result. An admin can end
// the grace period while a remote request is in flight. The shared lock and
// the settings writer's exclusive lock serialize that decision across hosts.
export async function membershipDecision(c: PoolClient, result: string) {
  if (result !== "LEGACY_MATCH") return result;
  await c.query("SELECT pg_advisory_xact_lock_shared(5)");
  return (await guildSettings(c)).allowLegacy ? "MATCH" : "GUILD_MISMATCH";
}

export async function saveGuildSettings(c: PoolClient, actor: string, input: Record<string, unknown>) {
  const { showLegacy, allowLegacy, revision } = input;
  if (typeof showLegacy !== "boolean" || typeof allowLegacy !== "boolean" ||
      typeof revision !== "string" || !/^(0|[1-9]\d{0,18})$/.test(revision) ||
      Object.keys(input).length !== 3)
    throw new HttpError(400, "Invalid guild transition settings.");
  await c.query("SELECT pg_advisory_xact_lock(5)");
  const current = await guildSettings(c);
  if (current.revision !== revision)
    throw new HttpError(409, "Guild transition settings changed. Reload and review before saving.");
  if (current.showLegacy === showLegacy && current.allowLegacy === allowLegacy) return current;
  const { rows } = await c.query(
    `INSERT INTO guild_transition_events(show_legacy,allow_legacy,actor_id)
     VALUES ($1,$2,$3) RETURNING ${fields}`,
    [showLegacy, allowLegacy, actor],
  );
  return rows[0];
}
