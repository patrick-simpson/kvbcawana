// The kill switch (owner 2026-12-12): TWOTIMTWO_ACCESS = "off" ends every
// TwoTimTwo connection: no credentials, no client, no calendar read.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { credentialsFrom, twoTimTwoOff, isTwoTimTwoUrl } from '../src/twotimtwo.js';
import { SyncCore } from '../src/sync.js';

const CREDS = { TWOTIMTWO_HOST: 'kvbchurch.twotimtwo.com', TWOTIMTWO_USERNAME: 'u', TWOTIMTWO_PASSWORD: 'p' };

class MemStorage {
  constructor() { this.m = new Map(); }
  async get(k) { return typeof k === 'string' ? this.m.get(k) : new Map([...k].map((x) => [x, this.m.get(x)])); }
  async put(k, v) { if (typeof k === 'string') this.m.set(k, v); else for (const [a, b] of Object.entries(k)) this.m.set(a, b); }
  async delete(k) { return this.m.delete(k); }
  async list() { return new Map(this.m); }
  async getAlarm() { return null; }
  async setAlarm() {}
  async deleteAlarm() {}
}

describe('TwoTimTwo access off', () => {
  it('gives no credentials, so nothing can sign in, read or post', () => {
    expect(credentialsFrom(CREDS)).not.toBeNull();
    expect(twoTimTwoOff({ TWOTIMTWO_ACCESS: 'off' })).toBe(true);
    expect(credentialsFrom({ ...CREDS, TWOTIMTWO_ACCESS: 'off' })).toBeNull();
    expect(credentialsFrom({ ...CREDS, TWOTIMTWO_ACCESS: ' OFF ' })).toBeNull();
  });

  it('knows a TwoTimTwo address', () => {
    expect(isTwoTimTwoUrl('https://kvbchurch.twotimtwo.com/calendar/index')).toBe(true);
    expect(isTwoTimTwoUrl('https://example.org/calendar')).toBe(false);
  });

  it('the deployed config is never the old always-on reading: off, or batch (owner 2026-12-12)', () => {
    const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
    expect(toml).toMatch(/^TWOTIMTWO_ACCESS = "(off|batch)"$/m);
    expect(toml).toMatch(/^CLOUD_CHECKIN = "off"$/m);
  });

  it('never fetches the TwoTimTwo calendar page', async () => {
    const asked = [];
    const core = new SyncCore({
      storage: new MemStorage(),
      env: { ...CREDS, TWOTIMTWO_ACCESS: 'off' },
      fetchFn: async (url) => { asked.push(String(url)); return new Response('', { status: 500 }); },
    });
    const res = await core.refreshCalendar();
    expect(asked).toEqual([]);
    expect((await res.json()).off).toBe(true);
  });
});
