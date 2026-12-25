// Words that must stay true (written-help-3, one-family-3): the sign-in is called "Sign in" and the
// church passphrase everywhere, and the settings card never says labels print while signed out.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...p) => readFileSync(path.join(ROOT, ...p), 'utf8');
const HINT = 'Type the church passphrase. Ask a director if you don\'t know it.';

describe('sign-in words', () => {
  it('the check-in page says Sign in, never Unlock, and the hint is the shared sentence', () => {
    const page = read('printer', 'print-server', 'public', 'phone.html');
    assert.ok(!/Unlock/.test(page), 'the page still says Unlock');
    assert.ok(page.includes('id="pin-btn" type="submit">Sign in<'));
    assert.ok(page.includes(HINT));
  });

  it('the setup wizard uses the same hint and does not send a person to the settings page for the passphrase', () => {
    const setup = read('printer', 'electron-app', 'static', 'setup.html');
    assert.ok(setup.includes(HINT));
    assert.ok(!/can be found and changed from/.test(setup));
  });

  it('the settings card tells a signed-out computer that tags will not print', () => {
    const card = read('lobby', 'src', 'components', 'settings', 'laptop-tools.jsx');
    assert.ok(!/Labels still print/.test(card), 'a signed-out print computer leases nothing');
    assert.ok(card.includes('Tags will not print from the check-in page or phones until this computer is signed in. Use the paper way, then type the church passphrase.'));
  });
});
