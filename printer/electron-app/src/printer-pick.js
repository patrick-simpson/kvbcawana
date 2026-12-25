// Which of Windows' printers is which, for the "Which one prints the name tags?" question of the one
// window's setup (docs/rules/printer-app.md, "Setup"). By name only, so pure and Electron-free
// (test/printer-pick.test.cjs). Until 13.0 setup quietly took the first printer Windows listed, which on
// a new computer is Fax or Microsoft Print to PDF.
//
//   kind    'label'  a label printer: the church's own (D450, or 4x2 in its name) or another make
//           'sheet'  prints on paper
//           'other'  no printer at all: a PDF or XPS file, OneNote, the fax. Always last
//   likely  true for at most ONE printer: the only one that is clearly the church's label printer. Two
//           that look right, or none, and nobody is chosen: a person picks. Nothing here ever chooses.
//   chosen  the one this computer uses now
'use strict';

const OTHER = /\bpdf\b|pdf ?creator|\bxps\b|onenote|(^|[\s(_-])fax([\s)]|$)|document (image )?writer|send to |evernote|snagit|\banydesk\b|teamviewer|remote desktop|\bgenerate\b.*\bfile\b/i;
// The church's printer is a D450 with 4 x 2 inch labels; its queue is named after one or the other.
const OURS = /\bd[\s-]?450(?!\d)|(^|[^\d.])4\s?["”]?\s?(x|×|by)\s?2(?![\d.])/i;
const LABEL = /label|\bzebra\b|\bzdesigner\b|\bdymo\b|\brollo\b|munbyn|phomemo|omezizy|jadens|polono|nelko|\bql-?\d{3,4}|\btsc\b|\btspl\b|\bgodex\b/i;
// Makers of paper printers use the same numbers ("Canon imageCLASS D450").
const PAPER = /laserjet|officejet|deskjet|inkjet|imageclass|image ?runner|pixma|ecotank|workforce|bizhub|copier|\bcanon\b|\bepson\b|\bhp\b|\bxerox\b|\bricoh\b|\bkyocera\b|\blexmark\b/i;

/** Is it clearly the church's own label printer? */
const looksLikeOurs = (/** @type {string} */ name) => !OTHER.test(name) && !PAPER.test(name) && OURS.test(name);

/** @returns {'label' | 'sheet' | 'other'} */
function kindOf(/** @type {unknown} */ name) {
  const n = String(name || '');
  if (OTHER.test(n)) return 'other';
  if (looksLikeOurs(n)) return 'label';
  return LABEL.test(n) && !PAPER.test(n) ? 'label' : 'sheet';
}

/**
 * Windows' list as setup shows it: the likely one first, then label printers, paper printers, and what is
 * no printer at all. Within each, Windows' own order.
 * @param {unknown} list      [{ name }] from webContents.getPrintersAsync()
 * @param {string} [current]  the printer this computer uses now
 * @returns {Array<{ name: string, kind: 'label' | 'sheet' | 'other', chosen: boolean, likely: boolean }>}
 */
function sortPrinters(list, current = '') {
  const names = [...new Set((Array.isArray(list) ? list : []).map((p) => (p && typeof p.name === 'string' ? p.name : '')).filter(Boolean))];
  const ours = names.filter(looksLikeOurs);
  const rank = (p) => (p.likely ? 0 : { label: 1, sheet: 2, other: 3 }[p.kind]);
  return names
    .map((name) => ({ name, kind: kindOf(name), chosen: name === current, likely: ours.length === 1 && ours[0] === name }))
    .sort((a, b) => rank(a) - rank(b));
}

module.exports = { kindOf, sortPrinters };
