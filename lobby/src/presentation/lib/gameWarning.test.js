import { describe, expect, it } from 'vitest';
import {
  FINAL_THIRTY_SECONDS,
  TWO_MINUTE_SECONDS,
  WARNING_LABELS,
  WARNING_STINGER_INTENSITY,
  warningFor,
  warningUntil,
} from './gameWarning.js';

describe('warningFor', () => {
  it('stays quiet with more than two minutes left', () => {
    expect(warningFor(1500)).toBe('none');
    expect(warningFor(121)).toBe('none');
  });

  it('flips to the two-minute heads-up exactly at 120s', () => {
    expect(warningFor(TWO_MINUTE_SECONDS)).toBe('two-minute');
    expect(warningFor(120)).toBe('two-minute');
  });

  it('holds the heads-up down to 31s', () => {
    expect(warningFor(60)).toBe('two-minute');
    expect(warningFor(31)).toBe('two-minute');
  });

  it('flips to the final call exactly at 30s', () => {
    expect(warningFor(FINAL_THIRTY_SECONDS)).toBe('final-thirty');
    expect(warningFor(30)).toBe('final-thirty');
    expect(warningFor(1)).toBe('final-thirty');
  });

  it('goes quiet again once the clock hits zero — the window is over', () => {
    expect(warningFor(0)).toBe('none');
    expect(warningFor(-5)).toBe('none');
  });

  it('never throws on a non-finite clock', () => {
    expect(warningFor(NaN)).toBe('none');
    expect(warningFor(Infinity)).toBe('none');
  });
});

describe('warningUntil', () => {
  const end = new Date('2026-09-02T18:30:00');
  const before = (ms) => warningUntil(end, new Date(end.getTime() - ms));

  it('keeps the final call through the last second, while the clock reads 0:00', () => {
    expect(before(1000)).toBe('final-thirty');
    expect(before(999)).toBe('final-thirty');
    expect(before(1)).toBe('final-thirty');
  });

  it('is quiet from the end itself on', () => {
    expect(before(0)).toBe('none');
    expect(before(-4000)).toBe('none');
  });

  it('is the clock\'s own warning at every other second', () => {
    for (const s of [1500, 121, 120, 31, 30, 2]) {
      expect(before(s * 1000), `${s}s`).toBe(warningFor(s));
      expect(before(s * 1000 + 400), `${s}.4s`).toBe(warningFor(s));
    }
  });
});

describe('warning presentation tables', () => {
  it('labels and chime intensities cover exactly the two warning states', () => {
    expect(Object.keys(WARNING_LABELS).sort()).toEqual(['final-thirty', 'two-minute']);
    expect(Object.keys(WARNING_STINGER_INTENSITY).sort()).toEqual(['final-thirty', 'two-minute']);
    expect(WARNING_LABELS['two-minute']).toBe('WRAP IT UP');
    expect(WARNING_LABELS['final-thirty']).toBe('LINE UP NOW');
  });

  it('names the call, never the time the clock above it already shows', () => {
    // "TWO MINUTES" under 1:45 and "LAST 30 SECONDS" under 0:20 repeated the
    // clock (design review 2026-10-13). No figures, no time words, no shouting
    // punctuation and no dashes.
    for (const label of Object.values(WARNING_LABELS)) {
      expect(label).not.toMatch(/\d|minute|second|[!—–-]/i);
      expect(label).toBe(label.toUpperCase());
    }
  });

  it('reserves the big three-note chime for the final call', () => {
    expect(WARNING_STINGER_INTENSITY['two-minute']).toBe(0.5);
    expect(WARNING_STINGER_INTENSITY['final-thirty']).toBe(1);
  });
});
