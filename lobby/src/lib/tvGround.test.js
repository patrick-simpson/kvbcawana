import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The color of the lobby TV before the page has drawn itself (KVBC Awana 13). KVBC Awana
// opens the window in the lobby's sky, then the stylesheet arrives, then the page draws: all
// three must be one color, or the TV flashes at opening time and at every new version.

const ROOT = resolve(__dirname, '../../..');
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');
const css = read('lobby/src/styles/app.css').replace(/\/\*[\s\S]*?\*\//g, '');
const sky = read('shared/brand/tokens.css').match(/--brand-sky:\s*(#[0-9A-Fa-f]{6})/)[1];

describe('the lobby TV before the page has drawn', () => {
  it('is the lobby\'s sky while #root is still empty', () => {
    const rule = css.match(/#root:empty\s*\{([^}]*)\}/);
    expect(rule, 'app.css has no rule for the empty page').not.toBeNull();
    expect(rule[1]).toMatch(/background:\s*var\(--brand-sky\)/);
  });

  it('both pages that wear this stylesheet start with an empty #root, spaces included', () => {
    for (const page of ['index.html', 'settings.html']) expect(read(`lobby/${page}`)).toContain('<div id="root"></div>');
  });

  it('is the color KVBC Awana gives the window', () => {
    const lobby = read('printer/electron-app/src/display/screens.js').match(/lobby: \{ id: 'lobby'[^}]*background: '(#[0-9A-Fa-f]{6})'/);
    expect(lobby?.[1].toUpperCase()).toBe(sky.toUpperCase());
  });
});
