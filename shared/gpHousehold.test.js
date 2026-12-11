import { describe, expect, it } from 'vitest';
import { generateKeyPair, importPrivateKey, keyRing } from './cloud-crypto.js';
import {
  GP_EMAIL_MASK_DOMAINS, GP_MASK, ageOn, isSiblingWire, maskEmail, maskFirst, nameKeys, nameLooksComplete, normalizeEmail, normalizeName,
  openSibling, sealSibling,
} from './gpHousehold.js';
import { NICKNAME_GROUPS, nicknameGroups, nicknameVariants } from './nicknames.js';

// The Grand Prix sibling suggestions' shared rules (docs/GRAND-PRIX-HOUSEHOLD-LOOKUP.md).

describe('names', () => {
  it('normalizes accents, case, spaces and punctuation away', () => {
    expect(normalizeName("  O'Brien ")).toBe('obrien');
    expect(normalizeName('Mary Ann')).toBe('maryann');
    expect(normalizeName('Zoë')).toBe('zoe');
    expect(normalizeName('Smith-Jones')).toBe('smithjones');
  });

  it('asks only for a whole first and last name', () => {
    expect(nameLooksComplete('Madison', 'Stone')).toBe(true);
    expect(nameLooksComplete("D'Andre", 'St. James')).toBe(true);
    expect(nameLooksComplete('M', 'Stone')).toBe(false);
    expect(nameLooksComplete('Madison', '')).toBe(false);
    expect(nameLooksComplete('Madison', 'Smith-')).toBe(false);   // still typing
    expect(nameLooksComplete('Mad1son', 'Stone')).toBe(false);
  });

  it('keys a name exactly and under each nickname group, with the last name', () => {
    expect(nameKeys('Liz', 'Stone')).toEqual({ exact: 'x|liz|stone', groups: ['g|elizabeth|stone'] });
    expect(nameKeys('Elizabeth', 'Stone').groups).toEqual(['g|elizabeth|stone']);
    expect(nameKeys('Chris', 'Stone').groups).toEqual(['g|christian|stone', 'g|christina|stone', 'g|christine|stone', 'g|christopher|stone', 'g|kristopher|stone']);
    expect(nameKeys('Zebulon', 'Stone').groups).toEqual([]);
    expect(nameKeys('Madison', 'S')).toBeNull();
  });
});

describe('nicknames', () => {
  it('works both ways for the common pairs', () => {
    for (const [a, b] of [['mike', 'michael'], ['liz', 'elizabeth'], ['beth', 'elizabeth'], ['will', 'william'], ['bill', 'william'], ['katie', 'katherine'],
      ['kate', 'katherine'], ['abby', 'abigail'], ['jake', 'jacob']]) {
      expect(nicknameVariants(a)).toContain(b);
      expect(nicknameVariants(b)).toContain(a);
      expect(nicknameGroups(a).some((g) => nicknameGroups(b).includes(g))).toBe(true);
    }
    expect(nicknameVariants('zebulon')).toEqual(['zebulon']);
  });

  it('holds about two hundred pairs, lower-case letters only, a given name heading each group', () => {
    const pairs = NICKNAME_GROUPS.reduce((n, g) => n + g.length - 1, 0);
    expect(pairs).toBeGreaterThanOrEqual(200);
    for (const g of NICKNAME_GROUPS) for (const n of g) expect(n).toMatch(/^[a-z]+$/);
    expect(new Set(NICKNAME_GROUPS.map((g) => g[0])).size).toBe(NICKNAME_GROUPS.length);
  });
});

describe('masks', () => {
  it('a first name is its first and last letter with three dots, whatever its length', () => {
    expect(maskFirst('Madison')).toBe(`M${GP_MASK}n`);
    expect(maskFirst('Max')).toBe(`M${GP_MASK}x`);
    expect(maskFirst('Bartholomew')).toBe(`B${GP_MASK}w`);
    expect(maskFirst('Jo')).toBe(`J${GP_MASK}`);
    expect(maskFirst('j')).toBe(`J${GP_MASK}`);
    expect(GP_MASK).toBe('···');
  });

  it('an email shows three letters, and the domain only for a common provider', () => {
    expect(maskEmail('Madison.Stone@Gmail.com')).toBe(`mad${GP_MASK}@gmail.com`);
    expect(maskEmail('madison@myfairpoint.net')).toBe(`mad${GP_MASK}@myfairpoint.net`);
    expect(maskEmail('madison@stone-family.org')).toBe(`mad${GP_MASK}@${GP_MASK}`);
    expect(maskEmail('madison@kvbchurch.org')).toBe(`mad${GP_MASK}@${GP_MASK}`);
    expect(maskEmail('abc@gmail.com')).toBe(`a${GP_MASK}@gmail.com`);
    expect(maskEmail('abcd@gmail.com')).toBe(`abc${GP_MASK}@gmail.com`);
    expect(maskEmail('not an email')).toBe('');
    for (const d of GP_EMAIL_MASK_DOMAINS) expect(maskEmail(`someone@${d}`)).toBe(`som${GP_MASK}@${d}`);
    // Never more than the mask: the full local part or an unlisted domain never shows.
    const m = maskEmail('secretperson@private-domain.example');
    expect(m).not.toContain('secretperson');
    expect(m).not.toContain('private');
  });

  it('normalizes an email or refuses it', () => {
    expect(normalizeEmail('  Pat@Example.ORG ')).toBe('pat@example.org');
    expect(normalizeEmail('pat@')).toBe('');
  });
});

describe('age on race day', () => {
  it('reads the export\'s M/D/YYYY and ISO dates, the day before a birthday is a year younger', () => {
    expect(ageOn('3/20/2019', '2027-03-20')).toBe(8);
    expect(ageOn('3/21/2019', '2027-03-20')).toBe(7);
    expect(ageOn('2019-03-20', '2027-03-20')).toBe(8);
    expect(ageOn('2/30/2019', '2027-03-20')).toBeNull();
    expect(ageOn('', '2027-03-20')).toBeNull();
  });
});

describe('the sibling seal', () => {
  it('opens only with the Grand Prix key it was sealed to', async () => {
    const pair = await generateKeyPair();
    const ring = await keyRing(await importPrivateKey(pair.privateJwk), pair.publicKey);
    const wire = await sealSibling(pair.publicKey, { first: 'Oliver', last: 'Stone', age: 10 });
    expect(isSiblingWire(wire)).toBe(true);
    expect(JSON.stringify(wire)).not.toContain('Oliver');
    expect(await openSibling(ring, wire)).toEqual({ first: 'Oliver', last: 'Stone', age: 10 });
    const other = await generateKeyPair();
    const otherRing = await keyRing(await importPrivateKey(other.privateJwk), other.publicKey);
    expect(await openSibling(otherRing, wire)).toBeNull();
    expect(await openSibling(ring, { ...wire, ct: wire.ct.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')) })).toBeNull();
    // Every seal is the same size, whatever the name.
    const long = await sealSibling(pair.publicKey, { first: 'Bartholomew-Alexander', last: 'Featherstonehaugh', age: 7 });
    expect(long.ct.length).toBe(wire.ct.length);
    expect(await sealSibling('not a key', { first: 'A', last: 'B', age: 1 })).toBeNull();
  });
});
