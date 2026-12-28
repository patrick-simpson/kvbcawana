import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CUSTOM_NICKNAMES_MAX, NICKNAME_GROUPS, RULE_MIN, acceptedNicknames, cleanNicknames, diminutives, nicknameGroups,
  nicknameVariants, rosterFirstForms,
} from './nicknames.js';
import { join } from 'node:path';
import { DATA_DIR, TARGET, groupsFrom, readGroups, rebuilt } from '../scripts/nicknames/build.mjs';

// shared/nicknames.js: the public dataset (scripts/nicknames/data/), the diminutive rules, the
// family's own nicknames and the collision guard (owner 2026-12-11: "find common nicknames for
// every single name and auto allow those as replacements").

describe('the dataset', () => {
  it('is the generated copy of scripts/nicknames/data (run node scripts/nicknames/build.mjs)', () => {
    const source = readFileSync(TARGET, 'utf8');
    expect(rebuilt(source)).toBe(source);
    expect(NICKNAME_GROUPS.map((g) => [...g])).toEqual(readGroups());
    expect(NICKNAME_GROUPS.length).toBeGreaterThan(1000);
  });

  it('reads the triplets into groups, letters only, both ways', () => {
    expect(groupsFrom('name1,relationship,name2\nkasey,has_nickname,k.c.\nkasey,has_nickname,kc\nann,is_translation_of,ana\nzoe,has_nickname,z'))
      .toEqual([['kasey', 'kc']]);
    expect(nicknameVariants('liz')).toContain('elizabeth');
    expect(nicknameVariants('elizabeth')).toContain('liz');
    expect(nicknameGroups('chris').length).toBeGreaterThan(2);
    expect(nicknameVariants('zebediah').length).toBeGreaterThanOrEqual(1);
  });

  it('keeps the hand-made pairs the dataset lacks (local.csv)', () => {
    expect(nicknameVariants('alexander')).toContain('xander');
    expect(nicknameVariants('madison')).toContain('maddie');
  });

  it('carries its Apache-2.0 license and notice', () => {
    expect(readFileSync(join(DATA_DIR, 'LICENSE'), 'utf8')).toMatch(/Apache License\s+Version 2\.0/);
    expect(readFileSync(join(DATA_DIR, 'NOTICE'), 'utf8')).toMatch(/carltonnorthern\/nickname-and-diminutive-names-lookup/);
  });
});

describe('the diminutive rules', () => {
  it('-ia to -ie, first syllables and their -y/-ie forms, last two syllables', () => {
    expect(diminutives('Sophia')).toEqual(expect.arrayContaining(['sophie', 'soph']));
    expect(diminutives('Madison')).toEqual(expect.arrayContaining(['maddie', 'maddy']));
    expect(diminutives('Alexander')).toEqual(expect.arrayContaining(['alex', 'lex']));
    expect(diminutives('Benjamin')).toEqual(expect.arrayContaining(['ben', 'benny']));
    expect(diminutives('Olivia')).toEqual(expect.arrayContaining(['liv', 'livvy', 'ollie']));
    expect(diminutives('Isabella')).toEqual(expect.arrayContaining(['izzy', 'bella']));
    expect(diminutives('Kaitlyn')).toContain('katie');
    expect(diminutives('Abigail')).toContain('abby');
    expect(diminutives('Thomas')).toEqual(expect.arrayContaining(['tom', 'tommy']));
    expect(diminutives('Kendrick')).toContain('ken');
    expect(diminutives('Daniel')).toContain('danny');
  });

  it('never makes a variant under three letters, nor the name itself', () => {
    for (const g of NICKNAME_GROUPS) {
      for (const v of diminutives(g[0])) { expect(v.length).toBeGreaterThanOrEqual(RULE_MIN); expect(v).not.toBe(g[0]); }
    }
    expect(diminutives('Alexander')).not.toContain('al');
    expect(diminutives('Edward')).not.toContain('ed');
    expect(diminutives('Jo')).toEqual([]);
  });

  it('stays conservative: no other given name, no hard-c or junk stems', () => {
    expect(diminutives('Harper')).not.toContain('harry');
    expect(diminutives('Grace')).toEqual([]);
    expect(diminutives('Abigail')).not.toContain('big');
    expect(diminutives('Isabella')).not.toContain('sab');
    expect(diminutives('Madison')).not.toContain('mad');   // a bare part of the name the dataset does not know
    expect(diminutives('Madison')).not.toContain('madiso');
  });
});

describe('the roster forms', () => {
  it('files a child under the real name, the dataset nicknames, the rules and their own', () => {
    const [f] = rosterFirstForms([{ first: 'Robert', last: 'Stone', custom: ['Bubba', 'b', 'BUBBA'] }]);
    expect(f.get('robert')).toBe(true);
    expect(f.get('bob')).toBe(false);
    expect(f.get('robbie')).toBe(false);
    expect(f.get('bubba')).toBe(false);
    expect(f.has('b')).toBe(false);
    const [s] = rosterFirstForms([{ first: 'Sophia', last: 'Simpkins' }]);
    expect(s.get('sophie')).toBe(false);
  });

  it('the collision guard: never another child\'s real first name with the same last-name prefix', () => {
    const forms = rosterFirstForms([
      { first: 'Madison', last: 'Smith' },
      { first: 'Maddie', last: 'Smithers' },
      { first: 'Sophia', last: 'Jones' },
      { first: 'Sophie', last: 'Black' },
    ]);
    expect(forms[0].has('maddie')).toBe(false);     // Maddie Smithers is real, same "smi"
    expect(forms[0].get('maddy')).toBe(false);
    expect(forms[1].get('maddie')).toBe(true);
    expect(forms[2].get('sophie')).toBe(false);     // Sophie Black: another prefix, so kept
    const custom = rosterFirstForms([{ first: 'Robert', last: 'Stone', custom: ['Sam'] }, { first: 'Sam', last: 'Stoner' }]);
    expect(custom[0].has('sam')).toBe(false);
  });

  it('cleans a family\'s own nicknames', () => {
    expect(cleanNicknames([' Bub-ba ', 'bubba', 'x', 'é', 42, 'Peanut'])).toEqual(['bubba', 'peanut']);
    expect(cleanNicknames(Array.from({ length: 20 }, (_, i) => `nick${'abcdefghijklmnopqrst'[i]}`))).toHaveLength(CUSTOM_NICKNAMES_MAX);
    expect(cleanNicknames('bubba')).toEqual([]);
  });

  it('lists the accepted nicknames for the leaders\' card, the name itself left out', () => {
    const a = acceptedNicknames('Madison');
    expect(a).toContain('maddie');
    expect(a).not.toContain('madison');
    expect(acceptedNicknames('')).toEqual([]);
  });
});
