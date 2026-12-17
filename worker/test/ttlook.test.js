// The one-time look's description (owner 2026-12-17): shape only, never a child's details.
import { describe, expect, it } from 'vitest';
import { csvTabPath, describePage, redact } from '../src/ttlook.js';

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
