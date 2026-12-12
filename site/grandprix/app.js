// The Grand Prix sign-up page (awana.kvbchurch.org/grandprix/; docs/GRAND-PRIX-SIGNUP.md).
// Every name, age and contact is sealed HERE, in the parent's browser, before anything is
// sent: the leaders' copy to the Grand Prix public key, the parent's copy to a fresh key that
// lives only in the private link's #fragment. The Worker gets the sealed copies, the leagues,
// the build-day tick, which racers pay the adult fee, and (for the confirmation email only) the address and
// the link. Nothing is stored on the device except, if the parent ticks it, their own link.

import * as gp from './shared/grandPrix.js';
import { editLink, newSignupSecrets, openAsParent, parseEditHash, sealForLeaders, sealForParent } from './shared/grandPrixCrypto.js';
import { nameLooksComplete } from './shared/gpHousehold.js';
import {
  LINK_STORE, andWords, carsWords, changeRacers, closedWords, fieldId, leagueChip, mailWords, problemWords, seasonTokens,
  siblingMailWords, siblingQuestion, siblingWords, siblingsToOffer,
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
 * @type {{ el: HTMLLIElement, car: number | null, sib?: { mask: string, league: string, pick?: string, sealed: any } }[]}
 */
let rows = [];
/**
 * The family on file for a typed name (docs/GRAND-PRIX-HOUSEHOLD-LOOKUP.md section 7): masks,
 * leagues, sealed names and a household token. Memory only, never stored.
 * @type {{ last: string, siblings: any[], emails: string[], household: string } | null}
 */
let match = null;
/** The name pairs already asked about (asked once each). */
const asked = new Set();
let lookupTimer = 0;
let lookupBusy = false;
let busy = false;
/** @type {number[]} */ let lastCars = [];

async function api(method, path, body, token) {
  try {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { 'X-GP-Token': token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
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
    if (k && k in t) el.textContent = t[k];
  }
  $('deadline').textContent = gp.deadlineWords(season, Date.now());
}

function tickCountdown() {
  const c = gp.countdown(Date.now(), gp.raceAt(season));
  if (c.done) {
    $('countdown').replaceChildren(Object.assign(document.createElement('p'), { className: 'race-now', textContent: 'It’s race day.' }));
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
  const v = (k) => row.el.querySelector(`[data-k="${k}"]`).value;
  return { first: v('first'), last: v('last'), age: v('age') };
};

function renumber() {
  rows.forEach((row, i) => {
    row.el.querySelector('.racer-n').textContent = String(i + 1);
    const remove = row.el.querySelector('.racer-remove');
    remove.setAttribute('aria-label', row.sib ? `Remove ${row.sib.mask}` : `Remove racer ${i + 1}`);
    remove.hidden = rows.length === 1 && !edit;
    if (row.sib) return;
    for (const k of ['first', 'last', 'age']) {
      const input = row.el.querySelector(`[data-k="${k}"]`);
      const id = `r${i}-${k}`;
      input.id = id;
      input.setAttribute('aria-describedby', `${id}-err`);
      row.el.querySelector(`[data-for="${k}"]`).setAttribute('for', id);
      input.parentElement.querySelector('.err').id = `${id}-err`;
    }
  });
  $('add').hidden = rows.length >= gp.GP_RACERS_PER_SIGNUP || (Boolean(edit) && info && !info.open);
  submitLabel();
  drawSiblings();
}

function chip(row, animate) {
  const c = leagueChip(values(row).age, season, gp);
  row.el.querySelector('.fee').hidden = !c.fee;
  const el = row.el.querySelector('.chip');
  const was = el.dataset.league || '';
  el.textContent = c.text;
  el.className = `chip${c.tone === 'league' ? ' chip--league' : c.tone === 'warn' ? ' chip--warn' : ''}`;
  el.dataset.league = c.league;
  if (animate && c.league && c.league !== was && !reduced()) { void el.offsetWidth; el.classList.add('pop'); }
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
  for (const k of ['first', 'last', 'age']) {
    const input = el.querySelector(`[data-k="${k}"]`);
    if (data[k] !== undefined) input.value = String(data[k]);
    input.addEventListener('input', () => {
      clearError(input);
      if (k === 'age') chip(row, true);
      else { lookupSoon(row); drawSiblings(); }
    });
    // Asked when a name field is left (never while a name is half typed).
    if (k !== 'age') input.addEventListener('blur', () => lookupNow(row));
  }
  // A child's last name can fill from the family's; never the parent's own first name.
  el.querySelector('[data-k="last"]').setAttribute('autocomplete', 'family-name');
  carTag(el, car);
  el.querySelector('.racer-remove').addEventListener('click', () => removeRacer(row));
  if (animate && !reduced()) el.classList.add('is-new');
  rows.push(row);
  $('racers').append(el);
  chip(row, false);
  renumber();
  if (focus) el.querySelector(data.first ? '[data-k="age"]' : '[data-k="first"]').focus();
  return row;
}

/** A brother or sister from the family on file: shown as its mask and league, never editable. */
function addSibling(sib, { animate = false, car = null } = {}) {
  const el = /** @type {HTMLLIElement} */ ($('sib-tpl').content.firstElementChild.cloneNode(true));
  const row = { el, car, sib };
  const l = season.leagues.find((x) => x.id === sib.league);
  el.querySelector('.chip').textContent = l ? `${l.name} league · ${l.clubs}` : '';
  el.querySelector('.chip').dataset.league = sib.league;
  el.querySelector('.sib-name').textContent = sib.mask;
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
    if (edit) $('form-error').textContent = 'To remove your last racer, cancel the sign-up below.';
    return;
  }
  const i = rows.indexOf(row);
  rows.splice(i, 1);
  row.el.remove();
  renumber();
  const next = rows[Math.min(i, rows.length - 1)];
  (next.el.querySelector('[data-k="first"]') || next.el.querySelector('.racer-remove')).focus();
}

// ── brothers and sisters on file ────────────────────────────────────────────

/** Ask about a typed name after a pause in typing (about 800 ms), once per name. */
function lookupSoon(row) {
  clearTimeout(lookupTimer);
  lookupTimer = setTimeout(() => lookupNow(row), 800);
}

async function lookupNow(row) {
  if (match || edit || lookupBusy || !info || !info.open || !rows.includes(row)) return;
  const { first, last } = values(row);
  if (!nameLooksComplete(first, last)) return;
  const pair = `${first.trim().toLowerCase()}|${last.trim().toLowerCase()}`;
  if (asked.has(pair)) return;
  asked.add(pair);
  lookupBusy = true;
  const res = await api('POST', '/v1/grandprix/lookup', { first: first.trim(), last: last.trim(), website: $('website').value });
  lookupBusy = false;
  // A miss, a refusal, a busy network: nothing is shown, the form works as before.
  if (res.status !== 200 || !res.body || !res.body.household || !Array.isArray(res.body.siblings)) return;
  match = { last: String(res.body.last || last.trim()), siblings: res.body.siblings, emails: res.body.emails || [], household: res.body.household };
  $('p-email-opt').hidden = !match.emails.length;
  $('p-email-hint').textContent = match.emails.length ? siblingMailWords(match.emails) : 'Your car numbers and private change link go here.';
  drawSiblings(true);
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
      addSibling({ mask: `${sib.name} ${match.last}`, league: sib.league, pick: sib.pick, sealed: sib.sealed }, { animate: true });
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

function submitLabel() {
  const n = rows.length;
  $('submit').textContent = edit ? 'Save changes' : n > 1 ? `Sign up ${n} racers` : 'Sign up';
}

// ── errors ──────────────────────────────────────────────────────────────────

function clearError(input) {
  input.removeAttribute('aria-invalid');
  if (!document.querySelector('#form [aria-invalid="true"]')) $('form-error').textContent = '';
  const err = document.getElementById(`${input.id}-err`);
  if (err) err.textContent = '';
}

function showErrors(errors) {
  for (const el of document.querySelectorAll('#form [aria-invalid]')) el.removeAttribute('aria-invalid');
  for (const el of document.querySelectorAll('#form .err')) el.textContent = '';
  let first = null;
  for (const [key, words] of Object.entries(errors)) {
    const id = fieldId(key);
    const input = id ? document.getElementById(id) : null;
    if (input && input.tagName !== 'OL') {
      input.setAttribute('aria-invalid', 'true');
      const err = document.getElementById(`${id}-err`);
      if (err) err.textContent = words;
    }
  }
  for (const el of document.querySelectorAll('#form [aria-invalid="true"]')) { first = el; break; }
  const n = Object.keys(errors).length;
  $('form-error').textContent = errors.racers || (n === 1 ? 'Check the highlighted field.' : `Check the ${n} highlighted fields.`);
  if (first) first.focus();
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
    parent: { name: $('p-name').value, phone: $('p-phone').value, email: $('p-email').value },
    build: $('build').checked,
  }, season, { others, emailOptional: Boolean(match && match.emails.length) });
  /** @type {Record<string, string>} */
  const errors = {};
  for (const [k, v] of Object.entries(c.errors)) {
    const m = /^racer\.(\d+)\.(.+)$/.exec(k);
    errors[m ? `racer.${rows.indexOf(typed[Number(m[1])])}.${m[2]}` : k] = v;
  }
  if (!c.ok || !c.record) return { ok: false, errors };
  let t = 0;
  const racers = rows.map((r) => (r.sib ? { sib: r.sib.sealed, league: r.sib.league, mask: r.sib.mask } : c.record.racers[t++]));
  const plain = rows.map((r, i) => (r.sib
    ? { league: r.sib.league, fee: false }
    : { league: gp.leagueFor(racers[i].age, season).id, fee: gp.paysFee(racers[i].age, season) }));
  return { ok: true, errors, record: { ...c.record, racers }, plain };
}

async function submit(e) {
  e.preventDefault();
  if (busy) return;
  $('form-error').textContent = '';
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
    const common = { build: c.record.build, leaders, parent, ...(email ? { mail: { email, key: secrets.key } } : {}) };
    const res = edit
      ? await api('PUT', `/v1/grandprix/signups/${secrets.id}`, { ...common, racers: changeRacers(rows, c.plain) }, secrets.token)
      : await api('POST', '/v1/grandprix/signups', { id: secrets.id, token: secrets.token, website: $('website').value, ...common, racers: c.plain });
    if (res.status !== 200 || !res.body) { $('form-error').textContent = problemWords(res.status, res.body); return; }
    // The family on file gets the confirmation too (with the children's full names: their own address).
    let onFile = null;
    if (match && match.household) {
      const r = await api('POST', '/v1/grandprix/lookup/confirm', {
        id: secrets.id, household: match.household, key: secrets.key,
        picks: rows.filter((x) => x.sib && x.sib.pick).map((x) => x.sib.pick), ...(email ? { skip: email } : {}),
      }, secrets.token);
      onFile = r.status === 200 && r.body ? r.body : null;
    }
    finish(res.body, secrets, c.record, Boolean(edit), onFile);
  } finally {
    busy = false;
    btn.disabled = false;
    submitLabel();
  }
}

function finish(answer, secrets, record, changed, onFile = null) {
  const cars = answer.cars || [];
  lastCars = cars.map((x) => x.n);
  rows.forEach((row, i) => { row.car = cars[i] ? cars[i].n : null; });
  edit = secrets;
  const list = $('cars');
  list.replaceChildren(...cars.map((car, i) => {
    const li = document.createElement('li');
    const small = Object.assign(document.createElement('small'), { textContent: 'CAR' });
    const b = Object.assign(document.createElement('b'), { textContent: `#${car.n}` });
    const league = season.leagues.find((l) => l.id === car.league);
    const r = record.racers[i] || {};
    const span = Object.assign(document.createElement('span'), { textContent: `${r.mask || r.first || ''} · ${league ? league.name : ''}${car.fee ? ` · ${gp.GP_ADULT_FEE}` : ''}` });
    li.append(small, b, span);
    return li;
  }));
  list.setAttribute('aria-label', carsWords(lastCars));
  $('done-script').textContent = changed ? 'Saved' : 'You’re in!';
  $('done-title').textContent = changed ? 'Your changes are saved' : 'See you on race day';
  const typedMail = answer.mailed && answer.mailed !== 'none' ? mailWords(answer.mailed) : '';
  const fileMail = onFile && onFile.mailed === 'sent' && onFile.to?.length ? `We emailed your car numbers, the dates and your private link to ${andWords(onFile.to)}.` : '';
  $('done-mail').textContent = [fileMail, answer.mailed === 'sent' && fileMail ? 'Also sent to the email you typed.' : typedMail].filter(Boolean).join(' ') || mailWords('failed');
  const fees = cars.filter((x) => x.fee).length;
  $('done-fee').hidden = !fees;
  $('done-fee').textContent = fees ? `${fees === 1 ? 'One racer is' : `${fees} racers are`} ${season.feeAge} or older: ${gp.GP_FEE_WORDS}` : '';
  const link = editLink(secrets, `${location.origin}${location.pathname}`);
  $('link').value = link;
  // Always kept on this phone (owner 2026-12-11), so the parent finds the sign-up again here.
  try { localStorage.setItem(LINK_STORE, link); } catch { /* private mode: nothing kept */ }
  showKept();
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

// ── changing a sign-up ──────────────────────────────────────────────────────

async function openEdit(secrets) {
  edit = secrets;
  $('edit-banner').hidden = false;
  $('cancel').hidden = false;
  $('signup-title').textContent = 'Your sign-up';
  $('signup-lede').className = 'lede';
  $('signup-lede').textContent = 'Opening your sign-up…';
  const res = await api('GET', `/v1/grandprix/signups/${secrets.id}`, null, secrets.token);
  const record = res.status === 200 && res.body ? await openAsParent(secrets.key, secrets.id, res.body.parent) : null;
  if (!record) {
    $('signup-lede').textContent = res.status === 200 ? 'This link’s key doesn’t open the sign-up. Check you copied the whole link.' : problemWords(res.status, res.body);
    $('form').hidden = true;
    return;
  }
  if (res.body.season) season = gp.sanitizeSeason(res.body.season);
  fillTokens();
  $('signup-lede').textContent = `${carsWords(res.body.cars.map((x) => x.n))}. ${res.body.open ? '' : 'Sign-ups have closed, so you can change names or cancel but not add a racer.'}`.trim();
  $('dates').hidden = false;
  $('racers').replaceChildren();
  rows = [];
  record.racers.forEach((r, i) => {
    const car = res.body.cars[i]?.n ?? null;
    if (r.sib) addSibling({ mask: r.mask, league: r.league, sealed: r.sib }, { car });
    else addRacer({ first: r.first, last: r.last, age: r.age }, { car });
  });
  $('p-name').value = record.parent.name;
  $('p-phone').value = record.parent.phone;
  $('p-email').value = record.parent.email;
  $('build').checked = Boolean(record.build);
  $('link').value = editLink(secrets, `${location.origin}${location.pathname}`);
  $('forget-edit').hidden = !storedLink();
  if (!res.body.open) $('add').hidden = true;
  $('form').hidden = false;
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
  if (res.status !== 200) { $('form-error').textContent = problemWords(res.status, res.body); return; }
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

function closed(why) {
  const w = closedWords(why, seasonTokens(season, gp).closes);
  $('closed-title').textContent = w.title;
  $('closed-text').textContent = w.text;
  $('closed').hidden = false;
  $('form').hidden = true;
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
  for (const id of ['p-name', 'p-phone', 'p-email']) $(id).addEventListener('input', () => clearError($(id)));
  $('form').addEventListener('submit', submit);
  $('cancel').addEventListener('click', cancelSignup);
  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('link').value); $('copy').textContent = 'Copied'; } catch { $('link').select(); }
  });
  $('forget').addEventListener('click', () => { try { localStorage.removeItem(LINK_STORE); } catch { /* none */ } showKept(); });
  $('forget-edit').addEventListener('click', () => { try { localStorage.removeItem(LINK_STORE); } catch { /* none */ } $('forget-edit').hidden = true; });
  for (const b of document.querySelectorAll('[data-cal]')) b.addEventListener('click', () => downloadIcs(b.getAttribute('data-cal')));

  if (!window.isSecureContext || !window.crypto || !window.crypto.subtle) { $('nocrypto').hidden = false; return; }

  const secrets = parseEditHash(location.hash);
  // The link's secrets leave the address bar at once (they stay in this page's memory).
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  const res = await api('GET', '/v1/grandprix');
  if (res.status === 200 && res.body) {
    info = res.body;
    season = gp.sanitizeSeason(info.season);
    fillTokens();
  }
  if (secrets) { await openEdit(secrets); return; }
  if (!info) { closed('unavailable'); return; }
  if (!info.open) { closed(info.why); return; }
  storedNotice();
  addRacer({});
  $('form').hidden = false;
}

start();
