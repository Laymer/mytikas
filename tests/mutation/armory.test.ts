import assert from "node:assert/strict";
import test from "node:test";
import { membershipResult, parseProfile, verifyMembership } from "../../src/armory.js";

const character = { name: "Hill", surname: "Rider", region: "us", ruleset: { slug: "pvp" }, guild: { name: "Olympus Mytikas" } };

// README "Armory verification": the known script contains a structured JSON object.
test("profile extraction accepts valid script whitespace and JSON string escapes", () => {
  const value = { ...character, description: 'quote " followed by } and a backslash \\' };
  const page = '<script id="character-profile-mount-initial-state" type="text/javascript">\n' +
    'const  characterProfileInitialState  =' + JSON.stringify({ "": "}", character: value }) + ';\n</script  >';
  assert.deepEqual(parseProfile(page), value);
});

test("incomplete profile data yields the malformed-profile result", async () => {
  // tests/run.ts "armory structured data rejects wrong identity..." establishes
  // MALFORMED_PROFILE for missing required data and GUILD_MISMATCH for an absent guild (null).
  for (const value of [null, { ...character, name: null }, { ...character, region: null },
    { ...character, ruleset: undefined }, { ...character, ruleset: { slug: null } },
    { ...character, guild: undefined }, { ...character, guild: { name: "  " } }]) {
    assert.equal(membershipResult(value, "Hill Rider"), "MALFORMED_PROFILE");
  }
  for (const payload of ["[{}]", '{"character":']) {
    const page = `<script id="character-profile-mount-initial-state">const characterProfileInitialState = ${payload};</script>`;
    assert.equal(await verifyMembership("Hill Rider", async () => new Response(page)), "MALFORMED_PROFILE");
  }
});
