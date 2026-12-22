// Club email (owner 2026-11-13; site/tools/email/, worker/src/routes.md 10.19): the
// page's pure rules, and what the page must never do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  activityWords, blocksToText, bounceWords, cleanLink, codeFromHash, domToText, hasWords, laterTime, missingPictures, missingWords, secretWords, withoutPictures, inlineHtml, parseMessage, pictureLine, lookChoices, lookStyle, previewHtml, problemWords, richModel, recipientWords, sizeWords, stepRetryable, totalWords,
} from '../tools/email/logic.js';
import { cleanBlocks, linked, renderMail } from '../../worker/src/clubmail.js';
import { existsSync } from 'node:fs';
import { AWANA_STYLE, MAIL_LOOKS, clubStyle } from '../tools/email/mailhtml.js';
import { CLUB_TABLE } from '../../shared/clubs.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'email');
const html = readFileSync(path.join(DIR, 'index.html'), 'utf8');
const app = readFileSync(path.join(DIR, 'app.js'), 'utf8');

test('the typed message becomes paragraphs, a heading, a list and placed pictures', () => {
  const files = [{ name: 'flyer.pdf', inline: false }, { name: 'Boxes.jpg', inline: true }, { name: 'late.png', inline: true }];
  const blocks = parseMessage('# Shoeboxes\n\nBring one Wednesday.\nThanks!\n\n- cars\n- crayons\n\n[picture: boxes.jpg]\nSee you there.\n\n[picture: missing.jpg]', files);
  assert.deepEqual(blocks, [
    { t: 'h', text: 'Shoeboxes' },
    { t: 'p', text: 'Bring one Wednesday.\nThanks!' },
    { t: 'ul', items: ['cars', 'crayons'] },
    { t: 'img', file: 1 },
    { t: 'p', text: 'See you there.' },
    { t: 'p', text: '[picture: missing.jpg]' },
    { t: 'img', file: 2 },   // a picture nobody placed goes at the end
  ]);
  // The Worker keeps every block the page makes (its own cleaning agrees).
  assert.deepEqual(cleanBlocks(blocks, files.length), blocks);
  assert.equal(pictureLine('a.jpg'), '[picture: a.jpg]');
  assert.equal(hasWords(parseMessage('[picture: late.png]', files)), false);
  assert.equal(hasWords(parseMessage('', [])), false);
});

test('a picture the draft lost is asked for again, and Send waits for it', () => {
  const text = 'Pajama night!\n[picture: pajama.jpg]\n\n[picture: here.png]\n\nSee you there.';
  const here = [{ name: 'Here.png', inline: true }];
  assert.deepEqual(missingPictures(text, here), ['pajama.jpg']);
  assert.deepEqual(missingPictures(text, []), ['pajama.jpg', 'here.png']);
  assert.deepEqual(missingPictures('We took a [picture: x] of it', []), []);   // words in a line are only words
  assert.match(missingWords(['pajama.jpg']), /pajama\.jpg\. Add it again or remove it, then send\./);
  assert.equal(withoutPictures(text, ['pajama.jpg']), 'Pajama night!\n\n[picture: here.png]\n\nSee you there.');
  assert.ok(!/picture:/.test(withoutPictures(text)));
  assert.match(app, /const ready = Boolean\([^;]*!missingPictures\(\$\('text'\)\.value, files\)\.length/);
  // Never stored on the device: only the words are (see the storage test below).
  assert.ok(!/indexedDB|caches\.open/.test(app));
});

test('the preview never runs a director\'s markup', () => {
  const out = previewHtml(parseMessage('<img src=x onerror=alert(1)> https://example.org/a.', []), [], { sender: 'Dana <b>', club: 'Sparks' });
  assert.ok(!out.includes('<img'));
  assert.ok(out.includes('&lt;img src=x'));
  assert.ok(out.includes('<a href="https://example.org/a" style="color:#0B5CAD">https://example.org/a</a>.'));
  assert.ok(out.includes('Sent by Dana &lt;b&gt; for Sparks'));
});

test('bold and links: the preview and the real email follow one rule', () => {
  const samples = [
    'Bring **one shoebox** on Wednesday.',
    'Sign up at [the church site](https://example.org/sign-up?a=1&b=2), please.',
    'See https://example.org/list. Or **https://example.org/b**',
    'A [**bold** link](https://example.org/x) and 2 * 3 ** 4 stars',
    '<b>not markup</b> [x](javascript:alert(1)) **<i>**',
    'line one\n**line two**',
  ];
  // One rule: the page's is the Worker's own function (mailhtml.js).
  assert.equal(inlineHtml, linked);
  const real = inlineHtml;
  const bare = (s) => real(s).replaceAll(' style="color:#0B5CAD"', '');
  assert.equal(bare(samples[0]), 'Bring <b>one shoebox</b> on Wednesday.');
  assert.equal(bare(samples[1]), 'Sign up at <a href="https://example.org/sign-up?a=1&amp;b=2">the church site</a>, please.');
  assert.equal(bare(samples[2]), 'See <a href="https://example.org/list">https://example.org/list</a>. Or <b><a href="https://example.org/b">https://example.org/b</a></b>');
  assert.equal(bare(samples[3]), 'A <a href="https://example.org/x"><b>bold</b> link</a> and 2 * 3 ** 4 stars');
  const unsafe = bare(samples[4]);
  assert.ok(!unsafe.includes('<a') && !unsafe.includes('<i>') && unsafe.includes('&lt;b&gt;not markup'));
  assert.equal(bare(samples[5]), 'line one<br><b>line two</b>');
});

test('a sent message comes back as the text that makes it', () => {
  const blocks = [{ t: 'h', text: 'Shoeboxes' }, { t: 'p', text: 'Bring **one**.\nThanks!' }, { t: 'ul', items: ['cars', 'crayons'] }, { t: 'p', text: 'See you there.' }];
  const text = blocksToText([...blocks, { t: 'img', file: 0 }]);
  assert.equal(text, '# Shoeboxes\n\nBring **one**.\nThanks!\n\n- cars\n- crayons\n\nSee you there.');
  assert.deepEqual(parseMessage(text, []), blocks);
  assert.equal(blocksToText(null), '');
  assert.equal(bounceWords(2, 'awana@kvbchurch.org'), '2 came back undelivered (see the awana@kvbchurch.org inbox)');
  assert.equal(bounceWords(0, 'x'), '');
  assert.equal(bounceWords(null, 'x'), '');
});

test('send later takes a time from five minutes to four weeks off', () => {
  const now = new Date(2026, 10, 14, 12, 0).getTime();
  assert.deepEqual(laterTime('2026-11-18T09:00', now), { at: new Date(2026, 10, 18, 9, 0).getTime(), problem: '' });
  assert.match(laterTime('', now).problem, /Pick a day and time/);
  assert.match(laterTime('2026-11-14T12:03', now).problem, /five minutes/);
  assert.match(laterTime('2026-11-13T09:00', now).problem, /five minutes/);
  assert.match(laterTime('2027-02-01T09:00', now).problem, /four weeks/);
});

test('the owner is told when the Microsoft secret is about to end', () => {
  assert.equal(secretWords(null), '');
  assert.equal(secretWords(undefined), '');
  assert.match(secretWords(18), /ends in 18 days\. After that nobody can send\./);
  assert.match(secretWords(1), /ends in 1 day\./);
  assert.match(secretWords(0), /ends today\./);
  assert.match(secretWords(-3), /^Sending has stopped/);
});

test('the emailed link signs a director in: its code is read from the fragment and taken out of the address', () => {
  assert.equal(codeFromHash('#code=abcd-efgh-jkmn'), 'ABCD-EFGH-JKMN');
  assert.equal(codeFromHash('#code=ABCDEFGHJKMN'), 'ABCD-EFGH-JKMN');
  for (const bad of ['', '#', '#code=', '#code=ABCD-EFGH', '#code=ABCD-EFGH-JKMN-PQRS', '#x=ABCD-EFGH-JKMN', '#code=ABCD EFGH JKMN', undefined]) assert.equal(codeFromHash(bad), '', String(bad));
  // The page cleans the address before it signs in, and never stores the code.
  assert.match(app, /codeFromHash\(location\.hash\)[\s\S]{0,120}history\.replaceState\(null, '', location\.pathname \+ location\.search\)/);
});

test('the owner sees who is using the page', () => {
  const now = Date.parse('2026-11-14T18:00:00Z');
  assert.equal(activityWords({ lastLogin: null, lastSent: null }, now), 'Has not signed in yet');
  assert.equal(activityWords({ lastLogin: '2026-11-14T12:00:00Z', lastSent: null }, now), 'Signed in today · has not sent yet');
  assert.equal(activityWords({ lastLogin: '2026-11-13T12:00:00Z', lastSent: '2026-11-04T12:00:00Z' }, now), 'Signed in yesterday · last sent 10 days ago');
  assert.match(activityWords({ lastLogin: '2026-05-01T12:00:00Z', lastSent: '2026-05-01T12:00:00Z' }, now), /^Signed in on May 1, 2026 · last sent on May 1, 2026$/);
});

test('the message box is read back as the same text the Worker has always taken', () => {
  // A stand-in for the browser's elements, shaped as Chrome leaves them after typing and the buttons.
  const T = (s) => ({ nodeType: 3, nodeValue: s });
  const E = (tagName, attrs, ...kids) => ({ nodeType: 1, tagName, childNodes: kids.map((k) => (typeof k === 'string' ? T(k) : k)), getAttribute: (k) => (attrs && k in attrs ? attrs[k] : null) });
  const box = E('div', null,
    'Hi families,',                                             // the first line, before Enter was pressed
    E('div', null, E('br', null)),                              // a blank line
    E('div', null, 'Bring ', E('b', null, 'one box '), 'on Wednesday.'),
    E('div', null, 'The list is ', E('a', { href: 'https://example.org/l' }, 'here'), '. ', E('i', null, 'Thanks!')),
    E('h2', null, 'What to ', E('b', null, 'pack')),
    E('ul', null, E('li', null, 'cars'), E('li', null, E('span', { style: 'color:red' }, 'crayons'), E('br', null)), E('li', null, '')),
    E('div', { 'data-picture': 'Boxes.jpg' }, E('img', { src: 'blob:x' })),
    E('div', null, E('div', null, 'See you'), E('div', null, 'there.')),   // a pasted box inside a box
    E('p', null, E('a', { href: 'https://example.org/x' }, 'https://example.org/x')),
    E('div', null, E('a', { href: 'javascript:alert(1)' }, 'not a link')),
  );
  const text = domToText(box);
  assert.equal(text, [
    'Hi families,', '', 'Bring **one box** on Wednesday.', 'The list is [here](https://example.org/l). Thanks!', '',
    '# What to pack', '', '- cars', '- crayons', '', '[picture: Boxes.jpg]', '', 'See you', 'there.', 'https://example.org/x', '', 'not a link',
  ].join('\n'));
  const files = [{ name: 'Boxes.jpg', inline: true }];
  const blocks = parseMessage(text, files);
  assert.deepEqual(blocks.map((b) => b.t), ['p', 'p', 'h', 'ul', 'img', 'p', 'p']);
  assert.deepEqual(cleanBlocks(blocks, 1), blocks);
  // And what the box is filled with, for a saved draft or a sent email used again.
  assert.deepEqual(richModel(blocks.slice(0, 5)), [
    { line: 'Hi families,' }, { line: '' }, { line: 'Bring **one box** on Wednesday.' }, { line: 'The list is [here](https://example.org/l). Thanks!' },
    { heading: 'What to pack' }, { items: ['cars', 'crayons'] }, { picture: 0 },
  ]);
  assert.equal(domToText(E('div', null)), '');
  assert.equal(cleanLink(' kvbchurch.org/alerts '), 'https://kvbchurch.org/alerts');
  assert.equal(cleanLink('http://example.org'), 'http://example.org');
  for (const bad of ['', 'https://', 'not a link', 'javascript:alert(1)', 'x"y.com', null]) assert.equal(cleanLink(bad), '', String(bad));
});

test('the words for who it goes to, sizes and problems', () => {
  assert.equal(recipientWords({ name: 'Sparks', addresses: 41, kids: 46, kidsWithoutEmail: 3 }), 'Goes to 41 parent addresses for 46 Sparks children. 3 children have no email on file, so their family will not get it.');
  assert.equal(recipientWords({ name: 'Trek', addresses: 1, kids: 1, kidsWithoutEmail: 0 }), 'Goes to 1 parent address for 1 Trek child.');
  assert.equal(recipientWords({ name: 'Puggles', addresses: 0, kids: 2, kidsWithoutEmail: 2 }), 'The registration system has no parent email address for Puggles.');
  assert.equal(recipientWords({ club: 'all', name: 'all clubs', addresses: 120, kids: 140, kidsWithoutEmail: 0 }), 'Goes to 120 parent addresses for 140 children in all clubs.');
  assert.equal(sizeWords(300 * 1024), '300 KB');
  assert.equal(sizeWords(1.5 * 1048576), '1.5 MB');
  assert.deepEqual(totalWords([{ size: 1048576 }, { size: 1048576 }], 18 * 1048576), { total: 2097152, over: false, words: '2.0 MB of 18 MB' });
  assert.equal(totalWords([{ size: 19 * 1048576 }], 18 * 1048576).over, true);
  assert.match(problemWords({ status: 503, body: { reason: 'not-configured' } }), /not set up yet/);
  assert.equal(problemWords({ status: 409, body: { error: 'That email was already sent.' } }), 'That email was already sent.');
  assert.equal(stepRetryable({ status: 0, body: null }), true);
  assert.equal(stepRetryable({ status: 503, body: { reason: 'read-busy' } }), true);
  assert.equal(stepRetryable({ status: 502, body: { reason: 'graph-auth' } }), false);
  assert.equal(stepRetryable({ status: 409, body: { reason: 'sent' } }), false);
});

test('the page is unlisted and loads nothing from another host', () => {
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  const urls = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(urls.length > 3);
  for (const u of urls) assert.ok(u.startsWith('/') || u.startsWith('./'), u);
});

test('the page keeps no code, passphrase or address where it should not', () => {
  // The owner's code and the passphrase live in memory only.
  assert.ok(!/store\.set\([^)]*(?:ownerCode|passphrase|typed)/.test(app));
  assert.ok(!/(?:local|session)Storage\.setItem\([^)]*owner/i.test(app));
  // The only things saved: the director's token and the unsent draft's words.
  const saved = [...app.matchAll(/store\.set\((\w+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(saved)].sort(), ['DRAFT_KEY', 'TOKEN_KEY']);
  // The message box is filled from text the email's own rule escaped, never from raw markup.
  for (const m of app.matchAll(/\.innerHTML = ([^;]+);/g)) assert.match(m[1], /^(?:linked\(|hasWords\(blocks\)\s*\?\s*previewHtml\()/, m[0]);
  // The message is built by the Worker from blocks: the page sends no HTML.
  assert.ok(!/body:\s*\{[^}]*html/.test(app));
  // A send with no answer is never asked for again by the page.
  assert.match(app, /stage === 'unknown'[\s\S]{0,200}running = null/);
});

test('bold never reaches inside a generated link: a ** in an address stays in its href', () => {
  // SITE-BUG-06: the bold rule ran over the <a> tag, so the href became ".../a<b>b".
  assert.equal(
    linked('see https://example.org/a**b now'),
    'see <a href="https://example.org/a**b" style="color:#0B5CAD">https://example.org/a**b</a> now',
  );
  assert.equal(
    linked('[**bold** words](https://example.org/x**y) and **https://example.org/z**'),
    '<a href="https://example.org/x**y" style="color:#0B5CAD"><b>bold</b> words</a> and <b><a href="https://example.org/z" style="color:#0B5CAD">https://example.org/z</a></b>',
  );
});

test('on a phone the words about a send sit with the send buttons, not at the end of the page', () => {
  const bar = html.slice(html.indexOf('<div class="send">\n        <button type="button" id="test">'), html.indexOf('<div class="later">'));
  for (const id of ['test', 'send', 'progress', 'status', 'status-ok']) assert.ok(bar.includes(`id="${id}"`), id);
  // It rises over the page (nothing under it moves), and not at all with reduced motion.
  assert.match(html, /\.say \{ position: absolute; [^}]*bottom: 100%/);
  assert.match(html, /@media \(prefers-reduced-motion: reduce\) \{ \.say\.on \.say-in \{ animation: none; \} \}/);
  // No "OK" while something is going out or counting down.
  assert.match(app, /\$\('status-ok'\)\.hidden = !words \|\| busy \|\| Boolean\(undoTimer\);/);
});

test('a correction never goes over words changed since the check, and can be undone (email and Print)', () => {
  for (const tool of ['email', 'print']) {
    const src = readFileSync(new URL(`../tools/${tool}/app.js`, import.meta.url), 'utf8');
    const use = src.slice(src.indexOf("$('proof-use').addEventListener"), src.indexOf("$('proof-keep').addEventListener"));
    assert.match(use, /\$\('text'\)\.value !== proofFrom\) \{[^}]*since this check\. Check again\.'; return; \}/, tool);
    assert.ok(use.indexOf('proofFrom)') < use.indexOf('proofText;') || use.indexOf('proofFrom)') < use.indexOf('setText(proofText)'), tool);
    assert.match(use, /\$\('proof-undo'\)\.addEventListener/, tool);
    assert.match(readFileSync(new URL(`../tools/${tool}/index.html`, import.meta.url), 'utf8'), /id="proof-undo" hidden>Undo the fixes</);
  }
});

test('sign-out stops a send that is counting down and forgets the message (SITE-BUG-10)', () => {
  const app = readFileSync(new URL('../tools/email/app.js', import.meta.url), 'utf8');
  const out = app.slice(app.indexOf('async function signOut()'), app.indexOf('/** Signed in: who am I'));
  assert.match(out, /\n  stopUndo\(\);\n  running = null; uploadedId = '';\n/);
  assert.match(out, /for \(const f of files\) if \(f\.url\) URL\.revokeObjectURL\(f\.url\);\n  files = \[\];/);
});
