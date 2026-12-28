// The Grand Prix sign-up page and its questions (owner 2026-12-11; docs/GRAND-PRIX-SIGNUP.md):
// the page's pure helpers, the FAQ's data (facts only; drafts never published), the built pages
// (no inline script, nothing from another host, their own strict policy), the redirect and /links.
// The browser flows (two phones, edit, cancel, 360 px, every question opening) are
// lobby/e2e/grandprix.spec.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as gp from '../../shared/grandPrix.js';
import {
  LINK_STORE, carsWords, changeRacers, checkWords, closedWords, fieldId, keepTimes, mailWords, problemWords, seasonTokens, andWords, siblingLast, siblingMailWords, siblingQuestion, siblingWords, siblingsToOffer,
} from '../grandprix/logic.js';
import { FAQ, publishedFaq, wordsHtml } from '../grandprix/content.mjs';
import { faqPage, signupPage, tearPath } from '../grandprix/render.mjs';
import { PAGE_REDIRECTS } from '../lib/redirects.js';
import { publicPagePolicy } from '../lib/securityHeaders.js';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const S = gp.GP_SEASON_DEFAULT;
const T = seasonTokens(S, gp);
const read = (p) => readFileSync(path.join(SITE, p), 'utf8');

test('the season words fill every token the pages use', () => {
  assert.equal(T.raceDay, 'Saturday, March 20');
  assert.equal(T.closes, 'Sat, Feb 27 at 4 PM');
  assert.equal(T.closesWhy, ', at the end of build day');
  assert.equal(T.adultAges, '14 and up');
  assert.equal(T.feeAge, '19');
  assert.equal(T.buildHours, '2 to 4 PM');
  assert.equal(T.checkInBy, '1:50 PM');
  assert.equal(T.juniorAges, '2-7');
  assert.equal(T.seniorAges, '8-13');
  assert.equal(T.fee, '$5');
  assert.match(T.buildSafety, /^Build day is led by parents\./);
  // Owner 2026-12-27 ("way too much text"): the safety words are the FAQ's, not the sign-up page's.
  assert.ok(!read('grandprix/index.html').includes('buildSafety'));
  assert.ok(FAQ.find((f) => f.id === 'build-day').a.includes('{buildSafety}'));
  const html = read('grandprix/index.html');
  for (const m of html.matchAll(/data-gp="(\w+)"/g)) assert.ok(m[1] in T, `token ${m[1]}`);
});

test('the league dropdown and the FAQ list the same four choices', () => {
  assert.equal(T.choice_junior, 'Junior league: Puggles, Cubbies, Sparks (ages 2 to 7)');
  assert.equal(T.choice_senior, 'Senior league: T&T and Trek (ages 8 to 13)');
  assert.equal(T.choice_adult, 'Adult League: Journey students (free)');
  assert.equal(T.choice_adult_pay, 'Adult League: adults 19 and up');
  assert.deepEqual(FAQ.find((f) => f.id === 'leagues').list, ['{choice_junior}', '{choice_senior}', '{choice_adult}', '{choice_adult_pay}']);
  assert.ok(!/data-k="age"/.test(read('grandprix/index.html')), 'no age field');
});

test('brothers and sisters on file: masks only, nothing typed twice, plain words', () => {
  const match = { last: 'Stone', siblings: [
    { name: 'M···n', league: 'junior', pick: 'a'.repeat(22) },
    { name: 'O···r', league: 'senior', pick: 'b'.repeat(22) },
    { name: 'J···', league: null, pick: 'c'.repeat(22) },
  ] };
  // One without a league cannot race; one picked is not offered again; one already typed is hidden.
  assert.deepEqual(siblingsToOffer(match, [], []).map((x) => x.name), ['M···n', 'O···r']);
  assert.deepEqual(siblingsToOffer(match, [], ['a'.repeat(22)]).map((x) => x.name), ['O···r']);
  assert.deepEqual(siblingsToOffer(match, [{ first: 'Madison', last: 'stone' }], []).map((x) => x.name), ['O···r']);
  assert.deepEqual(siblingsToOffer(match, [{ first: 'Madison', last: 'Other' }], []).map((x) => x.name), ['M···n', 'O···r']);
  assert.equal(siblingWords(match.siblings[0], 'Stone', S), 'M···n Stone, Junior league');
  // Owner 2026-12-11: each chip wears the sibling's OWN last name; another family name comes masked.
  const blended = { last: 'Stone', siblings: [{ name: 'T···a', last: 'B···n', league: 'junior', pick: 'd'.repeat(22) }, { name: 'R···h', last: 'Stone', league: 'junior', pick: 'e'.repeat(22) }] };
  assert.equal(siblingWords(blended.siblings[0], 'Stone', S), 'T···a B···n, Junior league');
  assert.equal(siblingWords(blended.siblings[1], 'Stone', S), 'R···h Stone, Junior league');
  assert.equal(siblingLast(blended.siblings[0], 'Stone'), 'B···n');
  assert.equal(siblingLast({ name: 'M···n' }, 'Stone'), 'Stone');   // an older answer: the family's
  assert.deepEqual(siblingsToOffer(blended, [{ first: 'Tessa', last: 'Brown' }], []).map((x) => x.name), ['R···h']);
  assert.deepEqual(siblingsToOffer(blended, [{ first: 'Tessa', last: 'Stone' }], []).map((x) => x.name), ['T···a', 'R···h']);
  assert.equal(siblingQuestion('Stone'), 'More of the Stone family?');
  assert.equal(andWords(['a', 'b', 'c']), 'a, b and c');
  assert.equal(siblingMailWords(['mad···@gmail.com']), 'We’ll email mad···@gmail.com.');
  assert.equal(siblingMailWords([]), '');
});

test('closed, problems and the email in plain words', () => {
  assert.equal(closedWords('not-set-up').title, 'Sign-ups open soon');
  // Said once: the title. The hero's own closing line is gone by then.
  assert.deepEqual(closedWords('deadline'), { title: 'Sign-ups are closed', text: 'The FAQs have the times and rules.' });
  assert.equal(closedWords('full').title, 'Sign-ups are full');
  assert.match(problemWords(0, null), /couldn’t reach/);
  assert.match(problemWords(409, { reason: 'full', left: 1 }), /Only 1 spot is left/);
  assert.match(problemWords(429, { reason: 'busy' }), /hour/);
  // One line about the email, and the private link shown only when none went out (owner 2026-12-27).
  assert.deepEqual(mailWords('sent'), { sent: true, words: 'We emailed your car numbers and a link to make changes.' });
  assert.equal(mailWords('sent', [], 1).words, 'We emailed your car number and a link to make changes.');
  assert.deepEqual(mailWords('off', ['mad···@gmail.com']), { sent: true, words: 'We emailed mad···@gmail.com your car numbers and a link to make changes.' });
  assert.equal(mailWords('sent', ['mad···@gmail.com']).words, 'We emailed you and mad···@gmail.com your car numbers and a link to make changes.');
  assert.deepEqual(mailWords('off'), { sent: false, words: 'We couldn’t send your email. Save this link to make changes.' });
  assert.deepEqual(mailWords('limit'), { sent: false, words: 'We didn’t send another email. Save this link to make changes.' });
  // A change with no email typed (a family on file): not a failure, and no link box. A new sign-up with none is.
  assert.deepEqual(mailWords('none', [], 1, true), { sent: true, words: 'The same link still works for changes.' });
  assert.equal(mailWords('none', [], 1).sent, false);
  assert.equal(mailWords('failed', [], 1, true).sent, false);
  assert.equal(carsWords([4]), 'Car #4');
  assert.equal(carsWords([4, 5, 6]), 'Cars #4, #5 and #6');
  assert.equal(LINK_STORE, 'awanaGrandPrixLink.v1');
});

test('a change names each kept racer’s car and leaves a new one null', () => {
  assert.deepEqual(changeRacers([{ car: 3 }, { car: null }], [{ league: 'junior', fee: false }, { league: 'adult', fee: true }]), [{ league: 'junior', fee: false, car: 3 }, { league: 'adult', fee: true, car: null, was: null }]);
  // A racer whose number is given at check-in: their place before the change.
  assert.deepEqual(changeRacers([{ car: null, at: 1 }], [{ league: 'junior', fee: false }]), [{ league: 'junior', fee: false, car: null, was: 1 }]);
  // A name changed: said, never the name (the printed race sheet has the old one). Not for a new racer or a mask.
  const p = { league: 'junior', fee: false };
  const old = [{ first: 'Zeb', last: 'Racewell' }, { first: 'Jo', last: 'Racewell' }, { sib: {}, mask: 'O···r' }];
  assert.deepEqual(changeRacers([{ car: 4, at: 1 }, { car: 3, at: 0 }, { car: 5, at: 2 }, {}], [p, p, p, p], old, [old[1], { first: 'Zebulon', last: 'Racewell' }, old[2], { first: 'New', last: 'Racewell' }])
    .map((r) => [r.car, r.renamed]), [[4, undefined], [3, true], [5, undefined], [null, undefined]]);
  assert.equal(fieldId('racer.2.league'), 'r2-league');
  assert.equal(fieldId('parent.email'), 'p-email');
});

test('the FAQ: one data file, the owner’s cost answer, facts only, drafts never published', () => {
  const ids = FAQ.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ['who', 'awana', 'cost', 'leagues', 'build-day', 'check-in', 'car-rules', 'race-day', 'adult-league', 'change', 'deadline', 'kit', 'no-build-day', 'contact', 'awards']) {
    assert.ok(publishedFaq().some((f) => f.id === id), `${id} is published`);
  }
  assert.equal(FAQ.find((f) => f.id === 'awards').a[0], 'Yes. We give trophies for 1st, 2nd and 3rd place in speed, and 1st, 2nd and 3rd for design.');
  assert.equal(FAQ.find((f) => f.id === 'kit').a[0], 'Kids’ car kits are free. After registering your child, pick up a kit any club night. Every car is built from the church’s kit.');
  assert.ok(!/@|\(\d{3}\)|\d{3}-\d{4}/.test(FAQ.find((f) => f.id === 'contact').a.join(' ')), 'names only on the page');
  const cost = FAQ.find((f) => f.id === 'cost');
  assert.equal(cost.a[0], 'Racing is free for Awana-aged clubbers and students, Journey included.');
  assert.equal(cost.a[1], 'Adults {feeAge} and up race in the Adult League for {fee}. Pay it at the check-in desk any Wednesday night before the race. We can’t take payments on family race day.');
  assert.match(cost.a[2], /a higher-performance kit for the Adult League. It takes a little longer to arrive than the kids’ kits, so sign up early. The race rules are the same as the kids’./);
  // Never "on family race day" as a time to pay.
  assert.ok(!FAQ.some((f) => [...f.a, ...(f.list || [])].some((t) => /(?:paid|pay)[^.]*on (?:family )?race day/.test(t) && !/can’t take payments on family race day/.test(t))));
  for (const d of FAQ.filter((f) => f.draft)) assert.ok(d.todo && d.todo.length > 10, `${d.id} says what to fill`);
  const page = faqPage(T);
  for (const d of FAQ.filter((f) => f.draft)) assert.ok(!page.includes(`id="${d.id}"`), `${d.id} is not published`);
  for (const f of publishedFaq()) {
    assert.ok(page.includes(`<details class="faq" id="${f.id}">`), f.id);
    assert.equal(page.split(`>${wordsHtml(f.q, T)}<`).length - 1, 1, `${f.id} is listed once`);
  }
  assert.ok(!/TO FILL|TODO|placeholder/i.test(page));
  // Plain words: no slogans, one exclamation mark at most on the FAQ (the help answer's thank-you).
  assert.ok(!/seamless|effortless|dive in|thrilled|exciting journey|Don’t worry/i.test(page));
  assert.ok((page.replace(/<[^>]+>/g, '').match(/!/g) || []).length <= 1, 'one exclamation mark at most');
  assert.throws(() => wordsHtml('{nope}', T), /unknown token/);
  // The one place with the car-weights link (owner 2026-12-11): the FAQ's "How can I help?".
  const help = FAQ.find((f) => f.id === 'help');
  assert.ok(help && !help.draft);
  assert.ok(page.includes('<a href="https://www.amazon.com/dp/B0CB2YD5Y1" target="_blank" rel="noopener noreferrer">Car weights on Amazon</a>'));
  assert.equal(FAQ.filter((f) => JSON.stringify(f).includes('amazon.com')).length, 1);
  for (const f of ['grandprix/index.html', 'grandprix/app.js', 'grandprix/logic.js']) assert.ok(!read(f).includes('amazon'), `${f} has no Amazon link`);
  // Owner 2026-12-11: no privacy question (the sealing and the purge stay as built), no jump list.
  assert.ok(!FAQ.some((f) => f.id === 'privacy'));
  assert.ok(!/class="jump"/.test(page));
  assert.equal(T.purgeDays, String(gp.GP_PURGE_DAYS));
});

test('the built pages: no inline script, no outside file, the drawings put in', () => {
  const html = signupPage(read('grandprix/index.html'), T);
  for (const page of [html, faqPage(T)]) {
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(page), 'no inline script');
    assert.ok(!/\bon[a-z]+=/i.test(page), 'no inline handler');
    assert.ok(!/\bstyle=/i.test(page), 'no style attribute (style-src self)');
    // The one outside link: the FAQ's car weights (a link, never a file the page loads).
    assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(page.replace(/content="[^"]*"/g, '').replace('href="https://www.amazon.com/dp/B0CB2YD5Y1"', '')), 'no outside URL');
  }
  assert.ok(!html.includes('<!--GP:'), 'every placeholder filled');
  assert.ok(html.includes(`<span data-gp="raceDayShort">Sat, Mar 20</span>`));
  assert.match(tearPath(), /^M0,0 L400,0/);
  for (const f of readdirSync(path.join(SITE, 'grandprix')).filter((x) => x.endsWith('.js'))) {
    assert.ok(!/https?:\/\//.test(read(`grandprix/${f}`).replace(/\/\/.*$/gm, '')), `${f} names no outside host`);
  }
});

test('its policy: this site only, no inline anything', () => {
  const p = publicPagePolicy({ origin: 'https://awana.kvbchurch.org' });
  assert.match(p, /default-src 'none'/);
  assert.match(p, /script-src 'self';/);
  assert.match(p, /style-src 'self';/);
  assert.match(p, /connect-src 'self' https:\/\/awana\.kvbchurch\.org;/);
  assert.match(p, /form-action 'none'/);
  assert.ok(!/unsafe/.test(p));
  assert.throws(() => publicPagePolicy({ origin: 'http://x.test' }));
});

test('/grand-prix lands on the page, and /links lists it', () => {
  assert.ok(PAGE_REDIRECTS.some(([from, to]) => from === '/grand-prix' && to === '/grandprix/'));
  const links = read('links/index.html');
  assert.match(links, /href="\/grandprix\/"><b>Grand Prix sign-up<\/b>/);
  assert.match(links, /href="\/grandprix\/faq\/"><b>Grand Prix FAQs<\/b>/);
});

const DIST = path.join(SITE, 'dist');
test('the build: the files, the headers', { skip: !existsSync(path.join(DIST, 'grandprix', 'index.html')) && 'site/dist is not built' }, () => {
  for (const f of ['index.html', 'faq/index.html', 'app.js', 'logic.js', 'faq.js', 'gp.css', 'car.svg', 'fonts/figtree.woff2', 'fonts/caveat-brush-accent.woff2', 'shared/grandPrix.js', 'shared/grandPrixCrypto.js', 'shared/cloud-crypto.js']) {
    assert.ok(existsSync(path.join(DIST, 'grandprix', f)), f);
  }
  const headers = readFileSync(path.join(DIST, '_headers'), 'utf8');
  const at = headers.indexOf('/grandprix/*');
  assert.ok(at > 0);
  const rule = headers.slice(at, headers.indexOf('\n/', at + 1));
  assert.match(rule, /Content-Security-Policy: default-src 'none'; script-src 'self';/);
  assert.match(rule, /Referrer-Policy: no-referrer/);
  assert.match(readFileSync(path.join(DIST, '_redirects'), 'utf8'), /^\/grand-prix \/grandprix\/ 301$/m);
});

test('the $5 is said once on the form, above the button (owner 2026-12-11: "It should say it once")', () => {
  assert.equal(gp.feeWords(0), '');
  assert.equal(gp.feeWords(1), 'Adults are $5. Pay at the check-in desk on a Wednesday before family race day.');
  assert.equal(gp.feeWords(2), '2 adults: $10. Pay at the check-in desk on a Wednesday before family race day.');
  assert.ok(!read('grandprix/index.html').replace(/<!--[\s\S]*?-->/g, '').includes('$5'), 'nowhere else on the page');
});

// Owner 2026-12-27: "it directs people to print off their PDFs that we are going to realistically hand
// them since it's going to the printer". The leaders print the race sheets; no family is sent to one.
test('nothing on the page or the FAQ sends a family to a race sheet, a PDF or a printer', () => {
  const words = (html) => html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(style|script)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ');
  for (const page of [signupPage(read('grandprix/index.html'), T), faqPage(T)]) {
    assert.doesNotMatch(words(page), /race sheet|\bprint|\bPDF|download/i);
  }
  // The leaders' own print job still starts from the page.
  assert.match(read('grandprix/app.js'), /gpPrintJob\(\{/);
});

test('the line above Sign up counts the fields left to fix, then goes', () => {
  assert.deepEqual([5, 2, 1, 0].map(checkWords), ['Check the 5 highlighted fields.', 'Check the 2 highlighted fields.', 'Check the highlighted field.', '']);
});

test('a time never breaks between the hour and AM or PM on the page', () => {
  assert.equal(keepTimes('Sat, Mar 6 at 2 PM'), 'Sat, Mar 6 at 2\u00a0PM');
  assert.equal(keepTimes('9 AM to 1:50 PM'), '9\u00a0AM to 1:50\u00a0PM');
  assert.equal(keepTimes('Awana, 2 PMs'), 'Awana, 2 PMs');
});

// Owner 2026-12-27: no "Family race day", "sharp" or days to go at the top.
test('the top of the page shows only the date, the time and when sign-ups close', () => {
  const hero = signupPage(read('grandprix/index.html'), T).match(/<section class="hero"[\s\S]*?<\/section>/)[0];
  const seen = hero.replace(/<!--[\s\S]*?-->/g, '').replace(/<(\w+) class="sr-only"[^>]*>[^<]*<\/\1>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  assert.equal(seen, 'Sat, Mar 20 at 2 PM Sign-ups close Sat, Feb 27 at 4 PM.');
  assert.match(hero, /<h1 class="sr-only"[^>]*>Awana Grand Prix sign-up<\/h1>/);
  for (const f of ['index.html', 'app.js', 'gp.css', 'render.mjs']) assert.doesNotMatch(read(`grandprix/${f}`), /countdown|sticker|starburst|GP:STAR/i, f);
});

test('the "this wasn\'t me" page has the same torn top', () => {
  const page = signupPage(read('grandprix/not-me/index.html'), T);
  assert.ok(page.includes(`<path d="${tearPath()}"/>`) && !page.includes('<!--GP:'));
  assert.match(read('build.mjs'), /'not-me', 'index\.html'\), signupPage\(/);
});
