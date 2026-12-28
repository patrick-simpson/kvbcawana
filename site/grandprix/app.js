// The Grand Prix sign-up page (awana.kvbchurch.org/grandprix/; docs/GRAND-PRIX-SIGNUP.md).
// Every name, age and contact is sealed HERE, in the parent's browser, before anything is
// sent: the leaders' copy to the Grand Prix public key, the parent's copy to a fresh key that
// lives only in the private link's #fragment. The Worker gets the sealed copies, the leagues,
// the build-day tick, which racers pay the adult fee, and (for the confirmation email only) the address and
// the link. Nothing is stored on the device except, if the parent ticks it, their own link.

import * as gp from './shared/grandPrix.js';
import { editLink, newSignupSecrets, openAsParent, parseEditHash, sealForLeaders, sealForParent } from './shared/grandPrixCrypto.js';
import { lookupReady, nameLooksComplete, normalizeName } from './shared/gpHousehold.js';
import { raceSheetsPdf, sheetFileName } from './shared/raceSheet.js';
import { gpCall, gpPrintJob, gpUpdateJob } from './shared/gpPrintJob.js';
import {
  LINK_STORE, andWords, carsWords, changeRacers, checkWords, closedWords, fieldId, keepTimes, mailWords, problemWords, seasonTokens,
  siblingLast, siblingMailWords, siblingQuestion, siblingWords, siblingsToOffer, emailNeeded, feeTotalWords, notMineQuestion, SIGNED_UP_WORDS,
} from './logic.js';

const API = typeof window.gpApiBase === 'string' ? window.gpApiBase : '/api';
const $ = (id) => /** @type {any} */ (document.getElementById(id));
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let season = gp.GP_SEASON_DEFAULT;
/** @type {any} */ let info = null;
/** The link's secrets while changing a sign-up. @type {{ id: string, token: string, key: string } | null} */ let edit = null;
/**
 * The racers, in order: typed ones, and brothers or sisters picked from the family on file
 * (`sib`: the mask, the league, the pick and the sealed full name for the leaders).
 * @type {{ el: HTMLLIElement, car: number | null, adult?: boolean, sib?: { mask: string, league: string, pick?: string, sealed: any, parent?: boolean, email?: string } }[]}
 */
let rows = [];
/**
 * The family on file for a typed name (docs/GRAND-PRIX-HOUSEHOLD-LOOKUP.md section 7): masks,
 * leagues, sealed names and a household token. Memory only, never stored.
 * @type {{ first: string, last: string, league: string | null, siblings: any[], parents: any[], emails: string[], household: string, row: any } | null}
 */
let match = null;
/**
 * The parent or guardian picked from the family on file in the parent section (owner 2026-12-11:
 * "If a parent name is known it should also be selectable"): its mask, sealed name, pick and
 * masked email. Memory only.
 * @type {{ name: string, pick: string, sealed: any, email: string } | null}
 */
let contact = null;
/** The questions already asked (normalized first|last), each asked once. */
const asked = new Set();
let lookupTimer = 0;
let lookupBusy = false;
/** When the last lookup went out: the Worker takes one every LOOKUP_GAP_MS from a network. */
let lookupSentAt = -Infinity;
/** The pause in typing before asking (owner 2026-12-11: "after I typed in Sophia sim it should have done that"). */
const LOOKUP_PAUSE_MS = 400;
const LOOKUP_GAP_MS = 2000;
/** How long the sign-up waits for the race sheet files before sending the email without them. */
const SHEETS_WAIT_MS = 15000;
/** How long a read may take, and the least time between two tries the page makes by itself. */
const READ_WAIT_MS = 15000;
const RETRY_GAP_MS = 3000;
/** A changed sign-up: the record and car numbers as they were opened, to send only changed racers' sheets. */
let editRecord = null;
/** @type {(number | null)[]} */ let editCars = [];
let busy = false;
/** @type {number[]} */ let lastCars = [];

async function api(method, path, body, token) {
  // A read gives up after a while, so a weak signal ends in "Try again", not a wait with no end.
  const signal = method === 'GET' && AbortSignal.timeout ? AbortSignal.timeout(READ_WAIT_MS) : undefined;
  try {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { 'X-GP-Token': token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return { status: 0, body: null };
  }
}

// ── the season's words ──────────────────────────────────────────────────────

function fillTokens() {
  const t = seasonTokens(season, gp);
  for (const el of document.querySelectorAll('[data-gp]')) {
    const k = el.getAttribute('data-gp');
    if (k && k in t) el.textContent = keepTimes(t[k]);
  }
  $('deadline').textContent = keepTimes(gp.deadlineWords(season, Date.now()));
  for (const sel of document.querySelectorAll('select[data-k="league"]')) fillLeagues(sel);
}

function tickCountdown() {
  const c = gp.countdown(Date.now(), gp.raceAt(season));
  if (c.done) {
    $('countdown').replaceChildren(Object.assign(document.createElement('p'), { className: 'race-now', textContent: 'It’s family race day.' }));
    return false;
  }
  $('cd-days').textContent = String(c.days);
  $('cd-hours').textContent = String(c.hours).padStart(2, '0');
  $('cd-minutes').textContent = String(c.minutes).padStart(2, '0');
  $('cd-seconds').textContent = String(c.seconds).padStart(2, '0');
  return true;
}

// ── racers ──────────────────────────────────────────────────────────────────

const typedRows = () => rows.filter((r) => !r.sib);
const values = (row) => {
  const v = (k) => row.el.querySelector(`[data-k="${k}"]`)?.value || '';
  return { first: v('first'), last: v('last'), league: v('league') };
};

/** The league dropdown's choices (the season's words), the chosen one kept. @param {HTMLSelectElement} sel @param {string} [value] */
function fillLeagues(sel, value = sel.value) {
  sel.replaceChildren(new Option('Choose a league', ''), ...gp.leagueChoices(season).map((c) => new Option(c.label, c.value)));
  sel.value = value || '';
}

/**
 * The ONE $5 note on the form, above the sign-up button (owner 2026-12-11: "The adult league
 * mentions the cost way too much. It should say it once"): only while a racer is an adult who pays.
 * @param {any} [_row]
 */
function drawFee(_row) {
  const n = rows.filter((r) => values(r).league === 'adult-pay').length;
  $('fee-total').hidden = !n;
  $('fee-total').textContent = feeTotalWords(n, season, gp);
  // The sticky dock grows with the note: what a parent scrolls to stays clear of it.
  const dock = document.querySelector('.dock');
  if (dock) document.documentElement.style.scrollPaddingBottom = `${Math.max(132, dock.getBoundingClientRect().height + 40)}px`;
}

function renumber() {
  rows.forEach((row, i) => {
    row.el.querySelector('.racer-n').textContent = String(i + 1);
    const remove = row.el.querySelector('.racer-remove');
    remove.setAttribute('aria-label', row.sib ? `Remove ${row.sib.mask}` : `Remove racer ${i + 1}`);
    remove.hidden = rows.length === 1 && !edit;
    const toggle = row.el.querySelector('.adult-toggle');
    if (toggle) toggle.hidden = i !== 0 || Boolean(edit);
    for (const k of row.sib ? ['league'] : ['first', 'last', 'league']) {
      const input = row.el.querySelector(`[data-k="${k}"]`);
      const id = `r${i}-${k}`;
      input.id = id;
      input.setAttribute('aria-describedby', `${id}-err`);
      row.el.querySelector(`[data-for="${k}"]`).setAttribute('for', id);
      input.parentElement.querySelector('.err').id = `${id}-err`;
    }
  });
  drawFee();
  $('add').hidden = rows.length >= gp.GP_RACERS_PER_SIGNUP || (Boolean(edit) && info && !info.open);
  $('add-parent').hidden = $('add').hidden;
  drawParent();
  drawEmail();
  submitLabel();
  drawSiblings();
}

function carTag(el, car) {
  if (typeof car !== 'number') return;
  const tag = el.querySelector('.car-tag');
  tag.hidden = false;
  tag.textContent = `Car #${car}`;
}

function addRacer(data = {}, { focus = false, animate = false, car = null } = {}) {
  const el = /** @type {HTMLLIElement} */ ($('racer-tpl').content.firstElementChild.cloneNode(true));
  const row = { el, car };
  for (const k of ['first', 'last']) {
    const input = el.querySelector(`[data-k="${k}"]`);
    if (data[k] !== undefined) input.value = String(data[k]);
    input.addEventListener('input', (e) => { clearError(input); typedName(row, k, /** @type {InputEvent} */ (e)); });
    // Asked after a pause in typing, and when a name field is left.
    input.addEventListener('blur', () => { if (k === 'last') completeLast(row); lookupNow(row, true); });
  }
  const sel = el.querySelector('[data-k="league"]');
  fillLeagues(sel, data.league);
  sel.addEventListener('change', () => { clearError(sel); delete sel.dataset.auto; drawFee(row); leagueChanged(row); });
  // Racer 1's "Adult": a grown-up signing themselves up first. No family lookup for that name.
  el.querySelector('.adult-toggle').addEventListener('click', () => setAdult(row, !row.adult));
  // A child's last name can fill from the family's; never the parent's own first name.
  el.querySelector('[data-k="last"]').setAttribute('autocomplete', 'family-name');
  carTag(el, car);
  el.querySelector('.racer-remove').addEventListener('click', () => removeRacer(row));
  if (animate && !reduced()) el.classList.add('is-new');
  rows.push(row);
  $('racers').append(el);
  drawFee(row);
  renumber();
  if (focus) el.querySelector(data.first ? '[data-k="league"]' : '[data-k="first"]').focus();
  return row;
}

/** A brother or sister from the family on file: shown as its mask and league, never editable. */
function addSibling(sib, { animate = false, car = null } = {}) {
  const el = /** @type {HTMLLIElement} */ ($('sib-tpl').content.firstElementChild.cloneNode(true));
  const row = { el, car, sib };
  // Preselected (a brother or sister from the roster's age, a parent the $5 Adult League), changeable.
  const sel = el.querySelector('[data-k="league"]');
  fillLeagues(sel, sib.choice || gp.choiceOf(sib.league, Boolean(sib.parent)));
  sel.addEventListener('change', () => { clearError(sel); drawFee(row); });
  drawFee(row);
  el.querySelector('.sib-name').textContent = sib.mask;
  if (sib.parent) {
    const mail = el.querySelector('.sib-mail');
    mail.hidden = !sib.email;
    mail.textContent = sib.email ? `We'll send the confirmation to ${sib.email}.` : '';
  }
  carTag(el, car);
  el.querySelector('.racer-remove').addEventListener('click', () => removeRacer(row));
  if (animate && !reduced()) el.classList.add('is-new');
  rows.push(row);
  $('racers').append(el);
  renumber();
  return row;
}

function removeRacer(row) {
  if (rows.length === 1) {
    if (edit) { $('form-error').textContent = 'To remove your last racer, cancel the sign-up below.'; counting = true; }
    return;
  }
  if (match && match.row === row) dropMatch();
  const i = rows.indexOf(row);
  rows.splice(i, 1);
  row.el.remove();
  renumber();
  recount();
  const next = rows[Math.min(i, rows.length - 1)];
  (next.el.querySelector('[data-k="first"]') || next.el.querySelector('.racer-remove')).focus();
}

// ── brothers and sisters on file ────────────────────────────────────────────

/** Does what is typed in the matched row still fit the match (the same first name, the start of its last name)? */
function stillFits(row) {
  if (!match || match.row !== row) return false;
  const { first, last } = values(row);
  const l = normalizeName(last);
  return normalizeName(first) === match.first && l.length >= 2 && normalizeName(match.last).startsWith(l);
}

/** A name typed into a racer row: keep, complete or drop the match, then ask after a pause. */
function typedName(row, k, e) {
  drawSignedUp(false);
  if (match && match.row === row) {
    if (!stillFits(row)) dropMatch();
    else if (k === 'last' && e && String(e.inputType || '').startsWith('insert')) completeLast(row, true);
  }
  drawSiblings();
  drawParent();
  lookupSoon(row);
}

/**
 * The match's whole last name in the row: while typing, the rest is put in SELECTED (typing on
 * replaces it, as a phone's own suggestions do); on leaving the field, put in plain.
 */
function completeLast(row, selectRest = false) {
  if (!stillFits(row)) return;
  const input = row.el.querySelector('[data-k="last"]');
  const typed = input.value;
  if (typed === match.last) return;
  const caretAtEnd = input.selectionStart === typed.length && input.selectionEnd === typed.length;
  if (selectRest && (document.activeElement !== input || !caretAtEnd)) return;
  input.value = match.last;
  if (selectRest) input.setSelectionRange(typed.length, match.last.length);
}

/** Suggestions for a name no longer typed go; brothers and sisters already picked stay as rows. */
function dropMatch() {
  if (!match) return;
  const sel = match.row.el.querySelector('[data-k="league"]');
  if (sel && sel.dataset.auto) { sel.value = ''; delete sel.dataset.auto; drawFee(match.row); }
  match = null;
  contact = null;
  $('parents').hidden = true;
  drawParent();
  drawEmail();
  drawSiblings();
}

/**
 * "Not my family" (owner 2026-12-12), under the brothers-and-sisters chips and the parent choices:
 * the suggestions and the masked email for this typed name go, and the household token with them
 * (the confirmation then goes only to the email typed, which is needed again). Racers added from
 * the chips go too, after one question; No keeps everything. The name is not asked about again
 * (`asked`); a changed name is.
 */
function notMyFamily() {
  if (!match) return;
  const added = rows.filter((r) => r.sib);
  const question = notMineQuestion(added.length);
  if (question && !window.confirm(question)) return;
  const row = match.row;
  for (const r of added) { rows.splice(rows.indexOf(r), 1); r.el.remove(); }
  dropMatch();
  $('parents').hidden = true;
  renumber();
  const last = rows.includes(row) && row.el.querySelector('[data-k="last"]');
  (last || $('add')).focus();
}

/** Ask about a typed name after a short pause in typing. */
function lookupSoon(row) {
  clearTimeout(lookupTimer);
  lookupTimer = setTimeout(() => lookupNow(row), LOOKUP_PAUSE_MS);
}

/**
 * Ask the family on file about a name: a whole first name and at least three letters of the
 * last (two on leaving the field, for a two-letter one), each question once, one at a time,
 * never sooner than the Worker's gap. No other field is needed.
 */
async function lookupNow(row, leaving = false) {
  if (match || edit || !info || !info.open || !rows.includes(row) || row.sib) return;
  const { first, last } = values(row);
  if (!(leaving ? nameLooksComplete(first, last) : lookupReady(first, last))) return;
  // An adult racer's name is asked about among the grown-ups on file (owner 2026-12-11): a match
  // gives only their email, masked; never their children.
  const adult = isAdultRow(row);
  const q = `${adult ? 'a' : 'c'}|${normalizeName(first)}|${normalizeName(last)}`;
  if (asked.has(q)) return;
  if (lookupBusy) return;   // asked again once the answer is in
  const wait = lookupSentAt + LOOKUP_GAP_MS - Date.now();
  if (wait > 0) { clearTimeout(lookupTimer); lookupTimer = setTimeout(() => lookupNow(row, leaving), wait); return; }
  asked.add(q);
  lookupBusy = true;
  lookupSentAt = Date.now();
  const res = await api('POST', '/v1/grandprix/lookup', { first: first.trim(), last: last.trim(), website: $('website').value, ...(adult ? { adult: true } : {}) });
  lookupBusy = false;
  if (res.status === 429 && res.body && res.body.reason === 'slow') {
    asked.delete(q);
    lookupSentAt = Date.now();
    lookupSoon(row);
    return;
  }
  const now = values(row);
  // The family is already signed up: one quiet line, nothing filled in (the Worker answers it with every other field empty).
  if (res.status === 200 && res.body && res.body.signedUp === true && rows.includes(row) && !match
    && normalizeName(now.first) === normalizeName(first) && normalizeName(now.last).startsWith(normalizeName(last).slice(0, 3))) {
    drawSignedUp(true);
    return;
  }
  const fits = res.status === 200 && res.body && res.body.household && Array.isArray(res.body.siblings)
    && normalizeName(now.first) === normalizeName(first) && normalizeName(String(res.body.last || '')).startsWith(normalizeName(now.last))
    && isAdultRow(row) === adult && rows.includes(row) && !match;
  // A miss, a refusal, a busy network, a name changed meanwhile: nothing is shown; the newest typing is asked about.
  if (!fits) { lookupSoon(row); return; }
  match = {
    first: normalizeName(first), last: String(res.body.last), league: res.body.league || null, siblings: res.body.siblings,
    parents: Array.isArray(res.body.parents) ? res.body.parents : [], emails: res.body.emails || [], household: res.body.household, row, adult,
  };
  // The child's whole last name, and the league the roster says (still changeable).
  completeLast(row, true);
  const lastInput = row.el.querySelector('[data-k="last"]');
  if (document.activeElement !== lastInput) lastInput.value = match.last;
  const sel = row.el.querySelector('[data-k="league"]');
  if (match.league && (!sel.value || sel.dataset.auto)) {
    sel.value = gp.choiceOf(match.league, false);
    sel.dataset.auto = '1';
    clearError(sel);
    drawFee(row);
  }
  drawParent();
  drawEmail();
  drawSiblings(true);
}

/** The quiet line for a family that is already signed up (shown beside where the suggestions would be). @param {boolean} on */
function drawSignedUp(on) {
  const el = $('signed-up');
  el.textContent = on ? SIGNED_UP_WORDS : '';
  el.hidden = !on;
}

function drawSiblings(fresh = false) {
  const box = $('sibs');
  if (!match) { box.hidden = true; return; }
  const offer = rows.length >= gp.GP_RACERS_PER_SIGNUP ? [] : siblingsToOffer(match, typedRows().map(values), rows.filter((r) => r.sib).map((r) => r.sib.pick));
  if (!offer.length) { box.hidden = true; return; }
  $('sibs-q').textContent = siblingQuestion(match.last);
  $('sibs-row').replaceChildren(...offer.map((sib) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'sib-chip', textContent: `+ ${siblingWords(sib, match.last, season)}` });
    b.addEventListener('click', () => {
      addSibling({ mask: `${sib.name} ${siblingLast(sib, match.last)}`, league: sib.league, pick: sib.pick, sealed: sib.sealed, choice: gp.choiceOf(sib.league, false) }, { animate: true });
      const next = $('sibs-row').querySelector('button') || $('add');
      next.focus();
    });
    return b;
  }));
  $('sibs-mail').textContent = match.emails.length ? `We'll send the confirmation to ${andWords(match.emails)}.` : '';
  if (box.hidden) {
    box.hidden = false;
    if (fresh && !reduced()) { box.classList.remove('is-new'); void box.offsetWidth; box.classList.add('is-new'); }
  }
}

/** Racer 1's Adult switch: the $5 Adult League, no dropdown, no family lookup for that name. */
function setAdult(row, on) {
  row.adult = on;
  const toggle = row.el.querySelector('.adult-toggle');
  toggle.setAttribute('aria-pressed', on ? 'true' : 'false');
  const sel = row.el.querySelector('[data-k="league"]');
  sel.value = on ? 'adult-pay' : '';
  delete sel.dataset.auto;
  sel.closest('.field').hidden = on;
  if (on) clearError(sel);
  row.el.querySelector('.adult-note').hidden = !on;
  drawFee(row);
  clearTimeout(lookupTimer);
  leagueChanged(row);
}

/** A racer turned adult or child: a match of the other kind goes, and the name is asked again. */
function leagueChanged(row) {
  if (match && match.row === row && match.adult !== isAdultRow(row)) dropMatch();
  drawParent();
  if (!match) lookupNow(row, true);
}

// ── a parent to race (the Adult League) ──────────────────────────────────────

function openParents() {
  const picked = rows.filter((r) => r.sib && r.sib.parent).map((r) => r.sib.pick);
  const offer = match ? match.parents.filter((g) => g.sealed && !picked.includes(g.pick)) : [];
  // Nobody on file to offer: straight to a typed racer.
  if (!offer.length) { $('parents').hidden = true; addRacer({}, { focus: true, animate: true }); return; }
  const pickParent = (g) => {
    addSibling({ mask: g.name, league: 'adult', pick: g.pick, sealed: g.sealed, parent: true, email: g.email || '', choice: 'adult-pay' }, { animate: true });
    $('parents').hidden = true;
    $('add-parent').focus();
  };
  $('parents-row').replaceChildren(
    ...offer.map((g) => Object.assign(document.createElement('button'), { type: 'button', className: 'sib-chip', textContent: `+ ${g.name}`, onclick: () => pickParent(g) })),
    Object.assign(document.createElement('button'), {
      type: 'button', className: 'sib-chip', textContent: 'Someone else',
      onclick: () => { $('parents').hidden = true; addRacer({}, { focus: true, animate: true }); },
    }),
  );
  $('parents').hidden = false;
  $('parents-row').querySelector('button').focus();
}

// ── the parent or guardian ─────────────────────────────────────────────────

/** Is this racer row a grown-up (racer 1's Adult switch, or the "Adults 19 and up" league)? */
function isAdultRow(row) {
  return !row.sib && (Boolean(row.adult) || values(row).league === 'adult-pay');
}

/**
 * The parent section from the racers (owner 2026-12-11: "If an adult is selected in the adult
 * league, you should auto fill their name in the parent section. If only an adult is listed,
 * gray out the parent name"). An adult racer's name fills the name field while it is empty or
 * still holds an earlier fill, never over what was typed. Only grown-ups racing: racer 1's name,
 * grayed out. A family matched: its parents on file as masked one-tap choices.
 */
function drawParent() {
  const input = $('p-name');
  const note = $('p-name-note');
  if (edit) { input.disabled = false; note.hidden = true; $('contacts').hidden = true; return; }
  const only = rows.length > 0 && !rows[0].sib && rows.every((r) => (r.sib ? Boolean(r.sib.parent) : isAdultRow(r)));
  if (only) contact = null;
  const source = only ? rows[0] : typedRows().find(isAdultRow);
  const name = source ? `${values(source).first.trim()} ${values(source).last.trim()}`.trim() : '';
  if (contact) {
    input.value = contact.name;
    delete input.dataset.auto;
  } else if (only || !input.value || input.value === input.dataset.auto) {
    input.value = name;
    if (name) input.dataset.auto = name; else delete input.dataset.auto;
  }
  input.disabled = only || Boolean(contact);
  if (input.disabled || (name && input.value === name)) clearError(input);
  note.hidden = !(only || contact);
  note.textContent = only ? 'You’re signing yourself up.' : contact ? 'From your family’s record.' : '';
  drawContacts(only);
}

/** The family's parents on file in the parent section, and "Someone else". @param {boolean} only */
function drawContacts(only) {
  const box = $('contacts');
  const list = !only && match && !match.adult ? match.parents.filter((g) => g.sealed && g.pick) : [];
  if (!list.length) { box.hidden = true; return; }
  const pick = (g) => { contact = g; drawParent(); drawEmail(); };
  const other = () => {
    if (contact) { contact = null; $('p-name').value = ''; }
    drawParent(); drawEmail();
    $('p-name').focus();
  };
  $('contacts-row').replaceChildren(
    ...list.map((g) => Object.assign(document.createElement('button'), {
      type: 'button', className: 'contact-chip', textContent: g.name, onclick: () => pick(g),
      ariaPressed: contact && contact.pick === g.pick ? 'true' : 'false',
    })),
    Object.assign(document.createElement('button'), { type: 'button', className: 'contact-chip', textContent: 'Someone else', onclick: other }),
  );
  box.hidden = false;
}

/** The contact email: hidden and optional when the family's email on file gets the confirmation. */
function drawEmail() {
  const need = emailNeeded(match, [...rows.filter((r) => r.sib && r.sib.parent).map((r) => r.sib), ...(contact ? [contact] : [])]);
  const shown = need || $('p-email-show').dataset.shown === '1';
  $('p-email-field').hidden = !shown;
  $('p-email-opt').hidden = need;
  $('p-email-onfile').hidden = need || !match;
  $('p-email-onfile-words').textContent = !need && match ? siblingMailWords(contact && contact.email ? [contact.email] : match.emails).split('. ')[0] + '.' : '';
  $('p-email-hint').textContent = need ? 'Your car numbers and private change link go here.' : 'We’ll send it here too.';
  if (need) $('p-email').setAttribute('required', ''); else $('p-email').removeAttribute('required');
  if (!shown || (!need && !$('p-email').value)) clearError($('p-email'));
}

function submitLabel() {
  const n = rows.length;
  $('submit').textContent = edit ? 'Save changes' : n > 1 ? `Sign up ${n} racers` : 'Sign up';
}

// ── errors ──────────────────────────────────────────────────────────────────

function clearError(input) {
  input.removeAttribute('aria-invalid');
  const err = document.getElementById(`${input.id}-err`);
  if (err) err.textContent = '';
  recount();
}

/** True while the line above the button is the page's own ("Check the 3 highlighted fields."), not the service's. */
let counting = false;

/** The marked fields a parent can see. */
const marked = () => [...document.querySelectorAll('#form [aria-invalid="true"]')].filter((el) => !el.closest('[hidden]'));

/** That line again after a field is fixed, hidden or removed: one fewer, then gone. The service's own words stay until the next try. */
function recount() {
  if (!counting) return;
  const n = marked().length;
  $('form-error').textContent = checkWords(n);
  if (!n) counting = false;
}

function showErrors(errors) {
  for (const el of document.querySelectorAll('#form [aria-invalid]')) el.removeAttribute('aria-invalid');
  for (const el of document.querySelectorAll('#form .err')) el.textContent = '';
  // The email box is put away for a family on file: what is wrong in it has to be seen.
  if (errors['parent.email'] && $('p-email-field').hidden) { $('p-email-show').dataset.shown = '1'; drawEmail(); }
  for (const [key, words] of Object.entries(errors)) {
    const id = fieldId(key);
    const input = id ? document.getElementById(id) : null;
    if (input && input.tagName !== 'OL') {
      input.setAttribute('aria-invalid', 'true');
      const err = document.getElementById(`${id}-err`);
      if (err) err.textContent = words;
    }
  }
  const seen = marked();
  $('form-error').textContent = errors.racers || checkWords(seen.length || Object.keys(errors).length);
  counting = true;
  if (seen.length) seen[0].focus();
}

// ── the form ────────────────────────────────────────────────────────────────

/**
 * The form checked: the typed racers by gp.checkSignup (their errors keyed to their own rows),
 * then the sign-up in row order, a picked brother or sister as `{sib, league, mask}` (the
 * leaders open `sib`; the parent's own copy shows the mask). Plain: each racer's league and fee.
 */
function readForm() {
  const typed = typedRows();
  const others = rows.length - typed.length;
  const c = gp.checkSignup({
    racers: typed.map(values),
    parent: { name: $('p-name').value, email: $('p-email').value },
    build: $('build').checked,
  }, season, { others, emailOptional: !emailNeeded(match, [...rows.filter((r) => r.sib && r.sib.parent).map((r) => r.sib), ...(contact ? [contact] : [])]) });
  /** @type {Record<string, string>} */
  const errors = {};
  for (const [k, v] of Object.entries(c.errors)) {
    const m = /^racer\.(\d+)\.(.+)$/.exec(k);
    errors[m ? `racer.${rows.indexOf(typed[Number(m[1])])}.${m[2]}` : k] = v;
  }
  rows.forEach((r, i) => { if (r.sib && !gp.choiceFrom(values(r).league, season)) errors[`racer.${i}.league`] = 'Pick a league.'; });
  if (!c.ok || !c.record || Object.keys(errors).length) return { ok: false, errors };
  let t = 0;
  const racers = rows.map((r) => {
    if (!r.sib) return c.record.racers[t++];
    const choice = /** @type {any} */ (gp.choiceFrom(values(r).league, season));
    return { sib: r.sib.sealed, league: choice.league, pays: choice.pays, mask: r.sib.mask, ...(r.sib.parent ? { parent: true } : {}) };
  });
  const plain = gp.plainOf({ ...c.record, racers }).racers;
  // A parent picked from the family on file: the page has only the mask; the leaders open `sib`.
  const kept = contact ? { sib: contact.sealed, mask: contact.name }
    : edit && editRecord && editRecord.parent && editRecord.parent.sib && c.record.parent.name === editRecord.parent.name ? { sib: editRecord.parent.sib, mask: editRecord.parent.mask } : null;
  const parent = kept ? { ...c.record.parent, ...kept } : c.record.parent;
  return { ok: true, errors, record: { ...c.record, racers, parent }, plain };
}

async function submit(e) {
  e.preventDefault();
  if (busy) return;
  $('form-error').textContent = '';
  counting = false;
  const c = readForm();
  if (!c.ok) { showErrors(c.errors); return; }
  if (!info || !info.pub) { $('form-error').textContent = 'Sign-ups aren’t open yet.'; return; }
  busy = true;
  const btn = $('submit');
  btn.disabled = true;
  btn.textContent = edit ? 'Saving…' : 'Signing up…';
  try {
    const secrets = edit || newSignupSecrets();
    const leaders = await sealForLeaders(info.pub, secrets.id, c.record);
    const parent = await sealForParent(secrets.key, secrets.id, c.record);
    if (!leaders || !parent) { $('form-error').textContent = 'Some names are too long. Shorten them and try again.'; return; }
    const email = c.record.parent.email;
    // The confirmation waits until the car numbers are back and the race sheets are made (mailLater, then /mail).
    const common = { build: c.record.build, leaders, parent, ...(email ? { mail: { email, key: secrets.key }, mailLater: true } : {}) };
    const before = edit ? editRecord : null;
    const res = edit
      ? await api('PUT', `/v1/grandprix/signups/${secrets.id}`, { ...common, racers: changeRacers(rows, c.plain) }, secrets.token)
      : await api('POST', '/v1/grandprix/signups', { id: secrets.id, token: secrets.token, website: $('website').value, ...common, racers: c.plain });
    if (res.status !== 200 || !res.body) { $('form-error').textContent = problemWords(res.status, res.body); return; }
    // The race sheets of the racers typed here (a changed sign-up: only those new or changed), made on
    // this phone, go with the confirmation: to the email typed, else to the family's email on file.
    const link = editLink(secrets, `${location.origin}${location.pathname}`);
    const wantSheets = Boolean(email) || Boolean(match && match.household);
    btn.textContent = 'Sending your email…';
    const sheets = wantSheets ? await sheetsForMail(c.record, res.body.cars || [], link, before) : [];
    const answer = { ...res.body };
    if (res.body.mailed === 'later') {
      const m = await api('POST', `/v1/grandprix/signups/${secrets.id}/mail`, { mail: { email, key: secrets.key }, sheets }, secrets.token);
      answer.mailed = m.status === 200 && m.body ? m.body.mailed : 'failed';
      answer.sheets = m.status === 200 && m.body ? m.body.sheets : 'none';
    }
    // The family on file gets the confirmation too (with the children's full names: their own address).
    let onFile = null;
    if (match && match.household) {
      const r = await api('POST', '/v1/grandprix/lookup/confirm', {
        id: secrets.id, household: match.household, key: secrets.key,
        picks: rows.filter((x) => x.sib && x.sib.pick).map((x) => x.sib.pick), ...(email ? { skip: email } : { sheets }), ...(contact ? { contact: contact.pick } : {}),
      }, secrets.token);
      onFile = r.status === 200 && r.body ? r.body : null;
    }
    // The leaders' print job (gpPrintJob.js, routes.md 10.33): the downstairs copier stack and the
    // Drive sheet for a new sign-up; for a change the names again (the Worker prints the sheets of
    // cars never printed). Not waited for.
    const job = { call: gpCall(API, secrets.token), id: secrets.id, racers: c.record.racers, cars: res.body.cars || [], email, picks: rows.map((r) => r.sib?.pick), household: match ? match.household : '' };
    // `prev`: each row's own number before this change (not by place: a removed racer moves the rest up).
    if (before) gpUpdateJob({ ...job, prev: rows.map((r) => r.car), kept: rows.map((r) => r.at !== undefined && typeof r.car !== 'number') }).catch(() => {});
    else loadSheetKit().then((kit) => gpPrintJob({ ...job, season, kit })).catch(() => {});
    finish(answer, secrets, c.record, Boolean(edit), onFile);
  } finally {
    busy = false;
    btn.disabled = false;
    submitLabel();
  }
}

function finish(answer, secrets, record, changed, onFile = null) {
  const cars = answer.cars || [];
  lastCars = cars.map((x) => x.n).filter((n) => typeof n === 'number');
  rows.forEach((row, i) => { row.car = cars[i] ? cars[i].n : null; row.at = i; });   // `at`: their place in the saved sign-up
  edit = secrets;
  editRecord = record;
  editCars = cars.map((x) => x.n ?? null);
  const list = $('cars');
  list.replaceChildren(...cars.map((car, i) => {
    const li = document.createElement('li');
    const small = Object.assign(document.createElement('small'), { textContent: 'CAR' });
    // A full league's racer gets the number at check-in (owner 2026-12-11).
    const b = Object.assign(document.createElement('b'), { textContent: typeof car.n === 'number' ? `#${car.n}` : 'At check-in', className: typeof car.n === 'number' ? '' : 'later' });
    const league = season.leagues.find((l) => l.id === car.league);
    const r = record.racers[i] || {};
    const span = Object.assign(document.createElement('span'), { textContent: `${r.mask || r.first || ''}, ${league ? league.name + ' league' : ''}` });
    li.append(small, b, span);
    return li;
  }));
  list.setAttribute('aria-label', carsWords(lastCars));
  $('done-script').textContent = changed ? 'Saved' : 'You’re in!';
  $('done-title').textContent = changed ? 'Your changes are saved' : 'See you on family race day';
  const typedMail = answer.mailed && answer.mailed !== 'none' ? mailWords(answer.mailed) : '';
  const fileMail = onFile && onFile.mailed === 'sent' && onFile.to?.length ? `We emailed your car numbers, the dates and your private link to ${andWords(onFile.to)}.` : '';
  const sheetsMail = ['attached', 'partial'].includes(answer.sheets) || ['attached', 'partial'].includes(onFile?.sheets) ? 'Your race sheets are in that email too.' : '';
  $('done-mail').textContent = [fileMail, answer.mailed === 'sent' && fileMail ? 'Also sent to the email you typed.' : typedMail, sheetsMail].filter(Boolean).join(' ') || mailWords('failed');
  const fees = cars.filter((x) => x.fee).length;
  $('done-fee').hidden = !fees;
  $('done-fee').textContent = fees ? `${fees === 1 ? 'One racer is' : `${fees} racers are`} ${season.feeAge} or older: ${gp.GP_FEE_WORDS}` : '';
  const link = editLink(secrets, `${location.origin}${location.pathname}`);
  $('link').value = link;
  // Always kept on this phone (owner 2026-12-11), so the parent finds the sign-up again here.
  try { localStorage.setItem(LINK_STORE, link); } catch { /* private mode: nothing kept */ }
  showKept();
  drawSheets($('done-sheets'), record, cars, link, onFile && onFile.mailed === 'sent' ? onFile.to || [] : []);
  $('signup').hidden = true;
  $('done').hidden = false;
  $('dates').hidden = false;
  if (!reduced() && typeof navigator.vibrate === 'function') { try { navigator.vibrate([25, 40, 60]); } catch { /* not allowed */ } }
  $('done').focus({ preventScroll: true });
  $('done').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
}

function storedLink() {
  try {
    const s = localStorage.getItem(LINK_STORE) || '';
    return parseEditHash(s.slice(s.indexOf('#'))) ? s : '';
  } catch { return ''; }
}

function showKept() {
  const kept = storedLink() === $('link').value;
  $('kept').textContent = kept ? 'Saved on this phone so you can find your sign-up again.' : 'Not saved on this phone.';
  $('forget').hidden = !kept;
}

// ── race sheets (made on this phone: a child's name never leaves it for this) ─────

/** The sheet files, loaded once and only when a sheet is asked for (this site's own copies). */
let sheetKit = null;
function loadSheetKit() {
  if (sheetKit) return sheetKit;
  const script = (src) => new Promise((ok, no) => {
    const s = Object.assign(document.createElement('script'), { src, async: true });
    s.onload = ok;
    s.onerror = () => no(new Error(src));
    document.head.append(s);
  });
  const font = (f) => fetch(`sheet/${f}`, { credentials: 'omit' }).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(f)))).then((b) => new Uint8Array(b));
  sheetKit = Promise.all([
    script('sheet/pdf-lib.min.js'), script('sheet/fontkit.umd.min.js'), script('sheet/qrcode.js'),
    font('Figtree-Regular.ttf'), font('Figtree-Bold.ttf'), font('Figtree-Black.ttf'), font('CaveatBrush.ttf'),
  ]).then(([, , , regular, bold, black, brush]) => ({ PDFLib: window.PDFLib, fontkit: window.fontkit, qrcode: window.qrcode, fonts: { regular, bold, black, brush } }))
    .catch((err) => { sheetKit = null; throw err; });
  return sheetKit;
}

/** Hand a PDF to the phone: a download (iPhone Safari opens it to share or print). */
function savePdf(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/**
 * The race sheet buttons: one per racer typed on this phone, and one for all of them. A brother,
 * sister or parent picked from the family on file is only a mask here, so their sheet is the
 * leaders' to print. @param {HTMLElement} box @param {any} record @param {any[]} cars @param {string} link
 */
function drawSheets(box, record, cars, link, onFileTo = []) {
  const row = box.querySelector('.sheets-row');
  const typed = record.racers.map((r, i) => ({ r, car: cars[i] })).filter((x) => !x.r.sib && x.car);
  const racers = typed.map(({ r, car }) => ({ first: r.first, last: r.last, league: r.league, pays: Boolean(r.pays), car: typeof car.n === 'number' ? car.n : null }));
  const make = async (list, name, btn) => {
    const was = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Making the PDF…';
    try {
      const kit = await loadSheetKit();
      const bytes = await raceSheetsPdf({ ...kit, season, racers: list, link });
      savePdf(bytes, name);
      btn.textContent = was;
    } catch {
      btn.textContent = 'That didn’t work. Try again.';
    } finally { btn.disabled = false; }
  };
  const buttons = racers.map((r) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'btn btn--ink', textContent: `Race sheet for ${r.first} (PDF)` });
    b.addEventListener('click', () => make([r], sheetFileName(r), b));
    return b;
  });
  if (racers.length > 1) {
    const all = Object.assign(document.createElement('button'), { type: 'button', className: 'btn btn--cal', textContent: 'All race sheets (PDF)' });
    all.addEventListener('click', () => make(racers, `Grand Prix ${season.season} race sheets.pdf`, all));
    buttons.push(all);
  }
  // A brother, sister or parent picked from the family on file: their sheet is made by the leaders' print job
  // and emailed to the family's address on file.
  const masked = record.racers.filter((r) => r.sib).map((r) => Object.assign(document.createElement('p'), {
    className: 'note', textContent: onFileTo.length ? `${r.mask}: race sheet coming by email to ${andWords(onFileTo)}.` : `${r.mask}: the leaders print this race sheet.`,
  }));
  row.replaceChildren(...buttons, ...masked);
  box.hidden = !buttons.length && !masked.length;
}

/** Bytes as base64, in pieces (a sheet is about 50 KB). @param {Uint8Array} bytes */
function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * The race sheets for the confirmation email: one PDF per racer typed on this phone (a changed
 * sign-up: only the racers new or changed since `before`), as the Worker takes them. [] when they
 * could not be made in time; the email then says to download them from the link.
 * @param {any} record @param {any[]} cars @param {string} link @param {any} before
 */
async function sheetsForMail(record, cars, link, before) {
  const same = (a, b) => a && b && a.first === b.first && a.last === b.last && a.league === b.league && Boolean(a.pays) === Boolean(b.pays);
  const racers = record.racers.map((r, i) => ({ r, car: cars[i] })).filter((x) => !x.r.sib && x.car)
    .filter(({ r, car }) => !before || !before.racers.some((o, j) => same(o, r) && editCars[j] === car.n))
    .map(({ r, car }) => ({ first: r.first, last: r.last, league: r.league, pays: Boolean(r.pays), car: typeof car.n === 'number' ? car.n : null }))
    .slice(0, gp.GP_SHEETS_MAX);
  if (!racers.length) return [];
  try {
    const kit = await Promise.race([loadSheetKit(), new Promise((_, no) => setTimeout(() => no(new Error('slow')), SHEETS_WAIT_MS))]);
    const out = [];
    for (const r of racers) out.push({ name: sheetFileName(r), pdf: toBase64(await raceSheetsPdf({ ...kit, season, racers: [r], link })) });
    return out;
  } catch {
    return [];
  }
}

// ── changing a sign-up ──────────────────────────────────────────────────────

/** The private link's answer: true = settled (opened, or the link is no good), false = no answer, worth another try. */
async function openEdit(secrets) {
  edit = secrets;
  $('edit-banner').hidden = false;
  $('cancel').hidden = false;
  $('signup-title').textContent = 'Your sign-up';
  const res = await api('GET', `/v1/grandprix/signups/${secrets.id}`, null, secrets.token);
  if (noAnswer(res)) return false;
  linkLocked = res.status === 429;
  $('signup-lede').className = 'lede';
  const record = res.status === 200 && res.body ? await openAsParent(secrets.key, secrets.id, res.body.parent) : null;
  if (!record) {
    $('signup-lede').textContent = res.status === 200 ? 'This link’s key doesn’t open the sign-up. Check you copied the whole link.' : problemWords(res.status, res.body);
    $('form').hidden = true;
    return true;
  }
  if (res.body.season) season = gp.sanitizeSeason(res.body.season);
  fillTokens();
  $('signup-lede').textContent = `${carsWords(res.body.cars.map((x) => x.n).filter((n) => typeof n === 'number'))}. ${res.body.open ? '' : 'Sign-ups have closed, so you can change names or cancel but not add a racer.'}`.trim();
  $('dates').hidden = false;
  $('racers').replaceChildren();
  rows = [];
  record.racers.forEach((r, i) => {
    const car = res.body.cars[i]?.n ?? null;
    if (r.sib) addSibling({ mask: r.mask, league: r.league, sealed: r.sib, parent: Boolean(r.parent), choice: gp.choiceOf(r.league, Boolean(r.pays)) }, { car });
    else addRacer({ first: r.first, last: r.last, league: gp.choiceOf(r.league, Boolean(r.pays)) }, { car });
  });
  rows.forEach((row, i) => { row.at = i; });
  editRecord = record;
  editCars = res.body.cars.map((x) => x.n ?? null);
  $('p-name').value = record.parent.name;
  $('p-email').value = record.parent.email;
  $('build').checked = Boolean(record.build);
  $('link').value = editLink(secrets, `${location.origin}${location.pathname}`);
  drawSheets($('edit-sheets'), record, res.body.cars, $('link').value);
  $('forget-edit').hidden = !storedLink();
  if (!res.body.open) $('add').hidden = true;
  $('form').hidden = false;
  return true;
}

let cancelArmed = 0;
async function cancelSignup() {
  if (!edit || busy) return;
  if (Date.now() - cancelArmed > 4000) {
    cancelArmed = Date.now();
    $('cancel').textContent = 'Tap again to cancel the sign-up';
    setTimeout(() => { if (Date.now() - cancelArmed >= 4000) $('cancel').textContent = 'Cancel my sign-up'; }, 4100);
    return;
  }
  busy = true;
  const res = await api('DELETE', `/v1/grandprix/signups/${edit.id}`, null, edit.token);
  busy = false;
  if (res.status !== 200) { counting = false; $('form-error').textContent = problemWords(res.status, res.body); return; }
  try { if (storedLink().includes(edit.id)) localStorage.removeItem(LINK_STORE); } catch { /* none */ }
  $('signup').hidden = true;
  $('done').hidden = true;
  $('cancelled').hidden = false;
  $('cancelled').focus();
}

// ── the calendar buttons ────────────────────────────────────────────────────

function downloadIcs(which) {
  const text = gp.icsFor(season, { which, cars: which === 'race' ? lastCars : [] });
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `grand-prix-${which}.ics` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ── start ───────────────────────────────────────────────────────────────────

/** Nothing came back, or not the service's own answer: worth another try (a refused link is not). */
const noAnswer = (res) => res.status === 0 || res.status >= 500 || (res.status === 200 && !res.body);

/** The private link's secrets, kept in this page's memory while it opens. @type {{ id: string, token: string, key: string } | null} */
let linkSecrets = null;
/** Too many wrong links from this network: the link may be good, so it stays in the address bar, but the page does not ask again by itself. */
let linkLocked = false;
let loading = false;
let failed = false;
let triedAt = 0;

/** The address bar: with the family's private link only while it could not be opened, so a reload opens it again. @param {boolean} on */
function linkInAddress(on) {
  const plain = `${location.pathname}${location.search}`;
  history.replaceState(null, '', on && linkSecrets ? editLink(linkSecrets, plain) : plain);
}

/**
 * The season, then the family's own sign-up (a private link) or a blank form. With no answer the
 * page says so and offers "Try again"; it also tries by itself when the phone is back online or the
 * page is looked at again. Reads only: a sign-up is never sent twice by this.
 */
async function load() {
  if (loading) return;
  loading = true;
  triedAt = Date.now();
  const again = $('try-again');
  again.disabled = true;
  again.textContent = 'Trying again…';
  const ok = await loadOnce();
  loading = false;
  again.disabled = false;
  again.textContent = 'Try again';
  failed = !ok;
  if (linkSecrets) linkInAddress(failed || linkLocked);
  if (failed) closed(linkSecrets ? 'link-unavailable' : 'unavailable');
}

/** @returns {Promise<boolean>} false = the service could not be reached */
async function loadOnce() {
  if (!info) {
    const res = await api('GET', '/v1/grandprix');
    if (res.status !== 200 || !res.body) return false;
    info = res.body;
    season = gp.sanitizeSeason(info.season);
    fillTokens();
  }
  if (linkSecrets) {
    if (!(await openEdit(linkSecrets))) return false;
    $('closed').hidden = true;
    return true;
  }
  waiting('');
  $('closed').hidden = true;
  if (!info.open) { closed(info.why); return true; }
  storedNotice();
  addRacer({});
  $('form').hidden = false;
  return true;
}

function retrySoon() {
  if (failed && !document.hidden && Date.now() - triedAt >= RETRY_GAP_MS) load();
}

/** The one line in the card while it has nothing else to show. '' = gone (kept for screen readers' empty paragraph). @param {string} words */
function waiting(words) {
  $('signup-lede').textContent = words;
  $('signup-lede').className = words ? 'lede waiting' : 'sr-only';
}

function closed(why) {
  waiting('');
  const unreachable = why === 'unavailable' || why === 'link-unavailable';
  $('try-again').hidden = !unreachable;
  const w = closedWords(why, seasonTokens(season, gp).closes);
  $('closed-title').textContent = w.title;
  $('closed-text').textContent = w.text;
  $('closed').hidden = false;
  $('form').hidden = true;
  // Out of reach is not closed: the badge stays "SIGN-UPS OPEN".
  if (unreachable) return;
  const t = document.querySelectorAll('.sticker text');
  if (t.length === 2) { t[0].textContent = why === 'not-set-up' ? 'OPENING' : 'SEE YOU'; t[1].textContent = why === 'not-set-up' ? 'SOON' : 'THERE'; }
}

function storedNotice() {
  const link = storedLink();
  if (!link) return;
  const p = document.createElement('p');
  p.className = 'notice';
  const a = Object.assign(document.createElement('a'), { href: link, textContent: 'See or change your sign-up' });
  p.append('You’ve signed up. ', a);
  $('signup').prepend(p);
}

async function start() {
  // A private link opened on this same page (the kept link, a pasted one): start again with it.
  window.addEventListener('hashchange', () => { if (parseEditHash(location.hash)) location.reload(); });
  fillTokens();
  if (tickCountdown()) {
    const timer = setInterval(() => { if (!tickCountdown()) clearInterval(timer); }, 1000);
  }
  $('add').addEventListener('click', () => addRacer({}, { focus: true, animate: true }));
  $('add-parent').addEventListener('click', openParents);
  for (const b of document.querySelectorAll('[data-not-mine]')) b.addEventListener('click', notMyFamily);
  $('p-email-show').addEventListener('click', () => { $('p-email-show').dataset.shown = '1'; drawEmail(); $('p-email').focus(); });
  for (const id of ['p-name', 'p-email']) $(id).addEventListener('input', () => clearError($(id)));
  // What the parent types in the name box is theirs: never filled over (owner 2026-12-11).
  $('p-name').addEventListener('input', () => { delete $('p-name').dataset.auto; });
  $('form').addEventListener('submit', submit);
  $('cancel').addEventListener('click', cancelSignup);
  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('link').value); $('copy').textContent = 'Copied'; } catch { $('link').select(); }
  });
  $('forget').addEventListener('click', () => { try { localStorage.removeItem(LINK_STORE); } catch { /* none */ } showKept(); });
  $('forget-edit').addEventListener('click', () => { try { localStorage.removeItem(LINK_STORE); } catch { /* none */ } $('forget-edit').hidden = true; });
  for (const b of document.querySelectorAll('[data-cal]')) b.addEventListener('click', () => downloadIcs(b.getAttribute('data-cal')));

  if (!window.isSecureContext || !window.crypto || !window.crypto.subtle) { waiting(''); $('nocrypto').hidden = false; return; }

  linkSecrets = parseEditHash(location.hash);
  // The link's secrets leave the address bar at once (they stay in this page's memory), and go
  // back only while the sign-up could not be opened, or the service says to wait (load).
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (linkSecrets) waiting('Opening your sign-up…');
  $('try-again').addEventListener('click', load);
  window.addEventListener('online', retrySoon);
  document.addEventListener('visibilitychange', retrySoon);
  await load();
}

start();
