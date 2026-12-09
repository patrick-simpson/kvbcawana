import { describe, expect, it } from 'vitest';
import {
  TV_COLLECT_EVERY_MS, TV_PAIR_GIVE_UP_MS, TV_PAIR_TTL_MS, TV_SCREENS, isTvCode, isTvPairId, isTvScreen, tvCodeFrom, tvScreen,
} from './sendToTv.js';

describe('Send to a TV (owner 2026-12-09; docs/SEND-TO-TV.md)', () => {
  it('has the four screens, their words and their paths, frozen', () => {
    expect(TV_SCREENS).toEqual([
      { id: 'lobby', words: 'Lobby TV', path: '/lobby/' },
      { id: 'projector', words: 'Projector', path: '/lobby/countdown' },
      { id: 'classroom', words: 'Downstairs classroom', path: '/classroom/' },
      { id: 'journey', words: 'Journey', path: '/journey/' },
    ]);
    expect(Object.isFrozen(TV_SCREENS)).toBe(true);
    expect(TV_SCREENS.every((s) => Object.isFrozen(s))).toBe(true);
  });

  it('knows a screen by its id only', () => {
    expect(isTvScreen('lobby')).toBe(true);
    expect(isTvScreen('journey')).toBe(true);
    expect(isTvScreen('cast')).toBe(false);
    expect(isTvScreen('Lobby')).toBe(false);
    expect(isTvScreen('toString')).toBe(false);
    expect(isTvScreen(undefined)).toBe(false);
    expect(tvScreen('projector')).toEqual({ id: 'projector', words: 'Projector', path: '/lobby/countdown' });
    expect(tvScreen('presentation')).toBeNull();
    expect(tvScreen(null)).toBeNull();
  });

  it('a code is six digits; a typed one is cleaned of spaces and dashes', () => {
    expect(isTvCode('012345')).toBe(true);
    expect(isTvCode('12345')).toBe(false);
    expect(isTvCode('1234567')).toBe(false);
    expect(isTvCode('12345a')).toBe(false);
    expect(isTvCode(123456)).toBe(false);
    expect(tvCodeFrom(' 123 456 ')).toBe('123456');
    expect(tvCodeFrom('123-456')).toBe('123456');
    expect(tvCodeFrom(123456)).toBe('123456');
    expect(tvCodeFrom('12 34 5')).toBe('');
    expect(tvCodeFrom('abc123')).toBe('');
    expect(tvCodeFrom(null)).toBe('');
  });

  it('a pairing id is 22 url-safe characters (16 random bytes)', () => {
    expect(isTvPairId('AbCdEfGhIjKlMnOpQr_-12')).toBe(true);
    expect(isTvPairId('AbCdEfGhIjKlMnOpQr_-1')).toBe(false);
    expect(isTvPairId('AbCdEfGhIjKlMnOpQr+/12')).toBe(false);
    expect(isTvPairId(42)).toBe(false);
  });

  it('a code lives 10 minutes, the TV asks every 3 s and gives up after 30 minutes', () => {
    expect(TV_PAIR_TTL_MS).toBe(10 * 60 * 1000);
    expect(TV_COLLECT_EVERY_MS).toBe(3000);
    expect(TV_PAIR_GIVE_UP_MS).toBe(30 * 60 * 1000);
  });
});
