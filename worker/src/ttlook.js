// The one-time look (owner 2026-12-17: "Yes, read them once Tuesday").
//
// Before the Worker uploads Wednesday's check-in file at 6:15 or marks a child
// active or inactive, it must know exactly how TwoTimTwo's pages send those
// (Claude never opens TwoTimTwo). One Tuesday batch reads the check-in page,
// its CSV tab and one child's edit page, changes NOTHING, and this file turns
// each page into a description of its SHAPE only: every form's action, method
// and encoding; every field's name and type (never a value, never an option's
// words on a child's page); and every link, button or script line that says
// "activate". A child's names, the clubber id, email addresses and phone
// numbers are replaced by placeholders before anything is mailed, in any capital
// letters; a script piece that holds ANY child's name on the roster (a parent's or
// a sibling's shows up the same way) is left out. Pure.

import { parseHTML } from 'linkedom';

/** Longest attribute or script piece kept. */
const PIECE_MAX = 300;
/** Script pieces kept per page. */
const SCRIPT_PIECES_MAX = 8;

/** @param {string} s */
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * One test for "this text holds one of these names" (whole words, any capitals), or null with no names.
 * Each name counts whole, and so does each word of it of three letters or more ("Smith-Jones").
 * @param {string[]|undefined} names @returns {RegExp|null}
 */
export function namesIn(names) {
  const words = new Set();
  for (const raw of names || []) {
    const name = String(raw ?? '').trim().toLowerCase();
    if (name.length >= 2) words.add(name);
    for (const w of name.split(/[\s,-]+/)) if (w.length >= 3) words.add(w);
  }
  if (!words.size) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...words].map(escapeRe).join('|')})(?![\\p{L}\\p{N}])`, 'iu');
}

/**
 * Hide what must never leave: the child's names (in any capitals), the clubber id, email
 * addresses and phone numbers.
 * @param {string} s @param {{ id?: string, first?: string, last?: string }} hide
 */
export function redact(s, hide = {}) {
  let out = String(s ?? '');
  const swap = (/** @type {string|undefined} */ word, /** @type {string} */ to) => {
    if (!word || word.length < 2) return;
    // As written anywhere in the text (as before), and in any capitals as a whole word ("SOPHIE", "sophie").
    out = out.split(word).join(to);
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(word)}(?![\\p{L}\\p{N}])`, 'giu'), to);
  };
  swap(hide.first, '{first}');
  swap(hide.last, '{last}');
  if (hide.id) out = out.replace(new RegExp(`(^|\\D)${hide.id}(?=\\D|$)`, 'g'), '$1{id}');
  out = out.replace(/[^\s@"'<>]+@[^\s@"'<>]+\.[a-z]{2,}/gi, '{email}');
  out = out.replace(/\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g, '{phone}');
  return out.length > PIECE_MAX ? `${out.slice(0, PIECE_MAX)}…` : out;
}

/**
 * A page's shape as plain lines.
 * @param {string} html
 * @param {{ hide?: { id?: string, first?: string, last?: string, names?: string[] }, optionWords?: boolean }} [opts]
 *   hide.names: every first and last name on the roster; a script piece holding one is left out
 *   optionWords: list a select's option values (the CSV tab only, never a child's page)
 * @returns {string[]}
 */
export function describePage(html, opts = {}) {
  const hide = opts.hide || {};
  const r = (/** @type {any} */ s) => redact(s, hide);
  const aName = namesIn(hide.names);
  const { document } = parseHTML(String(html || ''));
  /** @type {string[]} */
  const lines = [];
  const title = document.querySelector('title');
  if (title) lines.push(`Title: ${r(title.textContent.trim())}`);
  const forms = [...document.querySelectorAll('form')];
  lines.push(`Forms: ${forms.length}`);
  forms.forEach((f, n) => {
    lines.push(`Form ${n + 1}: method=${r(f.getAttribute('method') || 'get')} action=${r(f.getAttribute('action') || '(this page)')} enctype=${r(f.getAttribute('enctype') || '-')} id=${r(f.getAttribute('id') || '-')}`);
    for (const el of f.querySelectorAll('input, select, textarea, button')) lines.push(`  ${fieldLine(el, r, !!opts.optionWords)}`);
  });
  // Every link, button or menu entry that says activate (the Options menu).
  const seen = new Set();
  for (const el of document.querySelectorAll('a, button, input[type=submit], input[type=button], li')) {
    const words = (el.textContent || el.getAttribute('value') || '').replace(/\s+/g, ' ').trim();
    if (!/activ/i.test(words) || words.length > 60) continue;
    if (el.tagName === 'LI' && el.querySelector('a, button')) continue;
    const attrs = [...el.attributes].filter((a) => a.name !== 'style').map((a) => `${a.name}="${r(a.value)}"`).join(' ');
    const line = `Activate control: <${el.tagName.toLowerCase()}> "${r(words)}" ${attrs}`;
    if (!seen.has(line)) { seen.add(line); lines.push(line); }
  }
  // The script lines that say activate, import or csv (how a menu entry posts).
  let pieces = 0;
  let leftOut = 0;
  for (const s of document.querySelectorAll('script')) {
    const text = s.textContent || '';
    const re = /activ|import|csv/gi;
    let m;
    while ((m = re.exec(text)) && pieces < SCRIPT_PIECES_MAX) {
      const from = Math.max(0, m.index - 120);
      const piece = text.slice(from, m.index + 180).replace(/\s+/g, ' ');
      re.lastIndex = m.index + 180;
      if (aName && aName.test(piece)) { leftOut += 1; continue; }
      lines.push(`Script: ${r(piece)}`);
      pieces += 1;
    }
  }
  if (leftOut) lines.push(`Script pieces left out (a name in them): ${leftOut}`);
  return lines;
}

/** @param {any} el @param {(s: any) => string} r @param {boolean} optionWords */
function fieldLine(el, r, optionWords) {
  const tag = el.tagName.toLowerCase();
  const name = r(el.getAttribute('name') || '-');
  if (tag === 'select') {
    const opts = [...el.querySelectorAll('option')];
    const values = optionWords ? ` values=[${opts.slice(0, 20).map((o) => r(o.getAttribute('value') ?? o.textContent.trim())).join(', ')}]` : '';
    return `select name=${name} options=${opts.length}${values}`;
  }
  const type = r(el.getAttribute('type') || (tag === 'input' ? 'text' : tag));
  const value = el.getAttribute('value');
  // A button's own value (its label) is kept; any other value only by its length.
  const shown = tag === 'button' || type === 'submit' || type === 'button'
    ? ` value="${r(value ?? el.textContent.trim())}"`
    : value != null ? ` value-length=${value.length}` : '';
  const checked = el.hasAttribute('checked') ? ' checked' : '';
  const accept = el.getAttribute('accept') ? ` accept=${r(el.getAttribute('accept'))}` : '';
  return `${tag} type=${type} name=${name}${shown}${checked}${accept}`;
}

/**
 * The CSV tab's address from the check-in page: the link whose words are CSV.
 * Only this site's own paths. @param {string} html
 */
export function csvTabPath(html) {
  const { document } = parseHTML(String(html || ''));
  for (const a of document.querySelectorAll('a')) {
    if (!/^\s*csv\s*$/i.test(a.textContent || '')) continue;
    const href = a.getAttribute('href') || '';
    if (/^\/[^/]/.test(href)) return href;
    const m = /^https:\/\/kvbchurch\.twotimtwo\.com(\/[^\s]*)$/i.exec(href);
    if (m) return m[1];
  }
  return null;
}
