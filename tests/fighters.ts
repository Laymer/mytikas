import assert from "node:assert/strict";
import { createFightersProvider } from "../src/fighters.js";
import { HttpError } from "../src/validation.js";

const guildId = "us-none-olympus-mytikas";
function member(id: number) {
  return {
    rank: { rankId: 5 },
    character: {
      _id: `us-summit-${id}`, name: "Summit", surname: String(id).padStart(2, "0"),
      level: id + 1, region: "us", class: { name: "Paladin" },
    },
  };
}
const rows = Array.from({ length: 27 }, (_, i) => member(i));
rows[26]!.rank.rankId = 0;
rows[26]!.character.name = "Bäba";
rows[26]!.character.surname = "Yäga";
const identity = { name: "Olympus Mytikas", ruleset: { name: "PvP" }, memberCount: rows.length };
const listing = { _id: guildId, roster: [...rows].reverse().concat(rows[0]!) };
let currentTime = Date.UTC(2026, 10, 24);
let calls = 0, currentCalls = 0;
type Reply = (operation: string) => Response;
const success: Reply = op => Response.json({ data: { Guild: op === "GetGuildRoster" ? listing : identity } });
let reply = success;
const transport: typeof fetch = async (url, init) => {
  assert.equal(url, "https://worldofwarcraft.blizzard.com/en-us/graphql");
  assert.equal(init?.method, "POST");
  assert.equal(init.redirect, "error");
  assert.ok(init.signal);
  const headers = new Headers(init.headers);
  const { operationName, variables, extensions } = JSON.parse(String(init.body));
  const primary = variables.guild.nameSlug === "mytikas";
  if (primary) {
    currentCalls++;
    assert.equal(headers.get("Referer"), "https://worldofwarcraft.blizzard.com/en-us/forever/us/armory/guild/mytikas");
    assert.deepEqual(variables.guild, { region: "us", nameSlug: "mytikas" });
  } else {
    calls++;
    assert.equal(headers.get("Referer"), "https://worldofwarcraft.blizzard.com/en-us/forever/us/armory/guild/olympus-mytikas");
    assert.deepEqual(variables.guild, { region: "us", nameSlug: "olympus-mytikas" });
  }
  assert.equal(extensions.persistedQuery.version, 1);
  assert.match(extensions.persistedQuery.sha256Hash, /^[a-f0-9]{64}$/);
  if (primary && reply === success)
    return Response.json({ data: { Guild: operationName === "GetGuildRoster"
      ? { _id: "us-none-mytikas", roster: [] }
      : { ...identity, name: "Mytikas", memberCount: 0 } } });
  return reply(operationName);
};
const getPage = createFightersProvider(transport, () => currentTime);
const [first, second] = await Promise.all([getPage(), getPage("999")]);
assert.equal(calls, 2);
assert.equal(currentCalls, 2);
assert.deepEqual({ total: first.total, page: first.page, pageCount: first.pageCount, stale: first.stale },
  { total: 27, page: 1, pageCount: 2, stale: false });
assert.equal(first.fighters.length, 25);
assert.equal(first.showLegacy, true);
assert.equal(first.partial, false);
assert.equal(second.page, 2);
assert.deepEqual(second.fighters.map(f => f.name), ["Summit 24", "Summit 25"]);
assert.deepEqual(first.fighters[0], {
  name: "Bäba Yäga", class: "Paladin", level: 27,
  armoryUrl: "https://worldofwarcraft.blizzard.com/en-us/forever/us/armory/character/b%C3%A4ba-y%C3%A4ga",
});
assert.equal(first.fighters[1]?.level, 1);
for (const invalid of [0, -1, "1e2", "0", "1.5", ["2"], undefined])
  assert.equal((await getPage(invalid)).page, 1);
assert.equal(calls, 2);
assert.equal(currentCalls, 2);

currentTime += 15 * 60_000;
reply = () => new Response("Overloaded", { status: 429 });
const stale = await getPage(2);
assert.deepEqual(stale, { ...second, stale: true });
await getPage();
assert.equal(calls, 4);
assert.equal(currentCalls, 4);
currentTime += 30_000;
reply = success;
const recovered = await getPage(2);
assert.equal(recovered.stale, false);
assert.equal(recovered.updatedAt, new Date(currentTime).toISOString());
assert.equal(calls, 6);
assert.equal(currentCalls, 6);

function fixture(guildData: unknown, rosterData: unknown) {
  return createFightersProvider(async (_url, init) => {
    const { operationName } = JSON.parse(String(init?.body));
    return Response.json({ data: { Guild: operationName === "GetGuildRoster" ? rosterData : guildData } });
  });
}
const unavailable = (e: unknown) => e instanceof HttpError && e.status === 503;
const singleName = {
  rank: { rankId: 1 },
  character: { ...member(0).character, name: "Áda", surname: null },
};
const solo = await fixture({ ...identity, memberCount: 1 }, { _id: guildId, roster: [singleName] })();
assert.equal(solo.fighters[0]?.name, "Áda");
assert.equal(solo.partial, true, "Incorrect identity for Mytikas cannot be used there");
assert.equal(solo.fighters[0]?.armoryUrl,
  "https://worldofwarcraft.blizzard.com/en-us/forever/us/armory/character/%C3%A1da");
for (const bad of [
  fixture({ ...identity, ruleset: { name: "PvE" } }, listing),
  fixture({ ...identity, name: "Other" }, listing),
  fixture({ ...identity, memberCount: 28 }, listing),
  fixture(identity, { ...listing, _id: "eu-none-olympus-mytikas" }),
  fixture(identity, { ...listing, roster: null }),
  fixture(identity, { ...listing, roster: [] }),
  fixture(identity, { ...listing, roster: [...listing.roster, { rank: { rankId: 2 }, character: rows[0]!.character }] }),
  fixture(identity, { ...listing, roster: [{ rank: rows[0]!.rank, character: { ...rows[0]!.character, region: "eu" } }] }),
  fixture(identity, { ...listing, roster: [null] }),
  createFightersProvider(async () => Response.json({ data: { Guild: listing }, errors: [{ message: "partial" }] })),
  createFightersProvider(async () => new Response("malformed")),
  createFightersProvider(async () => new Response("large", { headers: { "Content-Length": "2000001" } })),
  createFightersProvider(async () => { throw new Error("unavailable"); }),
]) await assert.rejects(() => bad(), unavailable);

let coldCalls = 0;
const cold = createFightersProvider(async () => {
  coldCalls++;
  return new Response(null, { status: 503 });
}, () => currentTime);
await assert.rejects(() => cold(1, false), unavailable);
await assert.rejects(() => cold(1, false), unavailable);
assert.equal(coldCalls, 2);
await assert.rejects(() => cold(), unavailable);
await assert.rejects(() => cold(), unavailable);
assert.equal(coldCalls, 4);
const empty = await fixture({ ...identity, memberCount: 0 }, { ...listing, roster: [] })("2");
assert.equal(empty.total, 0);
assert.equal(empty.page, 1);
assert.equal(empty.pageCount, 1);
assert.equal(empty.stale, false);
assert.deepEqual(empty.fighters, []);
// A transfer can temporarily leave the same ID in both rosters, or the same
// official profile URL under distinct IDs. Prefer the new guild in either case.
const transfer = member(0);
transfer.character.level = 60;
const duplicateName = member(100);
duplicateName.character.surname = "01";
duplicateName.character.level = 59;
const newRows = [transfer, duplicateName, member(30)];
let legacyDown = true;
let legacyCalls = 0;
const together = createFightersProvider(async (_url, init) => {
  const { variables, operationName } = JSON.parse(String(init?.body));
  if (variables.guild.nameSlug === "mytikas")
    return Response.json({ data: { Guild: operationName === "GetGuildRoster"
      ? { _id: "us-none-mytikas", roster: newRows }
      : { ...identity, name: "Mytikas", memberCount: newRows.length } } });
  legacyCalls++;
  if (legacyDown) return new Response(null, { status: 503 });
  return success(operationName);
}, () => currentTime);
const newOnly = await together(99, false);
assert.equal(legacyCalls, 0, "Hidden guild is not fetched");
assert.equal(newOnly.showLegacy, false);
assert.equal(newOnly.partial, false);
assert.equal(newOnly.page, 1);
assert.deepEqual(newOnly.fighters.map(f => f.level), [60, 59, 31]);
const partial = await together();
assert.equal(partial.partial, true);
assert.equal(partial.total, 3);
assert.equal(legacyCalls, 2);
legacyDown = false;
currentTime += 30_000;
const combined = await together();
assert.equal(combined.partial, false);
assert.equal(combined.total, 28);
assert.equal(combined.pageCount, 2);
assert.deepEqual(combined.fighters.slice(0, 3).map(f => f.level), [27, 60, 59]);
assert.deepEqual((await together("2")).fighters.map(f => f.name), ["Summit 24", "Summit 25", "Summit 30"]);
assert.deepEqual(await together(2, false), newOnly, "A cached mixed page never survives hiding the legacy guild");
legacyDown = true;
currentTime += 15 * 60_000;
const degraded = await together();
assert.equal(degraded.stale, true);
assert.equal(degraded.total, 28);
assert.equal(degraded.partial, false);
assert.equal(degraded.updatedAt, new Date(currentTime - 15 * 60_000).toISOString());
assert.equal((await together(1, false)).stale, false);
console.log("Guild armory ingestion, rank ordering, pagination, and cache checks passed.");
