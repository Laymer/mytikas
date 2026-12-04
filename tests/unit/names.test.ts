import assert from 'node:assert/strict';
import test from 'node:test';
import * as fc from 'fast-check';
import { applicationInput, HttpError } from '../../src/validation.js';
import { checkProperty } from './fc-setup.js';

// README.md, Applicant and staff workflow. Expected display and key are supplied
// independently of the normalization and validation code under test.
const letters = [
  { input: 'Ａ', display: 'A', key: 'a' },
  { input: 'E\u0301', display: 'É', key: 'é' },
  { input: '江', display: '江', key: '江' },
  { input: '𐐀', display: '𐐀', key: '𐐨' },
  { input: 'b', display: 'b', key: 'b' },
];
const part = fc.array(fc.constantFrom(...letters), { minLength: 2, maxLength: 24 });
const validName = fc.tuple(part, part, fc.constantFrom(' ', '\t', '\u00a0', ' \t\n '));

function input(characterName: string) {
  return applicationInput({ characterName, motivation: 'Join raids', rulesId: 1, acceptRules: true });
}

function expectNameRefusal(name: string) {
  assert.throws(() => input(name), (error: unknown) =>
    error instanceof HttpError && error.status === 400 &&
    error.message === 'Enter your first name and surname, separated by a space (2–24 letters each).',
  );
}

test('valid Unicode parts preserve display case and produce the documented identity key', () => {
  checkProperty(fc.property(validName, ([first, last, separator]) => {
    const join = (field: 'input' | 'display' | 'key', space: string) =>
      [first, last].map(word => word.map(letter => letter[field]).join('')).join(space);
    const result = input(' ' + join('input', separator) + '\t');
    assert.equal(result.name, join('display', ' '));
    assert.equal(result.key, join('key', ' '));
  }), {
    examples: [[[letters.slice(0, 2), Array.from({ length: 24 }, (_, i) => letters[i % letters.length]!), '\u00a0']]],
  });
});

const plainPart = fc.string({ unit: fc.constantFrom('A', 'b', '江', '𐐀'), minLength: 2, maxLength: 24 });

for (const side of ['prefix', 'suffix'] as const) {
  test(`an invalid ${side} rejects the whole character name`, () => {
    checkProperty(fc.property(plainPart, plainPart, fc.constantFrom('!', '7', '🛶'), (first, last, extra) => {
      const valid = first + ' ' + last;
      expectNameRefusal(side === 'prefix' ? extra + valid : valid + extra);
    }));
  });
}

test('either name part outside the documented letter count is refused', () => {
  checkProperty(fc.property(plainPart, fc.constantFrom('b', '江', '𐐀'), (valid, letter) => {
    for (const invalid of [letter, letter.repeat(25)]) {
      expectNameRefusal(valid + ' ' + invalid);
      expectNameRefusal(invalid + ' ' + valid);
    }
  }));
});
