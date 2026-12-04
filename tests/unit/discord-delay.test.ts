import assert from 'node:assert/strict';
import test from 'node:test';
import * as fc from 'fast-check';
import { discordQuotaPauseSeconds, discordRetryDelaySeconds } from '../../src/discord-delay.js';
import { checkProperty } from './fc-setup.js';

// README.md, Discord notifications. Attempts are numbered from one when claimed.
// Q2 bounds both upstream deferrals to one hour. Quota pacing can be fractional.
const retrySchedule = [15, 30, 60, 120, 240, 480, 960, 1920];
const belowCap = fc.integer({ min: 1, max: 14_399 }).map(quarters => quarters / 4);
const aboveCap = fc.integer({ min: 3601, max: 7 * 86400 });

test('Discord retries honor the attempt schedule, longer hints and the one-hour cap', () => {
  checkProperty(fc.property(belowCap, aboveCap, (hint, excessiveHint) => {
    for (const [index, backoff] of retrySchedule.entries()) {
      const attempt = index + 1;
      assert.equal(discordRetryDelaySeconds(attempt), backoff);
      assert.equal(discordRetryDelaySeconds(attempt, hint), hint > backoff ? hint : backoff);
      assert.equal(discordRetryDelaySeconds(attempt, 3600), 3600);
      assert.equal(discordRetryDelaySeconds(attempt, excessiveHint), 3600);
    }
  }), { examples: [[0.25, 86_400], [3599.75, 3601]] });
});

test('exhausted Discord quota preserves short pauses and caps long ones', () => {
  checkProperty(fc.property(belowCap, aboveCap, (hint, excessiveHint) => {
    assert.equal(discordQuotaPauseSeconds(hint), hint);
    assert.equal(discordQuotaPauseSeconds(3600), 3600);
    assert.equal(discordQuotaPauseSeconds(excessiveHint), 3600);
  }), { examples: [[0.25, 86_400], [3599.75, 3601]] });
});
