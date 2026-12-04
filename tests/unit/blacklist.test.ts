import assert from 'node:assert/strict';
import test from 'node:test';
import * as fc from 'fast-check';
import { parseReport } from '../../src/blacklist.js';
import { checkProperty } from './fc-setup.js';

// Parser contract exercised by tests/moderation-recovery.ts (stored name, key
// and verbatim reason) and tests/member-home.ts (ignored message families).
const first = fc.constantFrom(
  { display: 'Silver', key: 'silver' }, { display: 'Éva', key: 'éva' }, { display: 'Ｍoon', key: 'moon' },
);
const last = fc.constantFrom(
  { display: 'Ｒidge', key: 'ridge' }, { display: 'Vale', key: 'vale' }, { display: '芽衣', key: '芽衣' },
);
const report = fc.record({
  first, last,
  number: fc.nat(100_000),
  lineEnd: fc.constantFrom('\n', '\r\n'),
}).map(({ first, last, number, lineEnd }) => {
  const reason = `Officer's record: item ${number}.`;
  const content = [`Name: ${first.display}`, `Surname: ${last.display}`, `Reason: ${reason}`].join(lineEnd);
  return {
    message: { author: { id: '100001' }, content },
    expected: { name: `${first.display} ${last.display}`, key: `${first.key} ${last.key}`, reason },
  };
});

test('three labelled report fields preserve attribution text and normalize the identity key', () => {
  checkProperty(fc.property(report, ({ message, expected }) => {
    assert.deepEqual(parseReport(message), expected);
  }));
});

test('bot, webhook, prefixed and empty-reason messages produce no report', () => {
  checkProperty(fc.property(report, ({ message }) => {
    for (const [family, invalid] of [
      ['bot', { ...message, author: { ...message.author, bot: true } }],
      ['webhook', { ...message, webhook_id: '200002' }],
      ['extra line', { ...message, content: 'extra\n' + message.content }],
      ['quoted', { ...message, content: '> ' + message.content }],
      ['empty reason', { ...message, content: message.content.replace(/Reason: [^\r\n]+$/, 'Reason: ') }],
    ] as const) {
      assert.equal(parseReport(invalid), undefined, family);
    }
  }));
});
