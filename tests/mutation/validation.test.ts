import assert from "node:assert/strict";
import test from "node:test";
import { applicationInput, email, HttpError, password, uuid } from "../../src/validation.js";

// README "Applicant and staff workflow", account signup maxlength and the frontend
// motivation counter. API refusals must carry a useful message for the applicant.
function badInput(call: () => unknown) {
  assert.throws(call, error => error instanceof HttpError && error.status === 400 && error.message.trim().length > 0);
}

test("signup accepts the form limits and refuses malformed whole fields", () => {
  const maxEmail = "a".repeat(64) + "@" + ("b".repeat(60) + ".").repeat(3) + "cc.net";
  assert.equal(maxEmail.length, 254);
  assert.equal(email(maxEmail), maxEmail);
  for (const invalid of ["x" + maxEmail, "also a@example.test", "a@example.test and"]) badInput(() => email(invalid));
  for (const length of [12, 128]) assert.equal(password("x".repeat(length)), "x".repeat(length));
  for (const length of [11, 129]) badInput(() => password("x".repeat(length)));
  const body = { characterName: "Hill Rider", motivation: "🗻", rulesId: 1, acceptRules: true };
  for (const length of [1, 300]) {
    const motivation = "🗻".repeat(length);
    assert.equal(applicationInput({ ...body, motivation }).motivation, motivation);
  }
  for (const change of [{ motivation: 23 }, { motivation: "🗻".repeat(301) },
    { characterName: null }, { acceptRules: false }]) badInput(() => applicationInput({ ...body, ...change }));
});

test("application references match an entire UUID", () => {
  // PostgreSQL applications.id is a UUID; tests/landing.mjs checks this same reference in staff links.
  const ref = "12345678-1234-1234-1234-123456789abc";
  assert.equal(uuid(ref), ref);
  for (const invalid of ["prefix" + ref, ref + "suffix"]) badInput(() => uuid(invalid));
});
