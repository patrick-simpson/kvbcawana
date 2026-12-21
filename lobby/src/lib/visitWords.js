// @ts-check
// The words of the "Registration system visits" card (Settings → Tonight): what the
// Worker's Tuesday, Wednesday 6:15 and Thursday runs did (worker/src/batch.js,
// GET /v1/batch/status). Counts and codes only, no child's name.

const DAY = { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' };
const dayWords = (/** @type {string} */ date) => new Intl.DateTimeFormat('en-US', /** @type {any} */ (DAY)).format(new Date(`${date}T12:00:00Z`));
const back = (/** @type {string} */ date) => new Date(Date.parse(`${date}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);

const KIND = { tue: 'Morning visit', upload: 'The 6:15 check-in file', thu: 'Morning visit and late check-ins' };

/** One finished run as a line. @param {{ id: string, errors?: string[] }} run */
export function runWords(run) {
  const [kind, date] = String(run.id).split(':');
  const n = (run.errors || []).length;
  return { warn: n > 0, text: `${dayWords(date)}: ${KIND[/** @type {'tue'} */ (kind)] || 'Visit'}, ${n ? `${n} ${n === 1 ? 'part' : 'parts'} did not work` : 'all done'}` };
}

/** What is still waiting to be emailed, or ''. @param {{ what: string, night: string }[]} [owed] */
export function owedWords(owed) {
  const files = (owed || []).filter((o) => o.what !== 'note');
  if (!files.length) return '';
  return `The check-in file for ${dayWords(files[0].night)} has not gone out by email yet. It tries again every hour, or you can download it here.`;
}

/** The newest club night a file can be made for, or null. @param {{ id: string }[]} [runs] */
export function lastNight(runs) {
  const nights = (runs || []).map((r) => {
    const [kind, date] = String(r.id).split(':');
    return kind === 'upload' ? date : kind === 'thu' ? back(date) : '';
  }).filter(Boolean).sort();
  return nights.at(-1) || null;
}

/** @param {string} night */
export const downloadWords = (night) => `Download ${dayWords(night)}’s check-ins`;
