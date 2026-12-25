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
