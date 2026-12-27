// CHECK THE PRINTER on the desk's line, end to end: the real stations, print queue and routes, and the
// check-in page's own line (site/checkin/desk-transport.js printLabel), with a pretend laptop.
import { readFileSync } from 'node:fs';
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

describe('a press reaches the laptop too, so nobody is asked again there', () => {
  it('its beats name the jobs that were looked at, and no others, until it says ok', async () => {
    const d = await desk(['station-aaaaaaaa', 'station-bbbbbbbb']);
    const [a, b] = d.laptops;
    const said = async (st, word) => (await d.beat(st, word)).body;
    const ava = await d.wentWrong(a, 'Ava');
    const cam = await d.wentWrong(b, 'Cam');
    expect(await said(a, LATCH)).toEqual({ ok: true });
    await d.press({ jobIds: [ava] });
    const ben = await d.wentWrong(a, 'Ben');     // since then: nobody has looked at that one
    d.t.restart();
    expect(await said(a, LATCH)).toEqual({ ok: true, looked: [ava] });
    expect(await said(a, LATCH)).toEqual({ ok: true, looked: [ava] });   // that answer may have been lost
    expect(await said(b, LATCH)).toEqual({ ok: true });
    await d.press({ jobIds: [ben] });
    expect(await said(a, OFFLINE)).toEqual({ ok: true, looked: [ava, ben] });
    expect(await said(a, OK)).toEqual({ ok: true });                     // it has cleared them
    expect(await said(a, LATCH)).toEqual({ ok: true });
    await d.press();                                                     // the settings page: all of them
    expect(await said(b, LATCH)).toEqual({ ok: true, looked: [cam] });
  });
  it('a beat while a tag prints (with its job id) is answered as before', async () => {
    const d = await desk();
    const [a] = d.laptops;
    const ava = await d.wentWrong(a, 'Ava');
    await d.press({ jobIds: [ava] });
    expect((await d.beat(a, BUSY, { jobId: ava })).body).toEqual({ ok: false, reason: 'done' });
  });
});

describe('a press clears what the line showed, never a label nobody has seen', () => {
  it('Ben’s tag went wrong after the line was drawn: he is asked for next', async () => {
    const d = await desk();
    const [a] = d.laptops;
    const ava = await d.wentWrong(a, 'Ava');
    await d.beat(a, LATCH);
    const drawn = await d.line();
    expect(drawn).toMatchObject({ text: 'Check Ava’s tag', jobIds: [ava] });
    d.t.clock.tick(10000);
    const ben = await d.wentWrong(a, 'Ben');
    expect(await d.press({ jobIds: drawn.jobIds })).toEqual({ ok: true, cleared: 1, stations: 0 });
    expect(await d.text()).toBe('Check Ben’s tag');
    d.t.clock.tick(120000);
    await d.beat(a, LATCH);
    const next = await d.line();
    expect(next).toMatchObject({ text: 'Check Ben’s tag', jobIds: [ben] });
    // the last one: now the laptop's own word goes too, though it is still up there
    expect(await d.press({ jobIds: next.jobIds })).toEqual({ ok: true, cleared: 1, stations: 1 });
    await d.beat(a, LATCH);
    expect((await d.line()).kind).toBe('ok');
  });

  it('a press for a label another desk already cleared changes nothing', async () => {
    const d = await desk();
    const [a] = d.laptops;
    const ava = await d.wentWrong(a, 'Ava');
    await d.press({ jobIds: [ava] });
    await d.wentWrong(a, 'Ben');
    expect(await d.press({ jobIds: [ava] })).toEqual({ ok: true, cleared: 0, stations: 0 });
    expect(await d.text()).toBe('Check Ben’s tag');
  });

  it('an empty list is the laptop’s own word alone, and not while one of its labels is still to be looked at', async () => {
    const d = await desk(['station-aaaaaaaa', 'station-bbbbbbbb']);
    const [a, b] = d.laptops;
    await d.beat(a, LATCH);
    await d.beat(b, LATCH);
    const drawn = await d.line();
    expect(drawn).toMatchObject({ text: 'Check the printer: a label may not have come out', jobIds: [] });
    await d.wentWrong(b, 'Ben');           // since the line was drawn
    expect(await d.press({ jobIds: drawn.jobIds })).toEqual({ ok: true, cleared: 0, stations: 1 });
    expect(await d.text()).toBe('Check Ben’s tag');
    expect((await d.status()).stations.map((s) => s.printer.state)).toEqual(['ok', 'error']);
  });

  it('with two laptops, a press for one laptop’s label leaves the other laptop’s own word up', async () => {
    const d = await desk(['station-aaaaaaaa', 'station-bbbbbbbb']);
    const [a, b] = d.laptops;
    const ava = await d.wentWrong(a, 'Ava');
    await d.beat(a, LATCH);
    await d.beat(b, LATCH);
    expect(await d.press({ jobIds: [ava] })).toMatchObject({ cleared: 1, stations: 1 });
    expect(await d.line()).toMatchObject({ kind: 'check', jobIds: [] });
  });

  it('no list, or no body at all, still means everything: a page from before 13.0.0, and the settings page', async () => {
    for (const body of [{}, undefined]) {
      const d = await desk();
      const [a] = d.laptops;
      await d.wentWrong(a, 'Ava');
      await d.wentWrong(a, 'Ben');
      await d.beat(a, LATCH);
      expect((await d.t.call('POST', '/v1/print/looked', body)).body).toEqual({ ok: true, cleared: 2, stations: 1 });
      await d.beat(a, LATCH);
      expect((await d.line()).kind).toBe('ok');
    }
  });

  it('one job by its id still works, and anything that is not a list of job ids is refused', async () => {
    const d = await desk();
    const [a] = d.laptops;
    const ava = await d.wentWrong(a, 'Ava');
    for (const bad of [{ jobIds: null }, { jobIds: ava }, { jobIds: ['Ava Stone'] }, { jobIds: [ava, null] }, { jobId: null }, { jobIds: Array(601).fill(ava) }]) {
      expect((await d.t.call('POST', '/v1/print/looked', bad)).status, JSON.stringify(bad).slice(0, 60)).toBe(400);
    }
    expect(await d.text()).toBe('Check Ava’s tag');
    expect(await d.press({ jobId: ava })).toMatchObject({ cleared: 1 });
  });
});

describe('"Last label 6:14 pm" after going back to the app before', () => {
  it('the time goes when another version sends none, and labels printing do not make it look stuck', async () => {
    const d = await desk();
    const [a] = d.laptops;
    const at = new Date(d.t.clock.now()).toISOString();
    await d.beat(a, OK, { version: '13.0.0', lastLabelAt: at });
    expect(await d.text()).toBe('Printer ready. Last label 6:00 pm');
    // the same app, started again: it has printed nothing yet, so the time stands
    await d.beat(a, OK, { version: '13.0.0' });
    expect(await d.text()).toBe('Printer ready. Last label 6:00 pm');
    d.t.clock.tick(40 * 60 * 1000);
    await d.register(a);
    await d.beat(a, OK, { version: '12.11.1' });
    expect(await d.text()).toBe('Printer ready');
    d.t.restart();
    expect(await d.text()).toBe('Printer ready');
    // a new version that does send a time shows it at once
    const later = new Date(d.t.clock.now()).toISOString();
    await d.beat(a, OK, { version: '13.0.1', lastLabelAt: later });
    expect(await d.text()).toBe('Printer ready. Last label 6:40 pm');
  });
});

describe('the laptop’s own sentences come through whole', () => {
  it('a wrong date or time, and a label that may not have come out, by the words in job-puller.js', async () => {
    const puller = readFileSync(new URL('../../printer/print-server/job-puller.js', import.meta.url), 'utf8');
    // Written out: 12.11.1 does not have this one, and these tests must pass on the night the app goes back to it.
    // printer/electron-app/test/runbook.test.cjs compares it with job-puller.js.
    const wrongDate = "Labels refused: this laptop's date or time looks wrong";
    expect(puller).toContain(`{ state: 'error', detail: '${LATCH.detail}' }`);
    const d = await desk();
    const [a] = d.laptops;
    await d.beat(a, { state: 'error', detail: wrongDate });
    expect(await d.text()).toBe('The check-in laptop has the wrong date or time');
    await d.beat(a, LATCH);
    expect(await d.text()).toBe('Check the printer: a label may not have come out');
  });
});

describe('the app on the laptop starts again (an update, a reboot)', () => {
  it('a beat that says nothing of the printer keeps what the desk knew, until the first look is told', async () => {
    const d = await desk();
    const [a] = d.laptops;
    await d.beat(a, OFFLINE);
    const before = await d.text();
    d.t.clock.tick(60 * 1000);
    await d.register(a);
    await d.beat(a, undefined, { version: '13.0.0' });
    const line = await d.line();
    expect([line.kind, line.text]).toEqual(['check', before]);
    await d.beat(a, OK);
    expect((await d.line()).kind).toBe('ok');
  });
});
