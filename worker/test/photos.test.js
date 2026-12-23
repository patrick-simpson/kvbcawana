import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Photos, PHOTOS_KEY } from '../src/photos.js';
import { columnOf, noPhotoKids, parseNoPhoto, parseYesRelease, photosAllowed } from '../../shared/photoRelease.js';

const require = createRequire(import.meta.url);
// The name tags' own rule (the print server): the page must never disagree with the tags.
const tags = require('../../printer/print-server/server/eligibility.js');
const clubbers = require('../../printer/print-server/server/clubbers.js');

// Beside the yes: words that take nothing back, and words that do.
const STILL_YES = ['Yes 2026/2027', 'Yes 8/2026', 'Yes 1 Sept 2026', 'Yes Fall 2026', 'Signed by mom 9/1', 'Approved 9/1/2026 by mom', 'Signed & dated 9/1/26', 'Signed on 9/1/26',
  'Yes, form on file', 'Yes/signed', 'Yes - all media', 'Yes, photos ok', 'Yes, full release', 'Yes please', 'On file since 2024', 'Received 2026-09-01T00:00:00', 'Signed 9/1/2026 6:30 PM', '1.0', '1', 'Yes, received by mom'];
const NOT_CLEAR = ['yes 1/0', 'yes 0/1', 'yes 00/00/0000', '1 1/0', '1.05', 'Yes, photos by mom', 'Yes only group photos', 'Yes - all but website', 'Yes to photos, no names', 'Yes until 2025', 'Yes - ask dad',
  '1/2026', '1-2026', '1 Sept', '1 May 2026', '1-Sep-2026', 'Received by mom'];
// Whatever is neither a clear yes nor no answer at all takes the other column's yes away,
// also a refusal in words nobody listed...
const REFUSED = ['mom said no', 'yes (dad says no)', 'Yes for med, no for photo', 'never', 'Absolutely not', 'Mom says never', 'Yes but no Facebook', 'yes to med. Photo: n',
  'Dad objects', 'permission revoked 9/1', 'Mom doesn\u2019t want photos', 'she cannot be photographed', 'please dont', 'Yes w/o photos', 'Yes, no restrictions but never online', 'Definitely no',
  'keep her off the website', 'leave him out of photos', 'please skip photos', 'medical only', 'yes medical only', 'private', 'stop', 'nooo', 'aint allowed', 'Y/N', 'X', '\u274C', 'see mom', 'Signed by Noah', 'Form B'];
// ...and these answer nothing or refuse nothing.
const NOT_REFUSED = ['Yes, no restrictions', 'Yes without restrictions', 'Yes, no problem', 'Yes no meds', 'No meds', 'no known allergies', 'no changes', 'n/a', '-', 'unknown'];
const VALUES = [...STILL_YES, ...NOT_CLEAR, ...REFUSED, ...NOT_REFUSED, '', ' ', 'y', 'Y', 'yes', 'Yes - signed', 'n', 'N', 'no', 'No', 'NO', 'No - see mom', 'N (2026-09-01)', 'nope',
  'Declined', 'denied', 'Not signed', 'not on file', 'opt out', 'Opted-out', 'does not', "don't", 'no photos', 'No pictures',
  'no media', '?', 'n/a', 'NA', 'unknown', 'pending', 'TBD', 'maybe', 'false', '0', '1', 'true', 'ok', 'Signed', 'none',
  'none given', 'withheld', 'refused', 'nein', 'nothing', 'notes on file',
  'on file - declined', 'received - refused', 'Yes/No', 'yes?', 'Yes, no', 'Yes, not online', 'on file - see mom', 'Y/N',
  'Signed 9/1/2026', 'Yes (2026-09-01)', 'received Sept 3, 2026', 'Yes, on file', '1/5/2026'];

describe('the no-photo rule is the name tags\' rule', () => {
  it('reads every value the same as the print server', () => {
    for (const v of VALUES) expect([v, parseNoPhoto(v)]).toEqual([v, tags.parseNoPhoto(v)]);
  });

  it('reads a clear yes the same as the print server', () => {
    for (const v of VALUES) expect([v, parseYesRelease(v)]).toEqual([v, tags.parseYesRelease(v)]);
  });

  it('takes only a clear yes for a yes (a date or another yes word may follow it)', () => {
    for (const v of ['y', 'Yes', 'Yes.', 'Yes - signed', 'Yes, on file', 'Signed 9/1/2026', 'Yes (2026-09-01)', 'received Sept 3, 2026', ...STILL_YES]) {
      expect([v, photosAllowed([v])]).toEqual([v, true]);
    }
    for (const v of ['on file - declined', 'received - refused', 'Yes/No', 'yes?', 'Yes, no', 'Y/N', 'Yes, not online', 'on file - see mom', '1/5/2026', ...NOT_CLEAR]) {
      expect([v, photosAllowed([v])]).toEqual([v, false]);
    }
    // A plain no still wins over a yes in the other column.
    expect(photosAllowed(['y', 'on file - declined'])).toBe(false);
    expect(photosAllowed(['y', 'received - refused'])).toBe(false);
  });

  it('lets nothing but a yes or no answer stand beside a yes', () => {
    for (const v of REFUSED) expect([v, photosAllowed(['Yes', v]), photosAllowed([v, 'y'])]).toEqual([v, false, false]);
    for (const v of NOT_REFUSED) expect([v, photosAllowed(['Yes', v])]).toEqual([v, true]);
  });

  it('decides photos the same as the name tags for every pair of values', () => {
    for (const med of VALUES) {
      for (const photo of ['', 'y', 'no', 'unknown']) {
        expect([med, photo, photosAllowed([photo, med])])
          .toEqual([med, photo, !tags.noPhotoFor({ MedRelease: med, PhotoRelease: photo })]);
      }
    }
  });

  it('finds the release columns the print server finds', () => {
    const headers = ['Med Release?', 'Photo Release?', 'Media Release', 'Photo/Video Release?', 'Photo Release (Y/N)',
      'Medical Release Signed?', 'Photo Permission', 'Leader Notes', 'Notes', 'Club'];
    for (const h of headers) {
      const theirs = clubbers.normalizeHeader(h);
      const want = theirs === 'PhotoRelease' ? 'photo' : theirs === 'MedRelease' ? 'med' : null;
      const ours = columnOf(h);
      expect([h, ours === 'photo' || ours === 'med' ? ours : null]).toEqual([h, want]);
    }
  });
});

const ROSTER = {
  header: ['Clubber ID', 'Inactive', 'First Name', 'Last Name', 'Club', 'Med Release?', 'Notes', 'Photo Release?'],
  rows: [
    ['11', '', 'Ava', 'Stone', 'Trek', 'no', 'peanuts', ''],
    ['12', '', 'Ben', 'Adams', 'Trek', 'y', '', 'No photos please'],
    ['13', '', 'Cal', 'Moss', 'Trek', 'y', '', ''],
    ['14', 'Yes', 'Dee', 'Hart', 'Trek', 'no', '', ''],
    ['15', '', 'Eli', 'Fox', 'Sparks', '?', '', 'N'],
    ['16', '', 'Fay', 'Gray', 'Cubbies', '', '', ''],
  ],
};

describe('the no-photo list', () => {
  it('lists active children without a clear yes (owner 2026-12-16: unknown counts as no), by club then name, nothing else', () => {
    const r = noPhotoKids(ROSTER);
    expect(r.columns).toBe(true);
    expect(r.total).toBe(5);
    expect(r.kids).toEqual([
      { id: '16', first: 'Fay', last: 'Gray', club: 'Cubbies' },
      { id: '15', first: 'Eli', last: 'Fox', club: 'Sparks' },
      { id: '12', first: 'Ben', last: 'Adams', club: 'Trek' },
      { id: '11', first: 'Ava', last: 'Stone', club: 'Trek' },
    ]);
    expect(JSON.stringify(r)).not.toContain('peanuts');
  });

  it('says when the roster has no release column at all, and lists everyone (the tags all carry the camera)', () => {
    const r = noPhotoKids({ header: ['Clubber ID', 'First Name', 'Last Name', 'Club'], rows: [['1', 'A', 'B', 'Trek']] });
    expect(r.columns).toBe(false);
    expect(r.kids.map((k) => k.id)).toEqual(['1']);
  });

  it('keeps it sealed, never in plain text, and opens it again after a restart', async () => {
    const m = new Map();
    const storage = { get: async (k) => m.get(k), put: async (k, v) => { m.set(k, v); }, delete: async (k) => m.delete(k) };
    const p = new Photos({ storage, now: () => 1000, secret: () => 'the-ttt-password' });
    await p.takeRoster(ROSTER, 1000);
    expect(JSON.stringify(m.get(PHOTOS_KEY))).not.toMatch(/Stone|Adams|Trek/);
    const again = new Photos({ storage, now: () => 2000, secret: () => 'the-ttt-password' });
    expect((await again.read())?.kids.map((k) => k.first)).toEqual(['Fay', 'Eli', 'Ben', 'Ava']);
    const wrong = new Photos({ storage, now: () => 2000, secret: () => 'another' });
    expect(await wrong.read()).toBeNull();
  });
});
