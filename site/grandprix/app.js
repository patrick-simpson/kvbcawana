// The Grand Prix sign-up page (awana.kvbchurch.org/grandprix/; docs/GRAND-PRIX-SIGNUP.md).
// Every name, age and contact is sealed HERE, in the parent's browser, before anything is
// sent: the leaders' copy to the Grand Prix public key, the parent's copy to a fresh key that
// lives only in the private link's #fragment. The Worker gets the sealed copies, the leagues,
// the build-day tick, the adults count, and (for the confirmation email only) the address and
// the link. Nothing is stored on the device except, if the parent ticks it, their own link.

import * as gp from './shared/grandPrix.js';
import { editLink, newSignupSecrets, openAsParent, parseEditHash, sealForLeaders, sealForParent } from './shared/grandPrixCrypto.js';
import { LINK_STORE, carsWords, changeRacers, closedWords, fieldId, leagueChip, mailWords, problemWords, seasonTokens, siblingNudge } from './logic.js';

const API = typeof window.gpApiBase === 'string' ? window.gpApiBase : '/api';
const $ = (id) => /** @type {any} */ (document.getElementById(id));
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let season = gp.GP_SEASON_DEFAULT;
/** @type {any} */ let info = null;
/** The link's secrets while changing a sign-up. @type {{ id: string, token: string, key: string } | null} */ let edit = null;
/** @type {{ el: HTMLLIElement, car: number | null }[]} */ let rows = [];
let nudgeDismissed = false;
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
    $('countdown').replaceChildren(Object.assign(document.createElement('p'), { className: 'race-now', textContent: 'Race day is here!' }));
    return false;
  }
  $('cd-days').textContent = String(c.days);
  $('cd-hours').textContent = String(c.hours).padStart(2, '0');
  $('cd-minutes').textContent = String(c.minutes).padStart(2, '0');
  $('cd-seconds').textContent = String(c.seconds).padStart(2, '0');
  return true;
}

// ── racers ──────────────────────────────────────────────────────────────────

const values = (row) => {
  const v = (k) => row.el.querySelector(`[data-k="${k}"]`).value;
  return { first: v('first'), last: v('last'), age: v('age') };
};

function renumber() {
  rows.forEach((row, i) => {
    row.el.querySelector('.racer-n').textContent = String(i + 1);
    for (const k of ['first', 'last', 'age']) {
      const input = row.el.querySelector(`[data-k="${k}"]`);
      const id = `r${i}-${k}`;
      input.id = id;
      input.setAttribute('aria-describedby', `${id}-err`);
      row.el.querySelector(`[data-for="${k}"]`).setAttribute('for', id);
      input.parentElement.querySelector('.err').id = `${id}-err`;
    }
    row.el.querySelector('.racer-remove').setAttribute('aria-label', `Remove racer ${i + 1}`);
    row.el.querySelector('.racer-remove').hidden = rows.length === 1 && !edit;
  });
  $('add').hidden = rows.length >= gp.GP_RACERS_PER_SIGNUP;
  submitLabel();
  updateNudge();
}

function chip(row, animate) {
  const c = leagueChip(values(row).age, season, gp);
  const el = row.el.querySelector('.chip');
  const was = el.dataset.league || '';
  el.textContent = c.text;
  el.className = `chip${c.tone === 'league' ? ' chip--league' : c.tone === 'warn' ? ' chip--warn' : ''}`;
  el.dataset.league = c.league;
  if (animate && c.league && c.league !== was && !reduced()) { void el.offsetWidth; el.classList.add('pop'); }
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
      else updateNudge();
    });
  }
  // A child's last name can fill from the family's; never the parent's own first name.
  el.querySelector('[data-k="last"]').setAttribute('autocomplete', 'family-name');
  if (typeof car === 'number') {
    const tag = el.querySelector('.car-tag');
    tag.hidden = false;
    tag.textContent = `Car #${car}`;
  }
  el.querySelector('.racer-remove').addEventListener('click', () => removeRacer(row));
  if (animate && !reduced()) el.classList.add('is-new');
  rows.push(row);
  $('racers').append(el);
  chip(row, false);
  renumber();
  if (focus) el.querySelector(data.first ? '[data-k="age"]' : '[data-k="first"]').focus();
  return row;
}

function removeRacer(row) {
  if (rows.length === 1) {
    if (edit) { $('form-error').textContent = 'To remove the last racer, cancel the whole sign-up below.'; return; }
    return;
  }
  const i = rows.indexOf(row);
  rows.splice(i, 1);
  row.el.remove();
  renumber();
  const next = rows[Math.min(i, rows.length - 1)];
  next.el.querySelector('[data-k="first"]').focus();
}

function updateNudge() {
  const s = siblingNudge(rows.map(values), gp.GP_RACERS_PER_SIGNUP, nudgeDismissed || Boolean(edit));
  const box = $('nudge');
  if (!s) { box.hidden = true; return; }
  $('nudge-add').textContent = `Add another ${s.last}`;
  $('nudge-add').dataset.last = s.last;
  if (box.hidden) {
    box.hidden = false;
    if (!reduced()) { box.classList.remove('is-new'); void box.offsetWidth; box.classList.add('is-new'); }
  }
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

function readForm() {
  return {
    racers: rows.map(values),
    parent: { name: $('p-name').value, phone: $('p-phone').value, email: $('p-email').value },
    build: $('build').checked,
    adults: $('a-on').checked ? $('a-count').value : '0',
  };
}

async function submit(e) {
  e.preventDefault();
  if (busy) return;
  $('form-error').textContent = '';
  const c = gp.checkSignup(readForm(), season);
  if (!c.ok || !c.record) { showErrors(c.errors); return; }
  if (!info || !info.pub) { $('form-error').textContent = 'Sign-ups aren’t open yet.'; return; }
  busy = true;
  const btn = $('submit');
  btn.disabled = true;
  btn.textContent = edit ? 'Saving…' : 'Signing up…';
  try {
    const secrets = edit || newSignupSecrets();
    const leaders = await sealForLeaders(info.pub, secrets.id, c.record);
    const parent = await sealForParent(secrets.key, secrets.id, c.record);
    if (!leaders || !parent) { $('form-error').textContent = 'Those names are too long to send. Shorten them and try again.'; return; }
    const plain = gp.plainOf(c.record, season);
    const common = { build: plain.build, adults: plain.adults, leaders, parent, mail: { email: c.record.parent.email, key: secrets.key } };
    const res = edit
      ? await api('PUT', `/v1/grandprix/signups/${secrets.id}`, { ...common, racers: changeRacers(rows, plain.racers) }, secrets.token)
      : await api('POST', '/v1/grandprix/signups', { id: secrets.id, token: secrets.token, website: $('website').value, ...common, racers: plain.racers });
    if (res.status !== 200 || !res.body) { $('form-error').textContent = problemWords(res.status, res.body); return; }
    finish(res.body, secrets, c.record, Boolean(edit));
  } finally {
    busy = false;
    btn.disabled = false;
    submitLabel();
  }
}

function finish(answer, secrets, record, changed) {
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
    const span = Object.assign(document.createElement('span'), { textContent: `${record.racers[i]?.first || ''} · ${league ? league.name : ''}` });
    li.append(small, b, span);
    return li;
  }));
  list.setAttribute('aria-label', carsWords(lastCars));
  $('done-script').textContent = changed ? 'Saved!' : 'You’re in!';
  $('done-title').textContent = changed ? 'Your sign-up is updated' : 'See you at the races';
  $('done-mail').textContent = mailWords(answer.mailed);
  const link = editLink(secrets, `${location.origin}${location.pathname}`);
  $('link').value = link;
  if ($('keep').checked) {
    try { localStorage.setItem(LINK_STORE, link); } catch { /* private mode: nothing kept */ }
  }
  showKept();
  $('signup').hidden = true;
  $('done').hidden = false;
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
  $('kept').textContent = kept ? 'Kept on this phone. Only this link is saved, nothing else.' : '';
  $('forget').hidden = !kept;
}

// ── changing a sign-up ──────────────────────────────────────────────────────

async function openEdit(secrets) {
  edit = secrets;
  $('edit-banner').hidden = false;
  $('cancel').hidden = false;
  $('signup-title').replaceChildren(Object.assign(document.createElement('span'), { className: 'blue', textContent: 'Your' }), ' ', Object.assign(document.createElement('span'), { className: 'red', textContent: 'sign-up' }));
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
  $('signup-lede').textContent = `${carsWords(res.body.cars.map((x) => x.n))}. ${res.body.open ? '' : 'Sign-ups have closed: you can change names or cancel, but not add a racer.'}`.trim();
  $('racers').replaceChildren();
  rows = [];
  record.racers.forEach((r, i) => addRacer({ first: r.first, last: r.last, age: r.age }, { car: res.body.cars[i]?.n ?? null }));
  $('p-name').value = record.parent.name;
  $('p-phone').value = record.parent.phone;
  $('p-email').value = record.parent.email;
  $('build').checked = Boolean(record.build);
  if (record.adults > 0) { $('a-on').checked = true; $('a-count').disabled = false; $('a-count').value = String(record.adults); $('adult').open = true; }
  $('keep').checked = Boolean(storedLink());
  if (!res.body.open) $('add').hidden = true;
  $('form').hidden = false;
}

let cancelArmed = 0;
async function cancelSignup() {
  if (!edit || busy) return;
  if (Date.now() - cancelArmed > 4000) {
    cancelArmed = Date.now();
    $('cancel').textContent = 'Tap again to cancel everything';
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
  const cta = $('hero-cta');
  cta.textContent = 'Race-day details';
  cta.setAttribute('href', '#dates');
  const t = document.querySelectorAll('.sticker text');
  if (t.length === 2) { t[0].textContent = why === 'not-set-up' ? 'OPENING' : 'SEE YOU'; t[1].textContent = why === 'not-set-up' ? 'SOON!' : 'THERE!'; }
}

function storedNotice() {
  const link = storedLink();
  if (!link) return;
  const p = document.createElement('p');
  p.className = 'notice';
  const a = Object.assign(document.createElement('a'), { href: link, textContent: 'Open my sign-up' });
  p.append('You signed up on this phone. ', a);
  $('signup-lede').after(p);
}

async function start() {
  // A private link opened on this same page (the kept link, a pasted one): start again with it.
  window.addEventListener('hashchange', () => { if (parseEditHash(location.hash)) location.reload(); });
  fillTokens();
  if (tickCountdown()) {
    const timer = setInterval(() => { if (!tickCountdown()) clearInterval(timer); }, 1000);
  }
  $('a-on').addEventListener('change', () => { $('a-count').disabled = !$('a-on').checked; clearError($('a-count')); });
  $('add').addEventListener('click', () => addRacer({}, { focus: true, animate: true }));
  $('nudge-add').addEventListener('click', () => addRacer({ last: $('nudge-add').dataset.last || '' }, { focus: true, animate: true }));
  $('nudge-no').addEventListener('click', () => { nudgeDismissed = true; updateNudge(); });
  for (const id of ['p-name', 'p-phone', 'p-email']) $(id).addEventListener('input', () => clearError($(id)));
  $('form').addEventListener('submit', submit);
  $('cancel').addEventListener('click', cancelSignup);
  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('link').value); $('copy').textContent = 'Copied'; } catch { $('link').select(); }
  });
  $('forget').addEventListener('click', () => { try { localStorage.removeItem(LINK_STORE); } catch { /* none */ } showKept(); });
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
