#!/usr/bin/env node
// The operator surfaces in the brand kit: the phone page (the source of
// awana.kvbchurch.org/checkin), and the Windows app's one window as far as it
// loads the kit. (The print dashboard these checks were written for is retired,
// Online only, 2026-10-12: its tools are the settings page's, tested in the
// lobby. Since 13.0.0 the Windows status window and the setup wizard's window
// are gone too: their checks are in electron-app/test, see the end of this
// header. The file keeps its old name because phone.html points at it.)
//
// Source-level, like the club-list checks in test-leaders.cjs: these pages are
// plain DOM with no headless browser here, so the claims that quietly stop
// being true are pinned against the shipped files instead. Where a claim is
// about the DOM, the page's markup is parsed with jsdom (its own scripts NOT
// run) and the page's shipped functions are run against it.
//
// WHAT THIS GUARDS
//
// * Every colour fallback is the kit's own value. Each surface reads the
//   --brand-* tokens from the mirror (print-server/public/brand/tokens.css)
//   and writes the kit's hex after each var() so a missing mirror still
//   leaves a legible page. A fallback that drifts from the kit is exactly the
//   "retyped old value" the kit exists to prevent, so every one is compared.
// * The rebrand was chrome only. Every element the scripts look up still
//   exists, the warnings still render `w.message` (a bare string painted an
//   empty box once), and the section tabs are real buttons.
// * One hot button per surface. The kit's hot red-orange marks the one thing
//   that is special on a screen; two of them and neither is. Counted by the
//   selector that paints it, in any class spelling, markup or script.
// * The phone page's sheets: after every switch exactly one is up.
// * A focus ring you can see: 3:1 against every surface a control sits on.
// * The phone page loads only the kit under /brand/: site/build.mjs rewrites
//   exactly those paths to /checkin/brand/, so anything else would 404 there.
// * The stepped chip geometry (print-server/public/step-chip.js) keeps its
//   silhouette.
//
// WHERE THE STATUS WINDOW'S AND THE WIZARD'S CHECKS WENT (13.0.0). The window
// is src/answer.js (the words and the buttons), src/window-scene.js (what may
// be drawn) and static/window/, tested in electron-app/test:
// * "the chip says what /health says" (PROBLEM for printerNotFound,
//   spoolerBacklog and printerOffline, OFFLINE when the server does not
//   answer, SIGNED OUT, a failed start): answer.test.cjs ('one thing wrong',
//   'from the app's own facts to the sentence') and window-facts.test.cjs.
// * "the status window says how to sign back in" and "get-server-state hands
//   the station state": answer.test.cjs ('signed out ...') and
//   window-facts.test.cjs, with the tray's own item in station.test.cjs.
// * "one hot button per window": the answer gives ONE main button and the
//   other job a small one (answer.test.cjs, window-page.test.cjs 'every press').
// * "a focus ring you can see", "the kit's files exist", "electron-builder
//   ships the print server's public folder": window-chrome.test.cjs.
// * "every colour fallback is the kit's": the window has no kit fallbacks, it
//   keeps its own colors in window.css; the phone page's stay checked here.
//
// KEEP print-server/public/step-chip.js while site/updates/printer/last-good.txt
// names a 12.x release: the way back (docs/rules/printer.md, Going back) keeps
// today's public folder and the 12.11.1 renderer imports that file.
//
// Run: npm run test:dashboard

'use strict';

require('./print-safety.cjs');   // FIRST: no test ever prints on a real printer (owner 2026-12-11)
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

let passed = 0;
let failed = 0;
function check(name, cond, detail) {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error(`  ✗ ${name}${detail ? ' — ' + detail : ''}`);
  }
}

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');

const tokensCss = read('print-server', 'public', 'brand', 'tokens.css');
const TOKENS = {};
for (const m of tokensCss.matchAll(/(--brand-[a-z0-9-]+):\s*([^;]+);/g)) TOKENS[m[1]] = m[2].trim();

// Every URL a page loads by itself: markup src/href, CSS url() (single- or
// double-quoted, or bare), and a script's `x.src = '…'` / `x.href = '…'` /
// setAttribute('src' | 'href', '…'). `script` marks the ones a script sets.
const ASSET_REF = new RegExp([
  /(?:src|href)="(?<attr>[^"#][^"]*)"/.source,
  /url\('(?<q1>[^']+)'\)/.source,
  /url\("(?<q2>[^"]+)"\)/.source,
  /url\((?<bare>[^'")\s]+)\)/.source,
  /\.(?:src|href)\s*=\s*(?<sq>['"])(?<prop>[^'"]+)\k<sq>/.source,
  /setAttribute\(\s*['"](?:src|href)['"]\s*,\s*(?<aq>['"])(?<set>[^'"]+)\k<aq>/.source,
].join('|'), 'g');
function pageAssetRefs(src) {
  return [...src.matchAll(ASSET_REF)].map(({ groups: g }) => ({
    url: g.attr || g.q1 || g.q2 || g.bare || g.prop || g.set,
    script: !!(g.prop || g.set),
  }));
}

// The page's markup as a DOM with none of its own scripts run; `win.eval`
// runs code the test hands it (the page's shipped functions, below).
function domOf(html) {
  return new JSDOM(html, { runScripts: 'outside-only' }).window;
}

// The source of one `function name(...) { ... }` in a page, found by matching
// braces while skipping strings and comments, so a test runs the function the
// page actually ships against the page's own markup.
function functionSource(src, name) {
  const start = src.indexOf(`function ${name}(`);
  if (start < 0) return null;
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); continue; }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i) + 1; continue; }
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++;
      continue;
    }
    if (c === '{') depth++;
    if (c === '}' && --depth === 0) return src.slice(start, i + 1);
  }
  return null;
}

// The text of a page's inline <script>s, and the string literals in it that
// read as a class list (lower-case tokens only), the way a script names a class.
const inlineScripts = (html) => [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
const classLiterals = (js) => [...js.matchAll(/'([^'\\\n]*)'|"([^"\\\n]*)"/g)]
  .map((m) => m[1] ?? m[2]).filter((t) => /^\s*[a-z][a-z0-9-]*(\s+[a-z][a-z0-9-]*)*\s*$/.test(t));

// One CSS rule's body by its exact selector, and every block of one @media.
function cssRule(css, selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = css.match(new RegExp(`(?:^|[\\s};])${esc}\\s*\\{([^}]*)\\}`));
  return m ? m[1] : null;
}
function mediaBlocks(css, query) {
  const out = [];
  let at = 0;
  for (;;) {
    const i = css.indexOf(`@media (${query})`, at);
    if (i < 0) return out;
    let depth = 0;
    let j = css.indexOf('{', i);
    const from = j + 1;
    for (; j < css.length; j++) {
      if (css[j] === '{') depth++;
      if (css[j] === '}' && --depth === 0) break;
    }
    out.push(css.slice(from, j));
    at = j;
  }
}

// WCAG relative luminance and contrast ratio, and a page colour resolved the
// way the page writes it: a hex, or var(--x[, fallback]) through the page's
// own custom properties and then the kit's tokens.
function luminance(hex) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((k) => parseInt(full.slice(k, k + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
function cssVars(css) {
  const vars = {};
  const root = css.match(/:root\s*\{([^}]*)\}/);
  for (const m of (root ? root[1] : '').matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)) vars[m[1]] = m[2].trim();
  return vars;
}
function resolveColour(value, vars, depth = 0) {
  const v = String(value || '').trim();
  if (/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(v)) return v;
  if (v === 'white') return '#ffffff';
  const m = v.match(/^var\((--[a-z0-9-]+)\s*(?:,\s*(.+))?\)$/i);
  if (!m || depth > 8) return null;
  if (vars[m[1]]) return resolveColour(vars[m[1]], vars, depth + 1);
  if (TOKENS[m[1]]) return resolveColour(TOKENS[m[1]], vars, depth + 1);
  return m[2] ? resolveColour(m[2], vars, depth + 1) : null;
}

const SURFACES = {
  phone: read('print-server', 'public', 'phone.html'),
};

console.log('surfaces chrome: every colour fallback is the kit’s own value');
{
  check('the mirror’s tokens.css parses', Object.keys(TOKENS).length > 30, `${Object.keys(TOKENS).length} tokens`);
  for (const [name, src] of Object.entries(SURFACES)) {
    const fallbacks = [...src.matchAll(/var\((--brand-[a-z0-9-]+),\s*(#[0-9A-Fa-f]{3,8})\)/g)];
    check(`the ${name} reads the kit through fallbacks`, fallbacks.length >= 10, `${fallbacks.length} found`);
    const wrong = fallbacks.filter(([, token, hex]) => !TOKENS[token] || TOKENS[token].toLowerCase() !== hex.toLowerCase())
      .map(([, token, hex]) => `${token} ${hex} (kit: ${TOKENS[token] || 'no such token'})`);
    check(`every ${name} fallback matches tokens.css`, wrong.length === 0, wrong.join('; '));
    check(`the ${name} loads the kit’s fonts`, /brand\/fonts\.css/.test(src));
    check(`the ${name} loads the kit’s tokens`, /brand\/tokens\.css/.test(src));
  }
  // The font fallbacks are the kit's too, and they are what a page draws in
  // when the kit's stylesheet has not arrived (or the WOFF2 is refused): each
  // surface's shout stack must start with the family tokens.css names, and no
  // surface (nor the chip script) may still name the face
  // the kit dropped.
  const kitShout = (TOKENS['--brand-font-display'] || '').match(/^'([^']+)'/);
  check('the kit’s shout family is readable from tokens.css', !!kitShout && kitShout[1] === 'Paytone One',
    TOKENS['--brand-font-display']);
  const chipScript = read('print-server', 'public', 'step-chip.js');
  for (const [name, src] of Object.entries(SURFACES)) {
    const shout = src.match(/--f-shout:\s*var\(--brand-font-display,\s*'([^']+)'/);
    check(`the ${name}’s shout fallback is the kit’s (${kitShout && kitShout[1]})`,
      !!shout && !!kitShout && shout[1] === kitShout[1], shout && shout[1]);
    check(`the ${name} does not name the shout the kit dropped`, !/galindo/i.test(src));
  }
  check('the chip script measures and falls back in the kit’s shout, not the one it dropped',
    chipScript.includes(`(family || '${kitShout && kitShout[1]}')`) && !/galindo/i.test(chipScript));
}

console.log('\nsurfaces chrome: nothing the scripts use went missing');
for (const name of ['phone']) {
  const src = SURFACES[name];
  const ids = new Set([...src.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  // getElementById('x'), or the phone page's $('x') shorthand for it.
  const used = [...new Set([...src.matchAll(/(?:getElementById|[^\w.]\$)\('([^']+)'\)/g)].map((m) => m[1]))];
  const missing = used.filter((id) => !ids.has(id));
  check(`every element the ${name} looks up exists (${used.length} ids)`, used.length > 0 && missing.length === 0,
    `missing: ${missing.join(', ')}`);
}
console.log('\nsurfaces chrome: one hot button per surface');
{
  // Counted as the stylesheet sees them: every element the hot selector
  // matches, whatever else its class list says and in whatever order
  // (`btn btn-hot btn-sm` is the page's own house spelling for a small
  // button), plus any class list a script could hand out at run time.
  const phone = domOf(SURFACES.phone).document;
  const phoneHot = [...phone.querySelectorAll('.btn.hot')];
  check('the phone page has exactly one hot button (Print leader tag)',
    phoneHot.length === 1 && phoneHot[0].id === 'leader-print', phoneHot.map((b) => b.outerHTML.slice(0, 80)).join(' | '));
  const phoneScripted = classLiterals(inlineScripts(SURFACES.phone)).filter((t) => t.split(/\s+/).includes('hot'));
  check('no phone-page script builds a second hot button', phoneScripted.length === 0, JSON.stringify(phoneScripted));
}

console.log('\nsurfaces chrome: the phone page keeps exactly one sheet up');
{
  {
    // 7.7.0: the phone page has no tabs; Tonight, the + menu, the child's card
    // and the Remove confirmation are bottom sheets, and exactly one is ever
    // up, over the scrim. The shipped showSheet() / hideSheet(), run against
    // the page's own markup.
    const win = domOf(SURFACES.phone);
    const doc = win.document;
    const show = functionSource(SURFACES.phone, 'showSheet');
    const hide = functionSource(SURFACES.phone, 'hideSheet');
    check('the phone page ships showSheet() and hideSheet()', !!show && !!hide);
    win.eval('var openSheet = null; function $(id) { return document.getElementById(id); }');
    win.eval((show || '') + (hide || ''));
    const sheets = [...doc.querySelectorAll('.sheet')].map((x) => x.id);
    check('every sheet is a labelled-up dialog', sheets.length >= 4
      && sheets.every((id) => doc.getElementById(id).getAttribute('role') === 'dialog'), sheets.join(', '));
    for (const id of [...sheets, ...sheets.slice().reverse()]) {
      if (typeof win.showSheet === 'function') win.showSheet(id);
      const on = [...doc.querySelectorAll('.sheet.on')].map((x) => x.id);
      check(`phone showSheet('${id}') leaves exactly that sheet up, over the scrim`,
        on.length === 1 && on[0] === id && doc.getElementById('scrim').classList.contains('on'), on.join(', ') || 'none');
    }
    if (typeof win.hideSheet === 'function') win.hideSheet();
    check('hideSheet() leaves no sheet and no scrim', !doc.querySelector('.sheet.on') && !doc.getElementById('scrim').classList.contains('on'));
  }
}

console.log('\nsurfaces chrome: a focus ring you can see (3:1 against what it sits on)');
{
  // Every surface a keyboard control sits on, found by tabbing through each
  // page in Chromium: the ring is drawn 2px OUTSIDE the control, so what it
  // is read against is the field behind it, not the control's own fill.
  const ON = {
    phone: { card: '#ffffff', page: 'var(--page)', header: 'var(--c-blue)', 'leader chip': 'var(--c-cream)' },
  };
  for (const [name, css] of Object.entries(SURFACES)) {
    const vars = cssVars(css);
    const rule = cssRule(css, ':focus-visible');
    const m = rule && rule.match(/outline:\s*(\d+)px\s+solid\s+([^;]+);/);
    const ring = m && resolveColour(m[2], vars);
    check(`the ${name} draws its own focus ring (a solid outline of 2px or more)`, !!ring && Number(m[1]) >= 2, rule);
    if (!ring) continue;
    for (const [where, value] of Object.entries(ON[name])) {
      const bg = resolveColour(value, vars);
      const r = bg ? contrast(ring, bg) : 0;
      check(`the ${name} focus ring is 3:1 or better on the ${where}`, r >= 3, `${ring} on ${bg}: ${r.toFixed(2)}:1`);
    }
  }
  // The phone's toast is the one dark field with a control on it (Undo).
  const vars = cssVars(SURFACES.phone);
  const toastBg = resolveColour((cssRule(SURFACES.phone, '.toast') || '').match(/background:\s*([^;]+);/)?.[1], vars);
  const toastRing = resolveColour((cssRule(SURFACES.phone, '.toast :focus-visible') || '').match(/outline-color:\s*([^;]+);/)?.[1], vars)
    || resolveColour((cssRule(SURFACES.phone, ':focus-visible') || '').match(/outline:\s*\d+px\s+solid\s+([^;]+);/)?.[1], vars);
  check('the phone toast’s Undo ring is 3:1 or better on the ink toast', !!toastBg && !!toastRing && contrast(toastRing, toastBg) >= 3,
    `${toastRing} on ${toastBg}`);
}

console.log('\nsurfaces chrome: the phone page loads only the kit under /brand/');
{
  // Markup attributes, CSS url()s, and every URL a script assigns to .src /
  // .href or through setAttribute: the tab-shape probe is one of those, and a
  // script-set path outside /brand/ would 404 on /checkin exactly like a tag's
  // (site/checkin/checkin-page.mjs rewrites only "/brand/ to "/checkin/brand/).
  const refs = pageAssetRefs(SURFACES.phone).filter((r) => !/^(https?:|data:|javascript:)/.test(r.url));
  const local = refs.map((r) => r.url);
  check('the phone page draws the church\'s logo (two-line, white) from the kit', local.includes('/brand/logos/kvbc-awana-two-line-white.svg') && !local.some((r) => r.includes('awana-clubs')), JSON.stringify(local));
  check('the phone page loads the kit', local.length >= 3, JSON.stringify(local));
  check('every same-origin asset the phone page loads is under /brand/', local.every((r) => r.startsWith('/brand/')),
    JSON.stringify(local.filter((r) => !r.startsWith('/brand/'))));
  const exists = local.map((r) => r.split('#')[0]).filter((r) => !fs.existsSync(path.join(root, 'print-server', 'public', r)));
  check('every one of them is in the mirror', exists.length === 0, exists.join(', '));
  const server = require('./server-source.cjs')();
  check('the print server still mounts the kit, to loopback only, after the loopback gate',
    server.indexOf("app.use('/brand'") > server.indexOf('security.isLoopbackRequest(req)') && server.indexOf('security.isLoopbackRequest(req)') > 0);
  check('the brand mount serves only css, fonts and svg with plain paths',
    /BRAND_PUBLIC_PATH = \/\^\\\/\[A-Za-z0-9_\\-\/\]\+\\\.\(css\|woff2\|ttf\|svg\)\$\//.test(server));
  const checkinPage = read('..', 'site', 'checkin', 'checkin-page.mjs');
  check('site/checkin/checkin-page.mjs still makes /checkin from phone.html and its kit', /replaceAll\('"\/brand\/', '"\/checkin\/brand\/'\)/.test(checkinPage));
}

console.log('\nsurfaces chrome: the app ships what the print server\'s own mirror holds');
{
  const pkg = JSON.parse(read('electron-app', 'package.json'));
  const res = (pkg.build.extraResources || []).find((r) => r.to === 'print-server');
  check('electron-builder ships the print server\'s public folder (the mirror, which the window loads its kit from)',
    !!res && (res.filter || []).includes('public/**'));
}

console.log('\nsurfaces chrome: the stepped chip');
{
  const { StepChip } = require(path.join(root, 'print-server', 'public', 'step-chip.js'));
  check('step-chip.js exposes geometry, measureEm and svg', !!StepChip && typeof StepChip.geometry === 'function'
    && typeof StepChip.measureEm === 'function' && typeof StepChip.svg === 'function');
  const short = StepChip.geometry(1, 1);
  const long = StepChip.geometry(1, 6);
  check('the value block always steps out past the label pill', short.width > 2.2 + 0.5 - 0.001, String(short.width));
  check('a longer value widens the chip instead of spilling', long.width > short.width + 4.9, `${short.width} -> ${long.width}`);
  check('the path is one closed outline', /^M[\d.]+,0 /.test(long.d) && /Z$/.test(long.d) && !/NaN/.test(long.d));
  const svg = StepChip.svg('PRINTER', 'ONLINE', { plate: 'var(--c-plate)' });
  check('the chip pins both texts with textLength', (svg.match(/textLength="/g) || []).length === 2);
  check('a custom plate is a style, so a CSS var() works', /style="fill:var\(--c-plate\)"/.test(svg));
  check('the default plate is the kit’s chip charcoal at 50%', /fill="#030404" fill-opacity="0.5"/.test(StepChip.svg('A', 'B')));
  check('chip text is escaped', !/<b>/.test(StepChip.svg('<b>', '"x"')) && /&lt;b&gt;/.test(StepChip.svg('<b>', 'x')));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
