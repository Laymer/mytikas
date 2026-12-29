import { ARMORY_BASE, limitedText, profileUrl } from "./armory.js";
import { currentGuild, legacyGuild } from "./guild-transition.js";
import { HttpError } from "./validation.js";

type Guild = typeof currentGuild;
const region = "us";
// Document IDs published by Blizzard's guild-profile client for its read-only queries.
const documents = {
  GetEssentialGuildData: "a38169a9f8c90daf2c1bb1bd8a608e34b43e075ddd7f96d657c2eb83282b310f",
  GetGuildRoster: "5f32b85faa248d321a08645d470fb38b82be64b9abd8b5b5fd2816620546794b",
};
const pageSize = 25;
const freshForMs = 15 * 60_000;
const retryAfterMs = 30_000;
const byName = new Intl.Collator("en-US");

interface Fighter {
  name: string;
  class: string;
  level: number;
  armoryUrl: string;
}
export interface FightersPage {
  fighters: Fighter[];
  total: number;
  page: number;
  pageCount: number;
  updatedAt: string;
  stale: boolean;
  showLegacy: boolean;
  partial: boolean;
}

async function queryGuild(transport: typeof fetch, target: Guild, operationName: keyof typeof documents) {
  const guild = { region, nameSlug: target.slug };
  const variables = operationName === "GetGuildRoster"
    ? { guild, showMessageOfTheDay: false, showRoles: false }
    : { guild };
  const response = await transport(`${ARMORY_BASE}/en-us/graphql`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept-Language": "en-US",
      "Referer": `${ARMORY_BASE}/en-us/forever/us/armory/guild/${target.slug}`,
      "X-Static": "false",
    },
    body: JSON.stringify({
      operationName, variables,
      extensions: { persistedQuery: { version: 1, sha256Hash: documents[operationName] } },
    }),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("Armory request failed");
  }
  const result = JSON.parse(await limitedText(response, 2_000_000));
  if (result?.errors?.length || !result?.data?.Guild)
    throw new Error("Incomplete armory response");
  return result.data.Guild;
}

type RankedMember = { rank: number; fighter: Fighter };

async function fetchRoster(transport: typeof fetch, target: Guild) {
  const [identity, listing] = await Promise.all([
    queryGuild(transport, target, "GetEssentialGuildData"),
    queryGuild(transport, target, "GetGuildRoster"),
  ]);
  if (identity.name !== target.name || identity.ruleset?.name !== "PvP"
      || listing._id !== `${region}-none-${target.slug}` || !Array.isArray(listing.roster)
      || !Number.isSafeInteger(identity.memberCount) || identity.memberCount < 0)
    throw new Error("Unexpected armory guild or member count");

  const members = new Map<string, RankedMember>();
  for (const row of listing.roster) {
    const character = row?.character;
    const rank = row?.rank?.rankId;
    if (!Number.isSafeInteger(rank) || rank < 0 || character?.region !== region
        || typeof character._id !== "string" || !character._id.trim()
        || typeof character.name !== "string" || !character.name.trim()
        || (character.surname != null && typeof character.surname !== "string")
        || typeof character.class?.name !== "string" || !character.class.name.trim()
        || !Number.isSafeInteger(character.level) || character.level < 1)
      throw new Error("Malformed armory guild member");
    const name = [character.name.trim(), character.surname?.trim()].filter(Boolean).join(" ");
    const fighter = { name, class: character.class.name, level: character.level, armoryUrl: profileUrl(name) };
    const prior = members.get(character._id);
    if (prior && (prior.rank !== rank || prior.fighter.name !== name
        || prior.fighter.level !== fighter.level || prior.fighter.class !== fighter.class))
      throw new Error("Conflicting armory character records");
    members.set(character._id, { rank, fighter });
  }
  if (members.size !== identity.memberCount) throw new Error("Incomplete armory roster");
  return members;
}

// Share refreshes and keep the last validated snapshot separately for each guild.
// A hidden guild is never requested or included, even from a previously warm cache.
function rosterCache(transport: typeof fetch, now: () => number, target: Guild) {
  let snapshot: { members: Map<string, RankedMember>; updatedAt: number } | undefined;
  let refresh: Promise<void> | undefined;
  let nextAttempt = 0;

  async function update() {
    try {
      const members = await fetchRoster(transport, target);
      const updatedAt = now();
      snapshot = { members, updatedAt };
      nextAttempt = updatedAt + freshForMs;
    } catch {
      // Keep the complete prior snapshot while the upstream service recovers.
      nextAttempt = now() + retryAfterMs;
    } finally {
      refresh = undefined;
    }
  }

  return async () => {
    if (now() >= nextAttempt) refresh ??= update();
    if (refresh) await refresh;
    return snapshot;
  };
}

export function createFightersProvider(transport: typeof fetch = fetch, now = Date.now) {
  const current = rosterCache(transport, now, currentGuild);
  const legacy = rosterCache(transport, now, legacyGuild);
  return async (requestedPage?: unknown, showLegacy = true): Promise<FightersPage> => {
    const snapshots = await Promise.all(showLegacy ? [current(), legacy()] : [current()]);
    const available = snapshots.filter(snapshot => snapshot !== undefined);
    if (!available.length) throw new HttpError(503, "The armory roster is temporarily unavailable.");
    const updatedAt = Math.min(...available.map(snapshot => snapshot.updatedAt));
    // Armory updates can briefly show a transferred character in both guilds.
    // Prefer Mytikas, then sort and paginate once across all visible members.
    const members = new Map<string, RankedMember>();
    const profiles = new Set<string>();
    for (const snapshot of available) {
      for (const [id, member] of snapshot.members) {
        if (members.has(id) || profiles.has(member.fighter.armoryUrl)) continue;
        members.set(id, member);
        profiles.add(member.fighter.armoryUrl);
      }
    }
    const fighters = Array.from(members.values())
      .sort((a, b) => a.rank - b.rank || byName.compare(a.fighter.name, b.fighter.name))
      .map(({ fighter }) => fighter);
    const pageCount = Math.max(1, Math.ceil(fighters.length / pageSize));
    const parsedPage = typeof requestedPage === "string" && /^\d+$/.test(requestedPage)
      ? Number(requestedPage) : requestedPage;
    const page = typeof parsedPage === "number" && Number.isSafeInteger(parsedPage) && parsedPage > 0
      ? Math.min(parsedPage, pageCount) : 1;
    return {
      fighters: fighters.slice((page - 1) * pageSize, page * pageSize),
      total: fighters.length, page, pageCount,
      showLegacy, partial: available.length !== snapshots.length,
      updatedAt: new Date(updatedAt).toISOString(),
      stale: now() - updatedAt >= freshForMs,
    };
  };
}
