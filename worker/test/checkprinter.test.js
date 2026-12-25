// CHECK THE PRINTER on the desk's line, end to end: the real stations, print queue and routes, and the
// check-in page's own line (site/checkin/desk-transport.js printLabel), with a pretend laptop.
import { describe, expect, it } from 'vitest';
import { printLabel } from '../../site/checkin/desk-transport.js';
import { sealJob } from './helpers.js';
import { NIGHT, rig } from './rig.js';

const LATCH = { state: 'error', detail: 'A label may not have come out' };
const OK = { state: 'ok' };
const OFFLINE = { state: 'offline', detail: 'Windows says it is offline' };
const PAPER = { state: 'paper', detail: 'Out of labels' };
const BUSY = { state: 'busy', detail: 'printing' };

async function desk(ids = ['station-aaaaaaaa']) {
  const t = await rig();
  const laptops = [];
  for (const id of ids) laptops.push(await t.station(id));
  /** The page's memory: whose tag a job was. */
  const names = {};
  const d = {
    t, laptops, names,
    /** A laptop's beat, as its app sends it. */
    beat: (st, printer, more = {}) => st.call('POST', '/v1/print/heartbeat', { ...(printer ? { printer } : {}), ...more }),
    /** A label this laptop took and cannot say came out: its job id. */
    async wentWrong(st, name) {
      const { bundle } = await sealJob(laptops, { name: 'sealed' }, { night: NIGHT });
      const jobId = `reprint:${crypto.randomUUID()}`;
      expect((await t.call('POST', '/v1/print/reprint', { jobId, bundle })).body.ok).toBe(true);
      expect((await st.call('GET', '/v1/print/next?max=10')).body.jobs.map((j) => j.jobId)).toContain(jobId);
      await st.call('POST', '/v1/print/done', { jobId, result: 'already-spooled' });
      if (name) names[jobId] = name;
      return jobId;
    },
    status: async () => (await t.call('GET', '/v1/print/status')).body,
    line: async () => printLabel(await d.status(), t.clock.now(), names),
    text: async () => (await d.line()).text,
    press: async (body = {}) => (await t.call('POST', '/v1/print/looked', body)).body,
    register: (st) => t.call('POST', '/v1/station/register', st.body),
  };
  return d;
}

describe('"I looked at it" holds until the laptop says ok itself', () => {
  it('the laptop registering again every ten minutes does not bring the warning back', async () => {
    const d = await desk();
    const [a] = d.laptops;
    await d.wentWrong(a, 'Ava');
    await d.beat(a, LATCH);
    expect(await d.text()).toBe('Check Ava’s tag');
    await d.press();
    for (let ten = 0; ten < 3; ten++) {
      d.t.clock.tick(10 * 60 * 1000);
      await d.register(a);
      await d.beat(a, LATCH);
      expect((await d.line()).kind).toBe('ok');
    }
    // and not after the Worker started again either
    d.t.restart();
    await d.register(a);
    await d.beat(a, LATCH);
    expect((await d.line()).kind).toBe('ok');
    // once the laptop has said ok, the next label that goes wrong shows again
    await d.beat(a, OK);
    await d.beat(a, LATCH);
    expect((await d.line()).kind).toBe('check');
  });
});

describe('the warning cleared at the laptop (the tray) reaches the desk', () => {
  it('also when the desk had pressed once earlier that evening', async () => {
    const d = await desk();
    const [a] = d.laptops;
    await d.wentWrong(a, 'Ava');
    await d.beat(a, LATCH);
    await d.press();
    await d.beat(a, LATCH);
    await d.wentWrong(a, 'Ben');
    await d.beat(a, LATCH);
    expect(await d.text()).toBe('Check Ben’s tag');
    await d.beat(a, OK);   // the tray click
    expect((await d.line()).kind).toBe('ok');
  });

  it('also when the printer was off, out of labels or printing in between, or its word never got through', async () => {
    for (const between of [[LATCH, OFFLINE], [LATCH, PAPER], [LATCH, BUSY], [OFFLINE], [BUSY], []]) {
      const d = await desk();
      const [a] = d.laptops;
      await d.wentWrong(a, 'Ava');
      for (const word of between) await d.beat(a, word);
      expect((await d.line()).kind).toBe('check');
      expect((await d.status()).checkThePrinter).toHaveLength(1);
      await d.beat(a, OK);
      expect((await d.line()).kind, JSON.stringify(between)).toBe('ok');
    }
  });

  it('a beat that is not ok, or says nothing of the printer, clears nothing', async () => {
    const d = await desk();
    const [a] = d.laptops;
    await d.wentWrong(a, 'Ava');
    for (const word of [undefined, LATCH, BUSY, OFFLINE, LATCH]) await d.beat(a, word);
    expect(await d.text()).toBe('Check Ava’s tag');
  });

  it('with two print laptops, only the labels of the one that was looked at', async () => {
    const d = await desk(['station-aaaaaaaa', 'station-bbbbbbbb']);
    const [a, b] = d.laptops;
    await d.beat(a, OK);
    await d.wentWrong(b, 'Cam');
    await d.beat(b, LATCH);
    await d.press();                       // B was pressed away once earlier: its own word stays hidden
    await d.wentWrong(b, 'Ben');
    await d.wentWrong(a, 'Ava');
    await d.beat(a, LATCH);
    await d.beat(b, LATCH);
    expect(await d.text()).toBe('Check the tags for Ben and Ava');
    await d.beat(a, OK);                   // the tray click on A
    expect(await d.text()).toBe('Check Ben’s tag');
    for (let i = 0; i < 6; i++) { d.t.clock.tick(30000); await d.beat(b, LATCH); await d.beat(a, OK); }
    expect(await d.text()).toBe('Check Ben’s tag');
    await d.beat(b, OK);
    expect((await d.line()).kind).toBe('ok');
  });

  it('a label whose lease ran out before the laptop answered still belongs to that laptop', async () => {
    const d = await desk(['station-aaaaaaaa', 'station-bbbbbbbb']);
    const [a, b] = d.laptops;
    const { bundle } = await sealJob(d.laptops, { name: 'sealed' }, { night: NIGHT });
    const jobId = `reprint:${crypto.randomUUID()}`;
    await d.t.call('POST', '/v1/print/reprint', { jobId, bundle });
    await a.call('GET', '/v1/print/next?max=10');
    d.t.clock.tick(91000);
    await b.call('GET', '/v1/print/next?max=10');   // B holds it now; A had it in the printer all along
    await a.call('POST', '/v1/print/done', { jobId, result: 'already-spooled' });
    d.names[jobId] = 'Ava';
    await d.beat(b, OK);
    expect(await d.text()).toBe('Check Ava’s tag');
    await d.beat(a, OK);
    expect((await d.line()).kind).toBe('ok');
  });
});

describe('a press made before the laptop has said its own word', () => {
  it('holds: the word that comes with the next beat is the same label, already looked at', async () => {
    const d = await desk();
    const [a] = d.laptops;
    await d.beat(a, OK);
    await d.wentWrong(a, 'Ava');
    expect(await d.press()).toEqual({ ok: true, cleared: 1, stations: 1 });
    d.t.clock.tick(20000);
    await d.beat(a, LATCH);
    expect((await d.line()).kind).toBe('ok');
    // cleared at the laptop, a label that goes wrong later shows
    await d.beat(a, OK);
    await d.wentWrong(a, 'Ben');
    await d.beat(a, LATCH);
    expect(await d.text()).toBe('Check Ben’s tag');
  });

  it('holds when the laptop is printing the next label, or its printer is off, at the moment of the press', async () => {
    for (const word of [BUSY, OFFLINE]) {
      const d = await desk();
      const [a] = d.laptops;
      await d.beat(a, LATCH);              // no job to point at: only the laptop's own word
      expect(await d.text()).toBe('Check the printer: a label may not have come out');
      await d.beat(a, word);               // the page still shows the line it drew
      await d.register(a);
      expect(await d.press()).toMatchObject({ cleared: 0, stations: 1 });
      expect((await d.status()).stations[0].printer).toEqual(word);
      await d.beat(a, LATCH);
      expect((await d.line()).kind).toBe('ok');
    }
  });

  it('marks only the laptop the label went wrong on', async () => {
    const d = await desk(['station-aaaaaaaa', 'station-bbbbbbbb']);
    const [a, b] = d.laptops;
    await d.beat(a, OK);
    await d.beat(b, OK);
    await d.wentWrong(a, 'Ava');
    expect(await d.press()).toMatchObject({ cleared: 1, stations: 1 });
    await d.beat(a, LATCH);
    expect((await d.line()).kind).toBe('ok');
    await d.beat(b, LATCH);                // B's own label: nobody has looked at that one
    expect((await d.line()).kind).toBe('check');
  });

  it('the marks are written only when they change', async () => {
    const d = await desk();
    const [a] = d.laptops;
    await d.beat(a, LATCH);
    await d.press();
    await d.beat(a, LATCH);
    let puts = 0;
    const put = d.t.storage.put;
    d.t.storage.put = async (...x) => { if (x[0] === 'stations') puts += 1; return put(...x); };
    for (let i = 0; i < 5; i++) await d.beat(a, LATCH);
    expect(puts).toBe(0);
    await d.beat(a, OK);                   // the marks go: written at once, though the word it shows is ok before and after
    expect(puts).toBe(1);
    d.t.restart();
    await d.beat(a, LATCH);
    expect((await d.line()).kind).toBe('check');
  });
});
