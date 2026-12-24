// The check-in page's one big inline script, checked without a browser, a server or any printer
// module (checkin-code-4): it must parse, and no function may be declared twice at the top.
// Past cost: two functions both called `paint` once existed and the later one silently won, so
// the family page's tiles stayed on "Checking in..." (phone.html, near "The family page's tiles").
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import vm from 'node:vm';
import { PHONE_PAGE } from '../checkin/checkin-page.mjs';

const page = readFileSync(PHONE_PAGE, 'utf8');

/** The page's one inline script (the one that starts at the Search heading). */
export function inlineScript(html) {
  const from = html.indexOf('<script>\n// ── Search, households, families and tile fit');
  assert.ok(from > 0, 'the page\'s main script is not where the build expects it');
  const to = html.indexOf('</script>', from);
  assert.ok(to > from);
  return html.slice(from + '<script>'.length, to);
}

/**
 * Top-level function names declared more than once. The page keeps its top-level functions at
 * column 0, and the touch-core block (indented two spaces) is the one other top-level run;
 * a function inside another function is indented deeper, so a repeated `tick` there is fine.
 * @returns {string[]}
 */
export function repeatedTopLevelFunctions(script) {
  const seen = new Map();
  const core = script.slice(script.indexOf('// touch-core:begin'), script.indexOf('// touch-core:end'));
  for (const text of [script, core]) {
    for (const line of text.split('\n')) {
      const m = (text === script ? /^function\s+([\w$]+)\s*\(/ : /^ {2}function\s+([\w$]+)\s*\(/).exec(line);
      if (m) seen.set(m[1], (seen.get(m[1]) || 0) + 1);
    }
  }
  return [...seen].filter(([, n]) => n > 1).map(([name]) => name);
}

describe('the check-in page\'s script', () => {
  const script = inlineScript(page);

  it('parses (a typo cannot ship a blank page)', () => {
    assert.ok(script.length > 100000, 'the script is whole');
    assert.doesNotThrow(() => new vm.Script(script, { filename: 'phone.html (inline script)' }));
  });

  it('has no top-level function declared twice (the later one would silently win)', () => {
    assert.deepEqual(repeatedTopLevelFunctions(script), []);
  });

  it('the check catches a repeat, and lets a nested function reuse a name', () => {
    assert.deepEqual(repeatedTopLevelFunctions(`${script}\nfunction paint() {}\nfunction paint() {}\n`).includes('paint'), true);
    assert.deepEqual(repeatedTopLevelFunctions('// touch-core:begin\n// touch-core:end\nfunction a() {\n  function tick() {}\n}\nfunction b() {\n  function tick() {}\n}\n'), []);
    assert.throws(() => new vm.Script(script.replace('function paint(', 'function paint(((')), SyntaxError);
  });
});
