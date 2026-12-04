import { describe, expect, it } from 'vitest';
import { Wording, WORDING_PER_DAY, pickSuggestions, wordingMessages } from '../src/wording.js';

function memory() {
  const m = new Map();
  return { m, get: async (k) => m.get(k), put: async (k, v) => { m.set(k, v); }, delete: async (k) => m.delete(k) };
}
const NOON = Date.parse('2026-12-03T17:00:00Z');

describe('wording suggestions', () => {
  it('asks for shorter wording when the text is over its limit, better wording otherwise, keeping the facts', () => {
    const fit = wordingMessages({ field: 'blurb', text: 'x'.repeat(150), max: 120, fit: true, context: { title: 'Christmas Concert' } });
    expect(fit[1].content).toMatch(/over the 120-character limit/);
    expect(fit[1].content).toMatch(/The event: Christmas Concert/);
    expect(fit[0].content).toMatch(/Never add a fact/);
    const better = wordingMessages({ field: 'title', text: 'Concert', max: 50, fit: false, context: {} });
    expect(better[1].content).toMatch(/better ways/);
  });

  it('keeps only clean suggestions that fit, never the original, at most three', () => {
    const answer = JSON.stringify({ suggestions: ['A Sunday concert by The Hyssongs.', 'x'.repeat(200), 'Same text', '<b>Join</b> us', 'One', 'Two'] });
    expect(pickSuggestions(answer, { max: 120, text: 'Same text' })).toEqual(['A Sunday concert by The Hyssongs.', 'b Join /b us', 'One']);
    expect(pickSuggestions('Sure! Here:\n1. "First one"\n2. Second one', { max: 50, text: 'x' })).toEqual(['First one', 'Second one']);
    expect(pickSuggestions({ suggestions: ['Parsed already'] }, { max: 50, text: 'x' })).toEqual(['Parsed already']);
  });

  it('calls Cloudflare AI once, returns what fits, and stops at the daily cap', async () => {
    const calls = [];
    const env = { AI: { run: async (model, input) => { calls.push({ model, input }); return { response: { suggestions: ['Short and sweet', 'y'.repeat(300)] } }; } } };
    const w = new Wording({ storage: memory(), env, now: () => NOON });
    const r = await w.suggest({ field: 'blurb', text: 'x'.repeat(130), context: { title: 'Christmas Eve' } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ suggestions: ['Short and sweet'], fit: true, max: 120, left: WORDING_PER_DAY - 1 });
    expect(calls).toHaveLength(1);
    expect(calls[0].model).toMatch(/^@cf\//);
    for (let i = 1; i < WORDING_PER_DAY; i += 1) await w.suggest({ field: 'title', text: 'Concert' });
    expect((await w.suggest({ field: 'title', text: 'Concert' })).body.reason).toBe('daily-limit');
    const tomorrow = new Wording({ storage: memory(), env, now: () => NOON + 86400000 });
    expect((await tomorrow.suggest({ field: 'title', text: 'Concert' })).status).toBe(200);
  });

  it('says plainly when it is not set up, the field is wrong, or the model fails', async () => {
    expect((await new Wording({ storage: memory(), env: {}, now: () => NOON }).suggest({ field: 'title', text: 'x' })).body.reason).toBe('not-configured');
    const ok = new Wording({ storage: memory(), env: { AI: { run: async () => ({}) } }, now: () => NOON });
    expect((await ok.suggest({ field: 'notes', text: 'x' })).body.reason).toBe('bad-field');
    expect((await ok.suggest({ field: 'title', text: '  ' })).body.reason).toBe('no-text');
    const broken = new Wording({ storage: memory(), env: { AI: { run: async () => { throw new Error('down'); } } }, now: () => NOON });
    expect((await broken.suggest({ field: 'title', text: 'x' })).body.reason).toBe('ai-failed');
  });
});
