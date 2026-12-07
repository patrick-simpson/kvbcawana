// ci.yml's "Did the Worker change?" step decides whether the Worker redeploys by diffing a list of
// paths. Every file outside worker/ that worker/src imports must be on that list, or a change to it
// would ship without the Worker that uses it. This walks worker/src's imports and fails on a gap.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
const ci = readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
const line = ci.split('\n').find((l) => l.includes('git diff --quiet "$BASE" HEAD -- worker'));

describe('the Worker deploy check', () => {
  it('lists every file outside worker/ that worker/src imports', () => {
    expect(line).toBeTruthy();
    const listed = line.split(' -- ')[1].split(';')[0].trim().split(/\s+/);
    const src = path.join(root, 'worker/src');
    const missing = new Set();
    for (const f of readdirSync(src).filter((n) => n.endsWith('.js'))) {
      const text = readFileSync(path.join(src, f), 'utf8');
      for (const m of text.matchAll(/from\s+'(\.\.\/[^']+)'/g)) {
        const rel = path.relative(root, path.resolve(src, m[1])).split(path.sep).join('/');
        if (rel.startsWith('worker/')) continue;
        if (!listed.some((p) => rel === p || rel.startsWith(`${p}/`))) missing.add(rel);
      }
    }
    expect([...missing]).toEqual([]);
  });
});
