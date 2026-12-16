#!/usr/bin/env node
// The check-in sniff (KVBC Awana 12.10.0, owner 2026-12-12; printer/extension/).
//
// TwoTimTwo asked the church for far fewer requests. The extension watches
// TwoTimTwo's check-in page IN THE LEADER'S BROWSER and asks the print server
// on this computer for the name tag. These checks pin what the owner and the
// TwoTimTwo developer were promised:
//   * the extension never contacts TwoTimTwo (no fetch, no reload, no timer):
//     it only reads the page the browser already shows
//   * a child prints only when their box CHANGES to checked in while the page
//     is open: nobody already checked in when the page loads, each child once
//   * the print server lets in exactly this extension, on POST /print only,
//     from this computer
// Run: npm run test:extension
'use strict';

require('./print-safety.cjs');   // FIRST: no test ever prints on a real printer (owner 2026-12-11)
let __suiteFinished = false;
process.on('exit', (code) => {
  if (code === 0 && !__suiteFinished) {
    console.error('✗ Test suite terminated before completing (crash swallowed?) — failing.');
    process.exitCode = 1;
  }
});

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { JSDOM } = require('jsdom');

const EXT = path.join(__dirname, '..', 'extension');
const read = (f) => fs.readFileSync(path.join(EXT, f), 'utf8');
const security = require(path.join(__dirname, '..', 'print-server', 'security.js'));

let passed = 0;
let failed = 0;
function check(name, cond, detail) {
  if (cond) passed++;
  else { failed++; console.error(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
}

/** A page like TwoTimTwo's check-in list, in jsdom, with sniff.js loaded. */
function page(boxes) {
  const html = `<html><body><div class="clubbers">${boxes.map((b) =>
    `<div class="clubber checkin-box${b.in ? ' checked-in' : ''}" recid="${b.id}" club_id="2"><div class="name">${b.name}</div><div class="club"><img alt="${b.club}"></div></div>`).join('')}</div></body></html>`;
  const dom = new JSDOM(html, { runScripts: 'outside-only' });
  dom.window.eval(read('sniff.js'));
  return dom;
}

async function main() {
  console.log('the manifest');
  {
    const m = JSON.parse(read('manifest.json'));
    check('manifest v3, the old name (the same entry in chrome://extensions)', m.manifest_version === 3 && m.name === 'KVBC Kids Check-in Extension');
    check('reaches only the print server on this computer', JSON.stringify(m.host_permissions) === JSON.stringify(['http://localhost:3456/*']));
    check('asks for no other permission', !m.permissions && !m.optional_permissions && !m.optional_host_permissions && !m.externally_connectable && !m.web_accessible_resources);
    const matches = m.content_scripts.flatMap((c) => c.matches);
    check('runs only on the check-in page itself (never the import page or anything else)',
      JSON.stringify(matches) === JSON.stringify(['https://*.twotimtwo.com/clubber/checkin', 'https://*.twotimtwo.com/clubber/checkin?*']));
    const der = Buffer.from(m.key, 'base64');
    const id = crypto.createHash('sha256').update(der).digest('hex').slice(0, 32).replace(/[0-9a-f]/g, (c) => 'abcdefghijklmnop'[parseInt(c, 16)]);
    check('its key gives the id the print server lets in', id === security.EXTENSION_ID, id);
    check('no private key anywhere in the folder', !fs.readdirSync(EXT).some((f) => /\.pem$/i.test(f)) && !/PRIVATE KEY/.test(fs.readdirSync(EXT).map(read).join('')));
  }

  console.log('never a request to TwoTimTwo');
  {
    const code = ['sniff.js', 'content.js', 'background.js'].map(read).join('\n');
    const urls = code.match(/https?:\/\/[^\s'"`)]+/g) || [];
    check('the only address in the code is the print server', urls.every((u) => u.startsWith('http://localhost:3456/')), urls.join(' '));
    check('the page scripts never fetch, reload, navigate or set a timer',
      !/\bfetch\(|XMLHttpRequest|location\.(reload|assign|replace|href\s*=)|setInterval|setTimeout|sendBeacon|WebSocket/.test(read('sniff.js') + read('content.js')));
    check('background.js fetches the print server only', (read('background.js').match(/fetch\(/g) || []).length === 1 && /fetch\(PRINT_URL/.test(read('background.js')));
    check('background.js has no timer of its own but one retry wait', !/setInterval|chrome\.alarms/.test(read('background.js')));
  }

  console.log('the sniff rules');
  {
    const dom = page([
      { id: '662', name: 'Tester, Kit', club: 'Sparks' },
      { id: '663', name: 'Lu Tester', club: 'T&T', in: true },
      { id: '664', name: "O'Neil, Jr", club: 'Cubbies' },
    ]);
    const S = dom.window.KvbcSniff;
    const doc = dom.window.document;
    const look = (sn) => sn.look([...doc.querySelectorAll('.clubber[recid]')].map(S.readBox));
    const sn = S.createSniffer();
    check('nothing on the page\'s first look (Lu was checked in before it loaded)', look(sn).length === 0);
    doc.querySelector('[recid="662"]').classList.add('checked-in');
    const got = look(sn);
    check('a box that becomes checked in is a check-in', got.length === 1 && got[0].clubberId === '662' && got[0].firstName === 'Kit' && got[0].lastName === 'Tester' && got[0].clubName === 'Sparks', JSON.stringify(got));
    check('only once', look(sn).length === 0);
    doc.querySelector('[recid="662"]').classList.remove('checked-in');
    check('an undo prints nothing', look(sn).length === 0);
    doc.querySelector('[recid="662"]').classList.add('checked-in');
    check('a check-in again after an undo is not a second label', look(sn).length === 0);
    // The page redraws: a box that was not checked in comes back checked in (someone else checked them in, and the page happened to show it).
    const box = doc.querySelector('[recid="664"]');
    const again = box.cloneNode(true);
    again.classList.add('checked-in');
    box.replaceWith(again);
    check('a child the page happens to show checked in now is printed', look(sn).map((c) => c.clubberId).join() === '664');
    // A box that appears already checked in, never seen before: not printed.
    const extra = doc.createElement('div');
    extra.className = 'clubber checked-in';
    extra.setAttribute('recid', '700');
    extra.innerHTML = '<div class="name">New Kid</div>';
    doc.querySelector('.clubbers').appendChild(extra);
    check('a box never seen before that arrives checked in is not printed', look(sn).length === 0);
    check('"Last, First" and "First Last" names', S.splitName('Tester, Kit').firstName === 'Kit' && S.splitName('Mary Ann Lee').lastName === 'Lee' && S.splitName('Lee, Mary Ann').firstName === 'Mary Ann');
    check('a box with no id is not a child', S.readBox(doc.createElement('div')) === null);
  }

  console.log('the content script, in a page');
  {
    const dom = page([{ id: '662', name: 'Kit Tester', club: 'Sparks' }]);
    const sent = [];
    dom.window.chrome = { runtime: { sendMessage: (m) => sent.push(m) } };
    dom.window.requestAnimationFrame = (fn) => setTimeout(fn, 0);
    dom.window.eval(read('content.js'));
    dom.window.document.querySelector('[recid="662"]').classList.add('checked-in');
    await new Promise((r) => setTimeout(r, 30));
    check('sends the child to background.js', sent.length === 1 && sent[0].type === 'kvbc-checkin' && sent[0].child.clubberId === '662', JSON.stringify(sent));
    const quiet = new JSDOM('<html><body><p>Not the list</p></body></html>', { runScripts: 'outside-only' });
    quiet.window.eval(read('sniff.js'));
    quiet.window.chrome = { runtime: { sendMessage: () => { throw new Error('no'); } } };
    let ok = true;
    try { quiet.window.eval(read('content.js')); } catch { ok = false; }
    check('does nothing on a page with no check-in list', ok);
  }

  console.log('background.js');
  {
    const calls = [];
    let listener = null;
    const sandbox = {
      chrome: { runtime: { id: 'me', onMessage: { addListener: (fn) => { listener = fn; } } } },
      fetch: async (url, init) => { calls.push({ url, init }); return { status: 200, ok: true }; },
      setTimeout, JSON, Promise, String,
    };
    new Function(...Object.keys(sandbox), read('background.js'))(...Object.values(sandbox));
    listener({ type: 'kvbc-checkin', child: { clubberId: '662', firstName: 'Kit', lastName: 'Tester', clubName: 'Sparks' } }, { id: 'me', tab: {} });
    listener({ type: 'kvbc-checkin', child: { clubberId: '662', firstName: 'Kit' } }, { id: 'someone-else', tab: {} });
    listener({ type: 'kvbc-checkin', child: { clubberId: 'drop table', firstName: 'Kit' } }, { id: 'me', tab: {} });
    await new Promise((r) => setTimeout(r, 10));
    check('one POST /print to the print server, for our own content script only', calls.length === 1 && calls[0].url === 'http://localhost:3456/print' && calls[0].init.method === 'POST', JSON.stringify(calls.map((c) => c.url)));
    const body = JSON.parse(calls[0].init.body);
    check('names the child, nothing else', JSON.stringify(Object.keys(body).sort()) === JSON.stringify(['clubName', 'clubberId', 'firstName', 'lastName']));
  }

  console.log('the print server lets in this extension, POST /print only');
  {
    check('the route rule', security.extensionRoute(security.EXTENSION_ORIGIN, '/print', 'POST')
      && security.extensionRoute(security.EXTENSION_ORIGIN, '/print', 'OPTIONS')
      && !security.extensionRoute(security.EXTENSION_ORIGIN, '/config', 'POST')
      && !security.extensionRoute(security.EXTENSION_ORIGIN, '/print', 'GET')
      && !security.extensionRoute('chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '/print', 'POST'));
    check('the general origin list still refuses every extension', !security.isAllowedOrigin(security.EXTENSION_ORIGIN, { port: 3456 }));

    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvbc-ext-srv-'));
    const PORT = Number(require('./free-port.cjs')());
    process.env.AWANA_DATA_DIR = dataDir;
    process.env.AWANA_PORT = String(PORT);
    process.env.AWANA_BIND_HOST = '127.0.0.1';
    const server = require(path.join(__dirname, '..', 'print-server', 'server.js'));
    const listener = server.startListening();
    await new Promise((resolve) => (listener.listening ? resolve() : listener.once('listening', resolve)));
    const preflight = (p, origin) => fetch(`http://127.0.0.1:${PORT}${p}`, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
    const ok = await preflight('/print', security.EXTENSION_ORIGIN);
    check('its preflight for /print: 204, its exact origin', ok.status === 204 && ok.headers.get('access-control-allow-origin') === security.EXTENSION_ORIGIN, String(ok.status));
    check('no Private Network opt-in for it (an extension does not need one)', !ok.headers.get('access-control-allow-private-network'));
    check('its preflight for /config: refused', (await preflight('/config', security.EXTENSION_ORIGIN)).status === 403);
    check('its preflight for /update-csv: refused', (await preflight('/update-csv', security.EXTENSION_ORIGIN)).status === 403);
    check('another extension\'s preflight for /print: refused', (await preflight('/print', 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')).status === 403);
    // A refused origin is logged (IP-20261216-08): method, path, origin, the id let in; never the body.
    {
      const lines = [];
      const realWarn = console.warn;
      console.warn = (...a) => { lines.push(a.join(' ')); };
      const WRONG = 'chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
      let pre; let wrong;
      try {
        pre = await preflight('/print', WRONG);
        wrong = await fetch(`http://127.0.0.1:${PORT}/print`, { method: 'POST', headers: { Origin: WRONG, 'Content-Type': 'application/json' }, body: JSON.stringify({ firstName: 'Secretbody', lastName: 'Nolog' }) });
      } finally { console.warn = realWarn; }
      check('a wrong extension\'s preflight and POST /print: both 403', pre.status === 403 && wrong.status === 403, `${pre.status} ${wrong.status}`);
      const logged = lines.filter((l) => l.includes('[security] Refused') && l.includes('/print') && l.includes(WRONG));
      check('both logged with the path and the origin', logged.length === 2 && logged.some((l) => l.includes('OPTIONS')) && logged.some((l) => /Refused POST \/print/.test(l)), JSON.stringify(lines));
      check('the line names the extension id this server lets in', logged.every((l) => l.includes(security.EXTENSION_ORIGIN)));
      check('never the body', !lines.some((l) => l.includes('Secretbody') || l.includes('Nolog')));
    }
    const posted = await fetch(`http://127.0.0.1:${PORT}/config`, { method: 'POST', headers: { Origin: security.EXTENSION_ORIGIN, 'Content-Type': 'application/json' }, body: '{}' });
    check('a POST to /config from it: 403', posted.status === 403, String(posted.status));
    listener.close();
    server.stopListening?.();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  __suiteFinished = true;
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error('suite crashed:', e);
  __suiteFinished = true;
  process.exit(1);
});
