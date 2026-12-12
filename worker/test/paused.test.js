// The whole service paused for maintenance (owner 2026-12-12): PAUSED = "on".
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import worker, { servicePaused } from '../src/index.js';

const PAUSED = { PAUSED: 'on' };
const neverStore = { SYNC: { idFromName: () => 'x', get: () => ({ fetch: () => { throw new Error('the store was reached'); } }) } };

describe('the service paused', () => {
  it('reads the switch', () => {
    expect(servicePaused(PAUSED)).toBe(true);
    expect(servicePaused({ PAUSED: ' ON ' })).toBe(true);
    expect(servicePaused({ PAUSED: 'off' })).toBe(false);
    expect(servicePaused({})).toBe(false);
  });

  it('answers 503 without reaching the store, sockets too', async () => {
    for (const path of ['/v1/state', '/v1/desk/roster', '/v1/grandprix/signups', '/v1/live']) {
      const res = await worker.fetch(new Request(`https://x.example${path}`), { ...PAUSED, ...neverStore });
      expect(res.status).toBe(503);
      expect((await res.json()).reason).toBe('paused');
    }
  });

  it('still lets the deploy read its build', async () => {
    let reached = false;
    const env = { ...PAUSED, SYNC: { idFromName: () => 'x', get: () => ({ fetch: async () => { reached = true; return new Response('{}'); } }) } };
    await worker.fetch(new Request('https://x.example/v1/health/build'), env);
    expect(reached).toBe(true);
  });

  it('runs no cron', async () => {
    await worker.scheduled({}, { ...PAUSED, ...neverStore });
  });

  it('is off in the deployed config (reopened 2026-12-12 in batch mode)', () => {
    const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
    expect(toml).toMatch(/^PAUSED = "off"$/m);
  });
});
