import { describe, expect, it, vi } from 'vitest';
import {
  PICKUP_DEFAULT, PRINT_SERVER, PROBE_TIMEOUT_MS, browserCanReachLaptop, callPrintServer, canReprint, cleanScheduleRows, formToTemplate, healthSummary,
  pickupTicked, printerOptions, probePrintServer, TEMPLATE_FIELDS, templateFields, templateToForm, timeToday, validStartTime, withTemplate,
} from './printServer.js';

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, blob: async () => new Blob(['png']) });
const HEALTH = { status: 'ok', printer: 'Dock', version: '8.3.0', warnings: [{ type: 'a', message: 'Out of labels' }, 'bare string'] };

describe('browserCanReachLaptop', () => {
  const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
  it('says yes to Chrome and Edge, no to Safari, Firefox and phones', () => {
    expect(browserCanReachLaptop({ userAgent: CHROME })).toBe(true);
    expect(browserCanReachLaptop({ userAgent: `${CHROME} Edg/140.0.0.0` })).toBe(true);
    expect(browserCanReachLaptop({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15' })).toBe(false);
    expect(browserCanReachLaptop({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:130.0) Gecko/20100101 Firefox/130.0' })).toBe(false);
    expect(browserCanReachLaptop({ userAgent: CHROME.replace('Windows NT 10.0; Win64; x64', 'Linux; Android 14; Pixel 8') + ' Mobile' })).toBe(false);
    expect(browserCanReachLaptop({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/140.0 Mobile/15E148 Safari/604.1' })).toBe(false);
  });
  it('trusts the browser\'s own brand list when it has one, and says nothing when it knows nothing', () => {
    expect(browserCanReachLaptop({ userAgentData: { brands: [{ brand: 'Chromium' }, { brand: 'Not A Brand' }] } })).toBe(true);
    expect(browserCanReachLaptop({ userAgentData: { brands: [{ brand: 'Brave' }, { brand: 'Chromium' }] } })).toBe(true);
    expect(browserCanReachLaptop({})).toBe(true);
  });
});

describe('probePrintServer', () => {
  it('waits long enough for a person to answer Chrome\'s question about connecting to this computer', () => {
    expect(PROBE_TIMEOUT_MS).toBeGreaterThanOrEqual(10000);
  });

  it('finds the print server on localhost:3456 through /health, with no token', async () => {
    const fetchFn = vi.fn(async () => json(HEALTH));
    const r = await probePrintServer({ fetchFn });
    expect(fetchFn.mock.calls[0][0]).toBe(`${PRINT_SERVER}/health`);
    expect(fetchFn.mock.calls[0][1].headers).toBeUndefined();
    expect(r.found).toBe(true);
    expect(r.health.warnings).toEqual([{ type: 'a', message: 'Out of labels' }]);
  });

  it('says unreachable when nothing answers', async () => {
    const r = await probePrintServer({ fetchFn: async () => { throw new TypeError('Failed to fetch'); } });
    expect(r).toEqual({ found: false, reason: 'unreachable' });
  });

  it('gives up after its short timeout', async () => {
    vi.useFakeTimers();
    const fetchFn = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
    const p = probePrintServer({ fetchFn, timeoutMs: 100 });
    await vi.advanceTimersByTimeAsync(150);
    expect(await p).toEqual({ found: false, reason: 'unreachable' });
    vi.useRealTimers();
  });

  it('does not take another app on that port for the print server', async () => {
    expect((await probePrintServer({ fetchFn: async () => json({ hello: 'world' }) })).reason).toBe('not-ours');
    expect((await probePrintServer({ fetchFn: async () => json({}, 404) })).reason).toBe('not-ours');
    expect((await probePrintServer({ fetchFn: async () => ({ ok: true, json: async () => { throw new Error('html'); } }) })).found).toBe(false);
  });
});

describe('callPrintServer', () => {
  it('sends the token as a bearer header and a JSON body', async () => {
    const fetchFn = vi.fn(async () => json({ ok: true }));
    const r = await callPrintServer('/config', { token: ' abc ', method: 'POST', body: { printerName: 'Dock' }, fetchFn });
    expect(r).toEqual({ ok: true, data: { ok: true } });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(`${PRINT_SERVER}/config`);
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer abc', 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual({ printerName: 'Dock' });
  });

  it('does not call at all without a token', async () => {
    const fetchFn = vi.fn();
    expect((await callPrintServer('/config', { token: '', fetchFn })).reason).toBe('no-token');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('tells the token problems from other refusals', async () => {
    const say = (error, status = 403) => callPrintServer('/config', { token: 't', fetchFn: async () => json({ error }, status) });
    expect((await say('No publish token is set on the print server.')).reason).toBe('no-token-on-server');
    expect((await say('Sign in to the settings page with the church passphrase first (Setup), then try again.')).reason).toBe('no-token-on-server');
    expect((await say('Wrong publish token.')).reason).toBe('wrong-token');
    expect((await say('phonePin cannot be changed from a web page')).reason).toBe('refused');
    const bad = await say('nope', 400);
    expect(bad).toMatchObject({ reason: 'rejected', status: 400, error: 'nope' });
    expect((await callPrintServer('/x', { token: 't', fetchFn: async () => { throw new Error('x'); } })).reason).toBe('unreachable');
  });

  it('names a church-wide key the laptop now takes from the church settings (409 church-managed)', async () => {
    const r = await callPrintServer('/config', { token: 't', method: 'POST', body: { labelFooter: 'x' }, fetchFn: async () => json({ reason: 'church-managed', error: 'This is a church-wide setting now: change it under Printing.' }, 409) });
    expect(r).toMatchObject({ ok: false, reason: 'church-managed', status: 409 });
    expect(r.ok === false && r.error).toMatch(/in Printing/);
  });

  it('returns a blob for a preview', async () => {
    const r = await callPrintServer('/preview', { token: 't', raw: true, fetchFn: async () => json({}) });
    expect(r.ok && r.data instanceof Blob).toBe(true);
  });
});

describe('the pure helpers', () => {
  it('keeps the saved printer in the menu even when Windows is not listing it', () => {
    const list = [{ name: 'A', isWindowsDefault: true }, { name: 'B' }];
    expect(printerOptions(list, 'Gone').map((o) => o.value)).toEqual(['Gone', 'A', 'B']);
    expect(printerOptions(list, 'B')[0]).toEqual({ value: 'A', label: 'A (Windows default)' });
    expect(printerOptions(null, '')).toEqual([]);
  });

  it('reads the pickup default until one is saved', () => {
    expect(pickupTicked(undefined)).toEqual(PICKUP_DEFAULT);
    expect(pickupTicked(['Sparks', 'Nope'])).toEqual(['Sparks']);
    expect(pickupTicked([])).toEqual([]);
  });

  it('turns a template form into overrides only, and back', () => {
    expect(formToTemplate(templateToForm(undefined))).toEqual({});
    const t = { showFooter: false, nameMaxPt: 30 };
    expect(templateToForm(t)).toMatchObject({ showFooter: false, showLastName: true, nameMaxPt: 30 });
    expect(formToTemplate(templateToForm(t))).toEqual(t);
    expect(templateToForm({ nameMaxPt: 99 }).nameMaxPt).toBe(48);
    expect(withTemplate({ spark: { showFooter: false } }, 'spark', {})).toEqual({});
    expect(withTemplate({}, 'default', { showFooter: false })).toEqual({ default: { showFooter: false } });
  });

  it('offers the footer box only for the old name tags', () => {
    expect(templateFields(true)).toEqual(TEMPLATE_FIELDS);
    expect(templateFields(false).map(([k]) => k)).toEqual(TEMPLATE_FIELDS.map(([k]) => k).filter((k) => k !== 'showFooter'));
  });

  it('cleans the schedule the way the server does', () => {
    expect(cleanScheduleRows([{ club: ' Sparks ', startTime: '6:30' }, { club: '', startTime: '7:00' }]))
      .toEqual([{ club: 'Sparks', startTime: '6:30', location: '', room: '' }]);
    expect(validStartTime('6:30')).toBe(true);
    expect(validStartTime('')).toBe(true);
    expect(validStartTime('half past')).toBe(false);
  });

  it('words the laptop status', () => {
    expect(healthSummary({ ...HEALTH, warnings: [] })).toMatchObject({ tone: 'ok', lines: [] });
    const s = healthSummary({ ...HEALTH, warnings: [{ message: 'Out of labels' }], rehearsal: true });
    expect(s.tone).toBe('warn');
    expect(s.headline).toBe('2 things to check');
    expect(s.lines[0]).toMatch(/Rehearsal/);
  });

  it('never says "Everything looks right" on a laptop that is signed out: no tag can come in', () => {
    const out = healthSummary({ ...HEALTH, warnings: [], sync: { signedIn: false } });
    expect(out).toMatchObject({ tone: 'warn', headline: '1 thing to check' });
    expect(out.lines[0]).toMatch(/^This computer is signed out\. Tags from the check-in page cannot come in/);
    expect(healthSummary({ ...HEALTH, warnings: [], sync: { signedIn: true } })).toMatchObject({ tone: 'ok', lines: [] });
  });

  it('offers a reprint only for a check-in label', () => {
    expect(canReprint({ firstName: 'Maya' })).toBe(true);
    expect(canReprint({ firstName: 'Maya', isAward: true })).toBe(false);
    expect(canReprint({ firstName: 'Maya', isLeader: true })).toBe(false);
    expect(canReprint({ firstName: 'Maya', oneOff: true })).toBe(false);
  });
});

describe('the moved tools\' helpers', () => {
  it('turns a typed time into today\'s instant, a whole minute either way', () => {
    const now = new Date(2026, 9, 14, 12, 0, 0);
    const from = new Date(timeToday('6:30', false, now));
    const to = new Date(timeToday('6:45', true, now));
    expect([from.getFullYear(), from.getMonth(), from.getDate(), from.getHours(), from.getMinutes(), from.getSeconds()]).toEqual([2026, 9, 14, 6, 30, 0]);
    expect([to.getHours(), to.getMinutes(), to.getSeconds(), to.getMilliseconds()]).toEqual([6, 45, 59, 999]);
    expect(timeToday('25:00', false, now)).toBeNull();
    expect(timeToday('6:7', false, now)).toBeNull();
    expect(timeToday('soon', true, now)).toBeNull();
    expect(timeToday('', true, now)).toBeNull();
  });
});
