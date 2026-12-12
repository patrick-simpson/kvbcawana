import { describe, expect, it } from 'vitest';
import { createHistoryKey, keyRing, rewrapPrivateKey, unwrapPrivateKey } from './cloud-crypto.js';
import { GP_CT_B64, GP_PAD, isLeadersWire, isParentWire } from './grandPrix.js';
import {
  createGrandPrixKey, editLink, newSignupSecrets, openAsLeaders, openAsParent, openGrandPrixKey, parseEditHash, sealForLeaders,
  sealForParent, tokenHash,
} from './grandPrixCrypto.js';

// The Grand Prix sign-up's two sealed copies (docs/GRAND-PRIX-SIGNUP.md).
const RECORD = { v: 1, racers: [{ first: 'Ada', last: 'Lovelace', league: 'junior', pays: false }], parent: { name: 'Pat', email: 'pat@example.org' }, build: true };

async function historyWith(pass) {
  const h = await createHistoryKey(pass);
  return { h, ring: await keyRing(/** @type {CryptoKey} */ (await unwrapPrivateKey(h.wrapped, pass, h.pub)), h.pub) };
}

describe('Grand Prix crypto', () => {
  it('the link carries id, token and key in the fragment, and reads back', () => {
    const s = newSignupSecrets();
    expect(s.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(s.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(s.key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const link = editLink(s);
    expect(link).toBe(`https://awana.kvbchurch.org/grandprix/#edit=${s.id}.${s.token}.${s.key}`);
    expect(parseEditHash(new URL(link).hash)).toEqual(s);
    expect(parseEditHash('#edit=a.b.c')).toBeNull();
    expect(parseEditHash('')).toBeNull();
  });

  it('the parent copy opens with its key only, for its id only', async () => {
    const s = newSignupSecrets();
    const w = await sealForParent(s.key, s.id, RECORD);
    expect(isParentWire(w)).toBe(true);
    expect(/** @type {any} */ (w).ct.length).toBe(GP_CT_B64);
    expect(await openAsParent(s.key, s.id, w)).toEqual(RECORD);
    expect(await openAsParent(newSignupSecrets().key, s.id, w)).toBeNull();
    expect(await openAsParent(s.key, newSignupSecrets().id, w)).toBeNull();
    expect(await sealForParent(s.key, s.id, { big: 'x'.repeat(GP_PAD) })).toBeNull();   // over the pad: refused, not cut
  });

  it('the leaders’ copy opens only with the Grand Prix key, itself opened with the history key', async () => {
    const { h, ring } = await historyWith('kennebec');
    const key = await createGrandPrixKey(h.pub, ring);
    expect(key.sealed.kind).toBe('grandprix-key');
    expect(JSON.stringify(key)).not.toContain('"d"');   // no private JWK in the clear
    const gp = await openGrandPrixKey(ring, key);
    expect(gp?.kid).toBe(key.kid);
    const s = newSignupSecrets();
    const w = await sealForLeaders(key.pub, s.id, RECORD);
    expect(isLeadersWire(w)).toBe(true);
    expect(await openAsLeaders(/** @type {any} */ (gp), s.id, w)).toEqual(RECORD);
    expect(await openAsLeaders(/** @type {any} */ (gp), newSignupSecrets().id, w)).toBeNull();
    // Another history key cannot open the Grand Prix key.
    const other = await historyWith('another word');
    expect(await openGrandPrixKey(other.ring, key)).toBeNull();
    // A key whose public half was swapped does not open.
    const swapped = await createGrandPrixKey(h.pub, ring);
    expect(await openGrandPrixKey(ring, { ...key, pub: swapped.pub, kid: swapped.kid })).toBeNull();
  });

  it('a passphrase change keeps the sign-ups readable (the history key is re-wrapped, the Grand Prix key rides along)', async () => {
    const { h, ring } = await historyWith('kennebec');
    const key = await createGrandPrixKey(h.pub, ring);
    const s = newSignupSecrets();
    const w = await sealForLeaders(key.pub, s.id, RECORD);
    const next = await rewrapPrivateKey(h.wrapped, 'kennebec', 'new word', h.pub);
    expect(next).not.toBeNull();
    expect(await unwrapPrivateKey(next, 'kennebec', h.pub)).toBeNull();
    const ring2 = await keyRing(/** @type {CryptoKey} */ (await unwrapPrivateKey(next, 'new word', h.pub)), h.pub);
    const gp = await openGrandPrixKey(ring2, key);
    expect(await openAsLeaders(/** @type {any} */ (gp), s.id, w)).toEqual(RECORD);
  });

  it('the token hash is SHA-256 hex', async () => {
    expect(await tokenHash('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
