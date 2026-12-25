// The few vitest matchers the display tests use, on node:assert, so the tests
// moved from lobby/desktop/src read as they did there while running on
// `node --test` (the printer's checks need no vitest).
'use strict';
const assert = require('node:assert/strict');

function matches(actual, expected) {
  if (expected && typeof expected === 'object') {
    if (!actual || typeof actual !== 'object') return false;
    return Object.keys(expected).every((k) => matches(actual[k], expected[k]));
  }
  return Object.is(actual, expected);
}

function expect(actual) {
  const api = {
    toBe: (v) => assert.ok(Object.is(actual, v), `expected ${JSON.stringify(actual)} to be ${JSON.stringify(v)}`),
    toEqual: (v) => assert.deepStrictEqual(JSON.parse(JSON.stringify(actual ?? null)), JSON.parse(JSON.stringify(v ?? null))),
    toMatchObject: (v) => assert.ok(matches(actual, v), `expected ${JSON.stringify(actual)} to match ${JSON.stringify(v)}`),
    toBeNull: () => assert.equal(actual, null),
    toBeLessThanOrEqual: (v) => assert.ok(actual <= v, `expected ${actual} <= ${v}`),
    toBeGreaterThan: (v) => assert.ok(actual > v, `expected ${actual} > ${v}`),
    not: {
      toBe: (v) => assert.ok(!Object.is(actual, v), `expected ${JSON.stringify(actual)} not to be ${JSON.stringify(v)}`),
      toBeNull: () => assert.notEqual(actual, null),
    },
  };
  return api;
}

// Wait for the thing itself, not for a guessed number of milliseconds: a fixed pause that is long enough on
// a quiet laptop fails on a busy one (a release's own test job must not fail by chance). The limit is only
// there so a real failure ends with a message instead of hanging.
async function waitFor(check, what = 'the thing the test waits for', limitMs = 10000) {
  const t0 = Date.now();
  while (!check()) {
    if (Date.now() - t0 > limitMs) assert.fail(`gave up after ${limitMs} ms waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 2));
  }
}

module.exports = { expect, waitFor };
