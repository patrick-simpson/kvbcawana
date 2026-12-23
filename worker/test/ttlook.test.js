// The one-time look's description (owner 2026-12-17): shape only, never a child's details.
import { describe, expect, it } from 'vitest';
import { csvTabPath, describePage, namesIn, redact } from '../src/ttlook.js';

const CHILD = `<html><head><title>Clubber: Sophie Sample</title></head><body>
<form method="post" action="/clubber/update/191" id="clubber-form">
  <input type="hidden" name="YII_CSRF_TOKEN" value="secret-token-value">
  <input name="Clubber[first_name]" value="Sophie"><input name="Clubber[last_name]" value="Sample">
  <select name="Clubber[gender]"><option value="F" selected>Girl</option><option value="M">Boy</option></select>
  <textarea name="Clubber[notes]">Call mom at 207-555-1234 or mom@example.com</textarea>
  <input type="checkbox" name="Clubber[override]" value="1">
  <button type="submit" name="save">Save</button>
</form>
<ul class="dropdown-menu"><li><a href="/clubber/inactivate/191" data-confirm="Inactivate Sophie Sample?">Inactivate Clubber</a></li></ul>
<script>$('#x').on('click', function(){ $.post('/clubber/inactivate/191', {id: 191}); });</script>
</body></html>`;

describe('the one-time look', () => {
  it('hides the child, the id, emails and phone numbers', () => {
    expect(redact('Sophie Sample 191 a@b.org 207-555-1234 1191', { id: '191', first: 'Sophie', last: 'Sample' }))
      .toBe('{first} {last} {id} {email} {phone} 1191');
  });

  it('hides the child\'s names in any capitals, as whole words, and leaves other words whole (IP-20261223-14)', () => {
    const hide = { first: 'Al', last: 'Sample' };
    expect(redact('SAMPLE sample Sample, AL al', hide)).toBe('{last} {last} {last}, {first} {first}');
    expect(redact('value-length and allow', hide)).toBe('value-length and allow');
  });

  it('finds any roster name in a piece of text: whole words, any capitals, a hyphenated name by its parts', () => {
    const has = namesIn(['Sophie', 'Sample', 'Smith-Jones', 'O\'Neil, Jr']);
    expect(has.test('post(Sophie)')).toBe(true);
    expect(has.test('the SAMPLE page')).toBe(true);
    expect(has.test('Jones family')).toBe(true);
    expect(has.test("o'neil")).toBe(true);
    expect(has.test('sophies samplers')).toBe(false);
    expect(namesIn([])).toBe(null);
    expect(namesIn(undefined)).toBe(null);
  });

  it('leaves out a script piece that holds ANY roster name, and says how many', () => {
    const page = `<html><body>
<script>$('#a').on('click', function(){ $.post('/clubber/inactivate/191', {id: 191}); });</script>
<script>var sibling = 'Mia Sample-Jones'; $('#b').on('click', function(){ $.post('/clubber/activate/' + id); });</script>
<script>var parent = 'dad ROBERT'; function importRows(){ return csv; }</script>
</body></html>`;
    const hide = { id: '191', first: 'Sophie', last: 'Sample', names: ['Sophie', 'Sample', 'Mia', 'Jones', 'Robert'] };
    const lines = describePage(page, { hide }).join('\n');
    expect(lines).toContain('/clubber/inactivate/{id}');
    for (const secret of ['Mia', 'Sample', 'Jones', 'ROBERT', 'sibling', 'importRows']) expect(lines).not.toContain(secret);
    expect(lines).toContain('Script pieces left out (a name in them): 2');
    // With no names given, nothing is left out (the page's own tests, the CSV tab before a roster is kept).
    expect(describePage(page, { hide: { id: '191' } }).join('\n')).toContain('importRows');
  });

  it('any other roster name in the title, a form line or a menu entry becomes {name}', () => {
    const page = `<html><head><title>Clubber: Sophie Sample (sister of MIA)</title></head><body>
<form action="/household/mia/save" id="f-Robert"><input name="kid[Mia]" type="text"><button type="submit">Save Robert</button></form>
<ul><li><a href="/clubber/activate/192" title="Mia Smith">Activate Mia</a></li></ul>
<input type="submit" value="Inactivate robert"></body></html>`;
    const hide = { id: '191', first: 'Sophie', last: 'Sample', names: ['Sophie', 'Sample', 'Mia', 'Smith', 'Robert'] };
    const out = describePage(page, { hide });
    for (const secret of ['Sophie', 'Sample', 'Mia', 'Smith', 'Robert']) expect(out.join('\n').toLowerCase()).not.toContain(secret.toLowerCase());
    expect(out).toContain('Title: Clubber: {first} {last} (sister of {name})');
    expect(out).toContain('  input type=text name=kid[{name}]');
    expect(out).toContain('Activate control: <a> "Activate {name}" href="/clubber/activate/192" title="{name} {name}"');
  });

  it('a name cut in half at the edge of a script piece still leaves the piece out', () => {
    const hide = { names: ['Robert'] };
    const look = (/** @type {string} */ js) => describePage(`<html><body><script>${js}</script></body></html>`, { hide }).join('\n');
    // A piece runs from 120 before the word to 180 after its start: put the name across each edge.
    const after = look(`activate();${'.'.repeat(166)}Robert more`);
    const beforeIt = look(`Robert${'.'.repeat(117)}activate();`);
    for (const lines of [after, beforeIt]) {
      expect(lines).not.toMatch(/Script: /);
      expect(lines).toContain('Script pieces left out (a name in them): 1');
    }
    // Wholly outside the piece: the piece is kept, and the name is not in it.
    const outside = look(`activate();${'.'.repeat(200)}Robert more`);
    expect(outside).toMatch(/Script: activate/);
    expect(outside).not.toContain('Rob');
    // The child's own name, an email and a phone number at the edge are hidden before the cut.
    const own = describePage(`<html><body><script>activate();${'.'.repeat(166)}Sophie x</script><script>activate();${'.'.repeat(160)} mom@example.com</script></body></html>`, { hide: { first: 'Sophie' } }).join('\n');
    expect(own).not.toMatch(/Sop|mom/);
  });

  it('a child\'s page: the form\'s shape, the activate control and its script, no values or words', () => {
    const lines = describePage(CHILD, { hide: { id: '191', first: 'Sophie', last: 'Sample' } }).join('\n');
    expect(lines).toContain('Form 1: method=post action=/clubber/update/{id}');
    expect(lines).toContain('input type=hidden name=YII_CSRF_TOKEN value-length=18');
    expect(lines).toContain('select name=Clubber[gender] options=2');
    expect(lines).toContain('Activate control: <a> "Inactivate Clubber" href="/clubber/inactivate/{id}"');
    expect(lines).toMatch(/Script: .*\/clubber\/inactivate\/\{id\}/);
    for (const secret of ['Sophie', 'Sample', '191', 'secret-token-value', 'Girl', '555', 'example.com']) expect(lines).not.toContain(secret);
  });

  it('the CSV tab: its option values are listed', () => {
    const lines = describePage('<form method="post" enctype="multipart/form-data"><select name="cal"><option value="412">2026-12-16</option></select><input type="file" name="csv" accept=".csv"></form>', { optionWords: true }).join('\n');
    expect(lines).toContain('enctype=multipart/form-data');
    expect(lines).toContain('select name=cal options=1 values=[412]');
    expect(lines).toContain('input type=file name=csv accept=.csv');
  });

  it('finds the CSV tab on the check-in page, this site only', () => {
    expect(csvTabPath('<a href="/clubber/checkin">Checkin</a><a href="/clubber/import_csv?x=1"> CSV </a>')).toBe('/clubber/import_csv?x=1');
    expect(csvTabPath('<a href="https://kvbchurch.twotimtwo.com/clubber/csv_checkin">CSV</a>')).toBe('/clubber/csv_checkin');
    expect(csvTabPath('<a href="https://evil.example/x">CSV</a>')).toBe(null);
    expect(csvTabPath('<a href="/x">Report</a>')).toBe(null);
  });
});
