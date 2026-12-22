import { describe, expect, it } from 'vitest';
import {
  HELPER_NEURONS_PER_DAY, NameScreen, VISION_MODEL, Wording, imageBytes, pickPhotoEvents, pickProof, pickSuggestions,
  proofMessages, wordingMessages,
} from '../src/wording.js';
import { fixesOf, noNewFact, sameFacts } from '../src/facts.js';

function memory() {
  const m = new Map();
  return { m, get: async (k) => m.get(k), put: async (k, v) => { m.set(k, v); }, delete: async (k) => m.delete(k) };
}
const NOON = Date.parse('2026-12-03T17:00:00Z');
const ROSTER = {
  header: ['Clubber ID', 'Inactive', 'First Name', 'Last Name', 'Club'],
  rows: [['1', '', 'Liam', 'Stone', 'Trek'], ['2', '', 'Grace', 'Adams', 'Sparks'], ['3', 'Yes', 'Oldie', 'Gone', 'Trek']],
};

describe('short texts', () => {
  it('asks for shorter wording over the limit, better wording otherwise, keeping the facts', () => {
    const fit = wordingMessages({ words: 'x', text: 'y'.repeat(150), max: 120, fit: true, context: { title: 'Christmas Concert' } });
    expect(fit[1].content).toMatch(/over the 120-character limit/);
    expect(fit[1].content).toMatch(/The event: Christmas Concert/);
    expect(fit[0].content).toMatch(/Never add a fact/);
    expect(wordingMessages({ words: 'x', text: 'Concert', max: 50, fit: false, context: {} })[1].content).toMatch(/better ways/);
  });

  it('keeps only clean suggestions that fit, never the original, at most three', () => {
    const answer = JSON.stringify({ suggestions: ['A Sunday concert by The Hyssongs.', 'x'.repeat(200), 'Same text', '<b>Join</b> us', 'One', 'Two'] });
    expect(pickSuggestions(answer, { max: 120, text: 'Same text' })).toEqual(['A Sunday concert by The Hyssongs.', 'b Join /b us', 'One']);
    expect(pickSuggestions('Sure! Here:\n1. "First one"\n2. Second one', { max: 50, text: 'x' })).toEqual(['First one', 'Second one']);
    expect(pickSuggestions({ suggestions: ['Parsed already'] }, { max: 50, text: 'x' })).toEqual(['Parsed already']);
  });

  it('serves every kind, the old event fields too, and a page-given limit for Cast words', async () => {
    const seen = [];
    const env = { AI: { run: async (model, input) => { seen.push(input); return { response: { suggestions: ['Short and sweet', 'y'.repeat(300)] } }; } } };
    const w = new Wording({ storage: memory(), env, now: () => NOON });
    const a = await w.suggest({ field: 'blurb', text: 'x'.repeat(130) });
    expect(a.body).toMatchObject({ suggestions: ['Short and sweet'], fit: true, max: 120 });
    expect((await w.suggest({ kind: 'notice', text: 'Pickup at the gym doors tonight' })).body.max).toBe(200);
    expect((await w.suggest({ kind: 'cast-words', text: 'x'.repeat(90), max: 60 })).body).toMatchObject({ max: 60, fit: true });
    expect((await w.suggest({ kind: 'nope', text: 'x' })).body.reason).toBe('bad-field');
  });

  it('keeps the invite email\'s line breaks, going out and coming back; other kinds stay one line (IP-20261209-02)', async () => {
    const seen = [];
    const idea = 'Hi Mark!\n\nHere is your link:\n[LINK]\n\n\n\nSee you <b>Sunday</b>.';
    const env = { AI: { run: async (model, input) => { seen.push(input); return { response: { suggestions: [idea, 'One line'] } }; } } };
    const w = new Wording({ storage: memory(), env, now: () => NOON });
    const body = 'Hi Mark,\n\nHere is your link to get ready:\n[LINK]\n\nSee you then!';
    const r = await w.suggest({ kind: 'invite', text: body });
    expect(seen[0].messages[1].content).toContain(body);
    expect(r.body.suggestions).toEqual(['Hi Mark!\n\nHere is your link:\n[LINK]\n\nSee you b Sunday /b .', 'One line']);
    expect(pickSuggestions({ suggestions: ['a\nb'] }, { max: 50, text: 'x' })).toEqual(['a b']);
    await w.suggest({ kind: 'notice', text: 'Pickup\nat the doors' });
    expect(seen[1].messages[1].content).toMatch(/Text: Pickup at the doors$/);
  });

  it('stops at the day\'s budget, and a new day starts over', async () => {
    const env = { AI: { run: async () => ({ response: { suggestions: ['ok'] } }) } };
    const w = new Wording({ storage: memory(), env, now: () => NOON });
    let n = 0;
    while ((await w.suggest({ kind: 'notice', text: 'Pickup at the gym doors tonight' })).status === 200) { n += 1; if (n > 1000) break; }
    expect(n).toBeGreaterThan(40);
    expect(n).toBeLessThan(1000);
    expect((await w.suggest({ kind: 'notice', text: 'x' })).body.reason).toBe('daily-limit');
    const tomorrow = new Wording({ storage: memory(), env, now: () => NOON + 86400000 });
    expect((await tomorrow.suggest({ kind: 'notice', text: 'x' })).status).toBe(200);
    expect(HELPER_NEURONS_PER_DAY).toBeLessThan(10000);
  });

  it('says plainly when it is not set up or the model fails', async () => {
    expect((await new Wording({ storage: memory(), env: {}, now: () => NOON }).suggest({ field: 'title', text: 'x' })).body.reason).toBe('not-configured');
    const ok = new Wording({ storage: memory(), env: { AI: { run: async () => ({}) } }, now: () => NOON });
    expect((await ok.suggest({ field: 'title', text: '  ' })).body.reason).toBe('no-text');
    const broken = new Wording({ storage: memory(), env: { AI: { run: async () => { throw new Error('down'); } } }, now: () => NOON });
    expect((await broken.suggest({ field: 'title', text: 'x' })).body.reason).toBe('ai-failed');
  });
});

describe('the children\'s-name screen', () => {
  it('keeps only fingerprints, sealed, and spots a first name or a full name', async () => {
    const storage = memory();
    const s = new NameScreen({ storage, secret: () => 'pw' });
    await s.takeRoster(ROSTER);
    expect(JSON.stringify(storage.m.get('wording:names'))).not.toMatch(/Liam|Stone|Grace/);
    expect(await s.mentions('Thanks to Liam for helping.')).toBe(true);
    expect(await s.mentions('Well done, liam stone!')).toBe(true);
    expect(await s.mentions('By God’s grace we meet again.')).toBe(false);
    expect(await s.mentions('Grace before the meal.')).toBe(true);
    // WRK2-SEC-01: a possessive or a hyphenated name is still the child's name.
    expect(await s.mentions("Liam's bag is here.")).toBe(true);
    expect(await s.mentions('Liam’s bag is here.')).toBe(true);
    expect(await s.mentions('Thanks, Liam-John!')).toBe(true);
    expect(await s.mentions('Stone-Liam')).toBe(true);
    expect(await s.mentions('Liam Stone’s turn')).toBe(true);
    expect(await s.mentions('God’s grace; a well-known song')).toBe(false);
    expect(await s.mentions('Oldie came back.')).toBe(false);
    const again = new NameScreen({ storage, secret: () => 'pw' });
    expect(await again.ready()).toBe(true);
    expect(await again.mentions('Liam')).toBe(true);
  });

  it('hashes each distinct word once and a pair only after a first name, so a long text stays cheap (IP-20261209-04)', async () => {
    const s = new NameScreen({ storage: memory(), secret: () => 'pw' });
    await s.takeRoster({ ...ROSTER, rows: [...ROSTER.rows, ['4', '', 'J', 'Doe', 'Trek']] });
    const long = 'Please bring Your Bible and a friend to club on Wednesday night. '.repeat(130).slice(0, 8000);
    expect(long.length).toBe(8000);
    expect(await s.mentions(long)).toBe(false);
    expect(s.digests).toBeLessThanOrEqual(15);
    // About one digest per distinct word, never several per word, even with every word new.
    const distinct = Array.from({ length: 1000 }, (_, i) => `Word${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26) % 26)}x`).join(' ');
    s.digests = 0;
    expect(await s.mentions(distinct)).toBe(false);
    expect(s.digests).toBeLessThanOrEqual(1000 * 1.5);
    // A full name still refuses after a long text, and a one-letter first name too.
    expect(await s.mentions(`${long} Thanks, liam stone.`)).toBe(true);
    expect(await s.mentions('A note from j doe.')).toBe(true);
  });

  it('never sends an email or newsletter that names a child, nor before the roster is read', async () => {
    let calls = 0;
    const env = { AI: { run: async () => { calls += 1; return { response: { text: 'Hello everyone.', changes: [] } }; } } };
    const w = new Wording({ storage: memory(), env, now: () => NOON, secret: () => 'pw' });
    expect((await w.proofread({ text: 'Hello everyone.' }, 'email')).body.reason).toBe('names-unknown');
    await w.names.takeRoster(ROSTER);
    expect((await w.proofread({ text: 'Liam finished his book!' }, 'email')).body.reason).toBe('names-a-child');
    expect((await w.subjects({ text: 'Congrats Liam Stone' })).body.reason).toBe('names-a-child');
    expect(calls).toBe(0);
    expect((await w.proofread({ text: 'Hello everyone.' }, 'letter')).status).toBe(200);
    expect(calls).toBe(1);
  });
});

describe('proofreading', () => {
  it('asks for spelling and grammar only, markers kept', () => {
    const m = proofMessages({ text: '# Hi\n- one', what: 'an email' });
    expect(m[0].content).toMatch(/Fix spelling, grammar and punctuation ONLY/);
    expect(m[0].content).toMatch(/\[picture: name\]/);
  });

  it('takes a correction, but never one that lost or added much', () => {
    const original = 'Please recieve your childs book at the door.';
    expect(pickProof({ text: 'Please receive your child’s book at the door.', changes: ['recieve -> receive'] }, original))
      .toEqual({ text: 'Please receive your child’s book at the door.', changes: ['recieve -> receive', 'childs -> child’s'] });
    expect(pickProof({ text: 'Hi.', changes: ['rewrote'] }, original)).toEqual({ text: original, changes: [] });
    expect(pickProof('not json at all', original)).toEqual({ text: original, changes: [] });
  });
});

describe('the facts of a text', () => {
  const email = 'Pajama night is Wensday, January 6 at 6 PM.\n[picture: pajama.jpg]\nCall (207) 290-0341 or write awana@kvbchurch.org. Sign up: https://kvbchurch.org/Pajama?x=1.';
  const fixed = email.replace('Wensday', 'Wednesday');

  it('lets spelling be put right, a misspelled day too, and the same fact be written another way', () => {
    expect(sameFacts(email, fixed)).toBe(true);
    expect(sameFacts(email, fixed.replace('6 PM', '6:00 p.m.').replace('January 6', 'Jan. 6'))).toBe(true);
    expect(sameFacts('It costs 1000 shares, may be more', 'It costs 1,000 shares; maybe more')).toBe(true);
    expect(sameFacts('Febuary 3 to Tusday', 'February 3 to Tuesday')).toBe(true);
  });

  it('knows when a date, a time, a phone number, a link or a picture line was touched', () => {
    for (const [from, to] of [['January 6', 'January 7'], ['January 6', 'June 6'], ['Wednesday', 'Thursday'], ['6 PM', '6 AM'], ['0341', '0314'],
      ['awana@kvb', 'awanna@kvb'], ['Pajama?x=1', 'Pyjama?x=1'], ['[picture: pajama.jpg]', '[picture: pyjama.jpg]'], ['[picture: pajama.jpg]\n', ''], ['at 6 PM', 'at seven PM'], ['January 6 at 6 PM', '6 January at 7 PM']]) {
      expect(fixed.includes(from), from).toBe(true);
      expect(sameFacts(fixed, fixed.replace(from, to)), `${from} to ${to}`).toBe(false);
    }
  });

  it('lets a link\'s address change its capitals, never its path', () => {
    expect(sameFacts('See Kvbchurch.org/Pajama', 'See kvbchurch.org/Pajama')).toBe(true);
    expect(sameFacts('See HTTPS://KVBChurch.org/Pajama?x=1', 'See https://kvbchurch.org/Pajama?x=1')).toBe(true);
    expect(sameFacts('Write Awana@KVBChurch.org', 'Write awana@kvbchurch.org')).toBe(true);
    expect(sameFacts('See https://kvbchurch.org/Pajama', 'See https://kvbchurch.org/pajama')).toBe(false);
    expect(sameFacts('See kvbchurch.org/a/X', 'See kvbchurch.org/a/Y')).toBe(false);
    expect(sameFacts('See https://kvbchurch.org/p?Id=A', 'See https://kvbchurch.org/p?Id=a')).toBe(false);
  });

  it('lets a day or month name change its capitals, and nothing else about it or the date', () => {
    expect(sameFacts('Club is wed, Jan 6 at 6 PM', 'Club is Wed, Jan 6 at 6 PM')).toBe(true);
    expect(sameFacts('Club is Wed, Jan 6 at 6 PM', 'Club is wed, Jan 6 at 6 PM')).toBe(true);
    expect(sameFacts('Club is on wed night', 'Club is on Wed night')).toBe(true);
    expect(sameFacts('club is on tuesday, january 6', 'Club is on Tuesday, January 6')).toBe(true);
    // A real change next to the capital is still refused.
    expect(sameFacts('Club is wed, Jan 6 at 6 PM', 'Club is Wed, Jan 7 at 6 PM')).toBe(false);
    expect(sameFacts('Club is wed, Jan 6 at 6 PM', 'Club is Wed, Jan 6 at 7 PM')).toBe(false);
    expect(sameFacts('Club is wed, Jan 6', 'Club is Thu, Jan 6')).toBe(false);
    expect(sameFacts('Club is wed, Jan 6', 'Club is Wed, Feb 6')).toBe(false);
    expect(sameFacts('Club is wed at kvbchurch.org', 'Club is Wed at kvbchurch.net')).toBe(false);
    expect(sameFacts('Club is wed', 'Club is Wed, with 5 friends')).toBe(false);
    // A different day is a different day, whatever its capitals.
    expect(sameFacts('club is sat', 'club is Thu')).toBe(false);
  });

  it('another way to say it may drop a number, never change one or bring one in', () => {
    const given = 'Join us Sunday, December 20 at 11 AM for the Hyssongs, two services';
    expect(noNewFact(given, 'The Hyssongs, Sunday at 11')).toBe(true);
    expect(noNewFact(given, '2 services with the Hyssongs on Dec. 20')).toBe(true);
    expect(noNewFact(given, 'The Hyssongs, Sunday at 10')).toBe(false);
    expect(noNewFact(given, 'The Hyssongs this Saturday')).toBe(false);
    expect(noNewFact('A concert', 'A concert at kvbchurch.org')).toBe(false);
  });

  it('lists what changed by comparing the two texts', () => {
    expect(fixesOf('Please recieve it their.', 'Please receive it there.')).toEqual(['recieve -> receive', 'their. -> there.']);
    expect(fixesOf('a b c d', 'a b x c d')).toEqual(['added: x']);
    expect(fixesOf('a b x c d', 'a b c d')).toEqual(['taken out: x']);
    expect(fixesOf('same words', 'same  words')).toEqual([]);
    expect(fixesOf('one two', 'three four')).toEqual(['one two -> three four']);
    const long = Array.from({ length: 1500 }, (_, i) => `w${i % 90}`);
    const other = long.map((w, i) => (i % 25 === 7 ? `${w}x` : w));
    expect(fixesOf(long.join(' '), other.join(' '))).toHaveLength(60);
  });

  it('the check is turned down whole, and says so, when the model touched a fact it did not own up to', async () => {
    const original = 'We recieve the boxes on January 6. Call 290-0341.';
    expect(pickProof({ text: 'We receive the boxes on January 7. Call 290-0341.', changes: ['recieve -> receive'] }, original)).toEqual({ text: original, changes: [], turnedDown: true });
    // What the model forgot to mention is listed all the same.
    expect(pickProof({ text: 'We receive these boxes on January 6. Call 290-0341.', changes: ['recieve -> receive'] }, original).changes).toEqual(['recieve the -> receive these']);
    const env = { AI: { run: async () => ({ response: { suggestions: ['Boxes on January 7', 'Boxes on January 6', 'Boxes are coming'] } }) } };
    const w = new Wording({ storage: memory(), env, now: () => NOON });
    expect((await w.suggest({ kind: 'notice', text: 'The boxes come on January 6' })).body.suggestions).toEqual(['Boxes on January 6', 'Boxes are coming']);
    expect((await w.suggest({ kind: 'notice', text: 'The boxes come', context: { when: 'Wed, January 7' } })).body.suggestions).toEqual(['Boxes on January 7', 'Boxes are coming']);
  });
});

describe('a photo of the sign', () => {
  it('reads the events, real dates only (today or later), nothing cut', () => {
    const answer = JSON.stringify({ events: [
      { date: '2026-12-20', time: '11 AM', title: 'Christmas Concert', where: '', blurb: 'Join us Sunday morning for a concert by The Hyssongs.' },
      { date: '2026-02-30', title: 'Bad date' },
      { date: '2025-12-06', title: 'Last year' },
      { title: '' },
    ] });
    const events = pickPhotoEvents(answer, '2026-12-03');
    expect(events.map((e) => [e.title, e.date])).toEqual([['Christmas Concert', '2026-12-20'], ['Bad date', ''], ['Last year', '']]);
  });

  it('takes a JPEG data URL only, within the size', () => {
    expect(imageBytes('data:image/jpeg;base64,AAEC')).toEqual(new Uint8Array([0, 1, 2]));
    expect(imageBytes('data:text/html;base64,AAEC')).toBeNull();
    expect(imageBytes('nonsense')).toBeNull();
  });

  it('sends the license "agree" once, then the photo as bytes to the vision model', async () => {
    const calls = [];
    const env = { AI: { run: async (model, input) => { calls.push({ model, input }); return input.prompt === 'agree' ? { response: 'ok' } : { response: '{"events":[{"date":"2026-12-24","time":"6 PM","title":"Christmas Eve","where":"","blurb":"Our service."}]}' }; } } };
    const w = new Wording({ storage: memory(), env, now: () => NOON });
    const r = await w.fromPhoto({ image: 'data:image/jpeg;base64,AAEC' });
    expect(r.body.events).toEqual([{ date: '2026-12-24', time: '6 PM', title: 'Christmas Eve', where: '', blurb: 'Our service.' }]);
    expect(calls.map((c) => [c.model, c.input.prompt === 'agree'])).toEqual([[VISION_MODEL, true], [VISION_MODEL, false]]);
    expect(calls[1].input.image).toEqual([0, 1, 2]);
    await w.fromPhoto({ image: 'data:image/jpeg;base64,AAEC' });
    expect(calls.filter((c) => c.input.prompt === 'agree')).toHaveLength(1);
  });

  it('charges the license "agree" to the day\'s budget with the photo, once (IP-20261209-12)', async () => {
    const env = { AI: { run: async (model, input) => (input.prompt === 'agree' ? { response: 'ok' } : { response: '{"events":[]}' }) } };
    const storage = memory();
    const w = new Wording({ storage, env, now: () => NOON });
    const spent = () => storage.m.get('wording:day')?.neurons ?? w.day.data.neurons;
    await w.fromPhoto({ image: 'data:image/jpeg;base64,AAEC' });
    const first = spent();
    await w.fromPhoto({ image: 'data:image/jpeg;base64,AAEC' });
    const second = spent() - first;
    expect(first).toBeGreaterThan(second);
    const agreeCalls = [];
    const w2 = new Wording({ storage: memory(), env: { AI: { run: async (m, input) => { agreeCalls.push(input); return { response: '{"events":[]}' }; } } }, now: () => NOON });
    await w2.fromPhoto({ image: 'data:image/jpeg;base64,AAEC' });
    expect(agreeCalls[0]).toMatchObject({ prompt: 'agree' });
    expect(agreeCalls[0].max_tokens).toBeGreaterThan(0);
    expect(agreeCalls[0].max_tokens).toBeLessThanOrEqual(32);
  });
});

describe('the photo route', () => {
  it('reads a full-size photo, not just BODY_MAX (a real phone photo was refused "too big")', async () => {
    const { mountWording, PHOTO_BODY_MAX, PHOTO_BYTES_MAX } = await import('../src/wording.js');
    const { BODY_MAX } = await import('../src/sync.js');
    const routes = [];
    mountWording({ add: (method, path, auth, fn) => routes.push({ method, path, fn }) }, { wording: { fromPhoto: async () => ({ status: 200, body: { events: [], left: '' } }) } });
    const route = routes.find((r) => r.path === '/v1/church-events/from-photo');
    // The largest photo the page sends, as the JSON it posts.
    const bodyBytes = JSON.stringify({ image: 'data:image/jpeg;base64,' + 'A'.repeat(Math.ceil(PHOTO_BYTES_MAX / 3) * 4) }).length;
    expect(bodyBytes).toBeGreaterThan(BODY_MAX);
    let asked = 0;
    await route.fn({ body: async (max = BODY_MAX) => { asked = max; return {}; } });
    expect(asked).toBe(PHOTO_BODY_MAX);
    expect(PHOTO_BODY_MAX).toBeGreaterThanOrEqual(bodyBytes);
  });
});
