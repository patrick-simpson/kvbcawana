'use strict';
// The words volunteers and the owner read in the documents must match what the
// app does. These tests read the files as text (nothing starts, nothing prints).
// Each one is a mistake that was really made once; the finding is named beside it.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const PRINTER = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(PRINTER, rel), 'utf8');
const DOCS = ['docs/NIGHT-OF.md', 'docs/SETUP.md', 'TROUBLESHOOTING.md', 'README.md', 'SECURITY.md'];

describe('the documents agree the Chrome extension is back (written-help-2)', () => {
  it('no document says there is no extension, nothing to load, or that removing it is harmless', () => {
    for (const rel of DOCS) {
      const text = read(rel).replace(/\s+/g, ' ');
      assert.doesNotMatch(text, /no Chrome extension/i, `${rel} says there is no Chrome extension`);
      assert.doesNotMatch(text, /nothing to load in Chrome/i, `${rel} says there is nothing to load`);
      assert.doesNotMatch(text, /it is harmless, and you may remove it/i, `${rel} says to remove it`);
      assert.doesNotMatch(text, /remove it whenever you like/i, `${rel} says to remove it`);
      assert.doesNotMatch(text, /with it gone/i, `${rel} says the extension is gone`);
    }
  });

  it('the setup guide tells a new laptop to load the extension folder the app writes', () => {
    const setup = read('docs/SETUP.md').replace(/\s+/g, ' ');
    assert.match(setup, /load it in Chrome once/i);
    assert.match(setup, /Load unpacked/);
    assert.match(setup, /%APPDATA%\\awana-label-printer\\chrome-extension/);
    const guide = read('components/InstallGuide.tsx').replace(/\s+/g, ' ');
    assert.match(guide, /chrome-extension/);
  });

  it('the pages say Chrome restarts after an update that changes the extension, not once and not every update (words-2)', () => {
    const guide = read('components/InstallGuide.tsx').replace(/\s+/g, ' ');
    assert.doesNotMatch(guide, /restarts Chrome once/);
    assert.doesNotMatch(guide, /after every update/);
    assert.match(guide, /restarts Chrome after an update that changes the extension/);
    for (const rel of ['docs/SETUP.md', 'TROUBLESHOOTING.md']) {
      const t = read(rel).replace(/\s+/g, ' ');
      assert.doesNotMatch(t, /(After every app update|Every app update changes)/, `${rel} says every update restarts Chrome`);
      assert.match(t, /update (that )?changes the extension/, rel);
    }
    assert.match(read('electron-app/static/help.json'), /After some updates Chrome closes/);
  });

  it('SECURITY.md names the one extension origin that may call POST /print', () => {
    const sec = read('SECURITY.md').replace(/\s+/g, ' ');
    assert.match(sec, /exactly one extension origin/);
    // the code really does that: the id and the route
    const security = read('print-server/security.js');
    assert.match(security, /EXTENSION_ORIGIN/);
    assert.match(security, /POST \/print|extensionRoute/);
  });
});

describe('the documents name only buttons and places that exist (written-help-5)', () => {
  const tray = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const cards = fs.readFileSync(path.resolve(PRINTER, '..', 'lobby/src/components/settings/ChurchCards.jsx'), 'utf8');

  it('the reprint card is called Reprint a name tag, never Tonight\'s prints', () => {
    assert.match(cards, /title="Reprint a name tag"/);
    for (const rel of DOCS) assert.doesNotMatch(read(rel), /Tonight[’']s prints/, `${rel} names a card that has no such title`);
  });

  it('Print failures tonight is not named as a place: it is only a label for a list that shows when a tag failed', () => {
    for (const rel of DOCS) assert.doesNotMatch(read(rel), /\*Print\s+failures tonight\*/, rel);
  });

  it('the tray item is Settings page..., and the install steps use that name', () => {
    assert.match(tray, /label: 'Settings page\.\.\.'/);
    const guide = read('components/InstallGuide.tsx');
    assert.doesNotMatch(guide, /tray’s <strong>Settings<\/strong>/);
    assert.match(guide, /<strong>Settings page\.\.\.<\/strong>/);
    assert.doesNotMatch(read('docs/SETUP.md'), /tray's \*\*Settings \(/);
  });

  it('the install steps and the troubleshooting guide name only buttons, boxes and questions version 13 has', () => {
    const guide = read('components/InstallGuide.tsx').replace(/\s+/g, ' ');
    for (const gone of ['Start print server', 'Restart print server', 'Start Server', '<strong>Print server</strong>', 'check-in address']) assert.ok(!guide.includes(gone), gone);
    // "the item that begins with Start": the tray's own words, while the part that prints is down.
    assert.match(guide, /choose <strong>Printing<\/strong>, then the item that begins with <strong>Start<\/strong>/);
    assert.match(tray, /label: failed \? '▶ Start printing' : /);
    assert.match(tray, /label: 'Printing', submenu/);
    const t = read('TROUBLESHOOTING.md').replace(/\s+/g, ' ');
    assert.doesNotMatch(t, /Port 3456 is in use|Stop it and continue|Server failed to start/);
    const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    const { WORDS } = require('../src/answer');
    assert.ok(t.includes('"Name tags cannot print. Another program is in the way: ..."') && main.includes('message: `Name tags cannot print. Another program is in the way: ${program}.`'));
    assert.ok(t.includes('**Stop it** (**Leave it**') && main.includes("buttons: ['Stop it', 'Leave it']"));
    assert.ok(t.includes(`"${WORDS.say.stopped.sentence}" in the window`) && t.includes(`Press **${WORDS.buttons['start-printing']}**`));
    assert.ok(t.includes('"Part of the app did not load"') && WORDS.say.broken.small.startsWith('Part of the app did not load.'));
    assert.ok(t.includes('"KVBC Awana: the update needs repair"') && main.includes('title: `${APP_NAME}: the update needs repair`') && main.includes("'Repair now (download installer)'"));
  });

  it('the update words are the ones the tray shows, and the wait is the ten-minute check, not a minute or two', () => {
    assert.match(tray, /label: 'Update ready, restarting\.\.\.'/);
    for (const rel of DOCS) {
      const text = read(rel);
      assert.doesNotMatch(text, /Updating to vX/, `${rel} quotes text the tray never shows`);
      assert.doesNotMatch(text, /within a minute or two/, `${rel} promises an update faster than the ten-minute check`);
    }
  });

  it('TROUBLESHOOTING sends nobody to log lines, netstat or npm run dev: none of them can be found or used', () => {
    const t = read('TROUBLESHOOTING.md');
    assert.doesNotMatch(t, /netstat/);
    assert.doesNotMatch(t, /POST \/print/);
    assert.doesNotMatch(t, /DYMO LabelWriter 450/);
    assert.doesNotMatch(t, /npm run dev/);
    assert.doesNotMatch(t, /port 3456 isn't blocked/i);
  });

  it('the window does not promise Chrome opens by itself when the computer starts', () => {
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'static', 'window')).filter((n) => /\.(js|html)$/.test(n))) {
      const text = fs.readFileSync(path.join(__dirname, '..', 'static', 'window', f), 'utf8');
      assert.doesNotMatch(text, /Opens in Chrome when the computer starts/, f);
    }
  });
});

describe('one checklist line and no wrong numbers in the README (written-help-6)', () => {
  it('the release steps ask whether the help changed', () => {
    const rules = fs.readFileSync(path.resolve(PRINTER, '..', 'docs/rules/printer.md'), 'utf8');
    assert.match(rules, /did this release change what the help says\?/);
  });

  it('the README names the dependencies and the print resolution the code really has', () => {
    const readme = read('README.md');
    const server = JSON.parse(read('print-server/package.json'));
    assert.ok(server.dependencies['@napi-rs/canvas'] && server.dependencies.express);
    assert.doesNotMatch(readme, /puppeteer/i);
    assert.doesNotMatch(readme, /300 DPI/);
    assert.match(readme, /203 DPI/);
    assert.match(readme, new RegExp(`Node\\.js ${String(server.engines.node).replace(/\D/g, '')} or newer`));
  });
});

describe('the public Test connection button promises only what it proves (written-help-7)', () => {
  const guide = read('components/InstallGuide.tsx').replace(/\s+/g, ' ');
  it('it no longer says everything is wired up or shows a green Connected for any answer', () => {
    assert.doesNotMatch(guide, /wired up/);
    assert.doesNotMatch(guide, /Connected: /);
  });
  it('it says plainly that it does not check the sign-in or the label printer', () => {
    assert.match(guide, /does not check the sign-in or the label printer/);
  });
  it('on a failure it sends the helper to the check-in computer, not "this computer"', () => {
    assert.match(guide, /Open this page on the check-in computer/);
    assert.doesNotMatch(guide, /running on this computer as a print server/);
  });
});

describe('the split case is written down (written-help-4)', () => {
  it('NIGHT-OF and SETUP both say that phones can check in while the laptop prints nothing, and to use paper', () => {
    const night = read('docs/NIGHT-OF.md').replace(/\s+/g, ' ');
    assert.match(night, /laptop loses the internet but the phones still have it/);
    assert.match(night, /use the paper way too/);
    const setup = read('docs/SETUP.md').replace(/\s+/g, ' ');
    assert.match(setup, /no internet on the laptop, the page still checks children in from a phone, but nothing prints/);
  });
});

describe('somebody is told what to do about the check-in laptop\'s disk (safety-3)', () => {
  it('SETUP has the steps and the recovery key warning, and SECURITY links to them', () => {
    const setup = read('docs/SETUP.md').replace(/\s+/g, ' ');
    assert.match(setup, /## 5\. Lock the disk on the check-in laptop/);
    assert.match(setup, /Device encryption/);
    assert.match(setup, /BitLocker/);
    assert.match(setup, /recovery key/);
    assert.match(setup, /Not only on this laptop/);
    const sec = read('SECURITY.md').replace(/\s+/g, ' ');
    assert.match(sec, /SETUP\.md#5-lock-the-disk-on-the-check-in-laptop/);
  });
  it('the anchor SECURITY links to is a real heading', () => {
    const slug = (h) => h.toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/ /g, '-');
    const heads = read('docs/SETUP.md').split(/\r?\n/).filter((l) => l.startsWith('## ')).map((l) => slug(l.slice(3)));
    assert.ok(heads.includes('5-lock-the-disk-on-the-check-in-laptop'), heads.join(', '));
  });
});

describe('what is kept, and how to clear a computer that leaves (safety-4)', () => {
  it('SECURITY lists attendance.json under data at rest and under retention', () => {
    const sec = read('SECURITY.md').replace(/\s+/g, ' ');
    assert.match(sec, /`attendance\.json` and `leaders\.json` are plain files/);
    assert.match(sec, /`attendance\.json` \(the attendance ledger[^)]*\) is \*\*never pruned\*\*/);
    assert.match(sec, /### Before this computer leaves the church/);
    assert.match(sec, /Reset this PC/);
  });
  it('the ledger really is never pruned (the sentence is true)', () => {
    const ledger = read('print-server/server/ledger.js');
    assert.match(ledger, /dates\[\] per kid/);
    assert.match(ledger, /dates\[\] is never pruned/);
    assert.doesNotMatch(ledger.replace(/^\s*\/\/.*$/gm, ''), /prune|slice\(-/i);
  });
  it('SETUP points at that note, and the anchor is a real heading', () => {
    const setup = read('docs/SETUP.md');
    assert.match(setup, /SECURITY\.md#before-this-computer-leaves-the-church/);
    assert.match(setup, /## 6\. Before this computer leaves the church/);
  });
});

describe('static/help.json: the eight problem cards (written-help-1)', () => {
  const help = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'static', 'help.json'), 'utf8'));
  const REPO = path.resolve(PRINTER, '..');
  const expand = (s) => s.replace(/\[\[(\w+)\]\]/g, (_, k) => {
    assert.ok(help.names[k], `[[${k}]] is not in names`);
    return help.names[k].text;
  });
  const cardText = (c) => [c.title, c.see, ...c.steps, c.warning, c.note].filter(Boolean).map(expand);
  const allText = () => [
    ...help.before, help.paper.title, ...help.paper.steps, ...help.problems.flatMap(cardText),
  ].map(expand);

  it('has the eight cards in the planned order, and the paper way comes before them', () => {
    assert.deepEqual(help.problems.map((p) => p.id),
      ['stopped', 'one', 'internet', 'check', 'signedout', 'closed', 'hardware', 'tv']);
    const keys = Object.keys(help);
    assert.ok(keys.indexOf('paper') < keys.indexOf('problems'));
    assert.match(help.paper.title, /always gets a tag/);
  });

  it('every card is under 60 words', () => {
    for (const c of help.problems) {
      const words = cardText(c).join(' ').split(/\s+/).filter(Boolean).length;
      assert.ok(words < 60, `${c.id} has ${words} words`);
    }
  });

  it('a step for one kind of computer names a step that is there and a job the app has; every computer is left with one', () => {
    const some = help.problems.filter((c) => c.needs);
    assert.ok(some.length > 0);
    for (const c of some) {
      for (const [n, job] of Object.entries(c.needs)) assert.ok(c.steps[Number(n) - 1] && ['tags', 'screen', 'shownow'].includes(job), `${c.id}: ${n} ${job}`);
      assert.ok(Object.keys(c.needs).length < c.steps.length, c.id);
    }
  });

  it('every button name used is in names, and is still the text of the file it names', () => {
    for (const [key, n] of Object.entries(help.names)) {
      const text = fs.readFileSync(path.join(REPO, n.in), 'utf8');
      assert.ok(text.includes(n.text), `${key}: "${n.text}" is no longer in ${n.in}`);
    }
    const { _about, ...rest } = help;
    const used = JSON.stringify(rest).match(/\[\[(\w+)\]\]/g) || [];
    assert.ok(used.length > 10);
    for (const u of used) assert.ok(help.names[u.slice(2, -2)], `${u} is not in names`);
    // And none is left over from a step that is gone.
    assert.deepEqual(Object.keys(help.names).filter((key) => !used.includes(`[[${key}]]`)), []);
  });

  it('a name that is a button of the window sends a real action, and says what that button says everywhere else', () => {
    const { ACTIONS } = require('../src/window-actions');
    const { WORDS } = require('../src/answer');
    for (const [key, n] of Object.entries(help.names)) {
      if (n.where !== 'the KVBC Awana window') { assert.ok(!n.action && !n.page, `${key} is not in the window, but the card would show it as a button`); continue; }
      assert.ok(Boolean(n.action) !== Boolean(n.page), `${key}: one of action and page`);
      // One question about one thing. Never the whole of Set up: a volunteer has no business in there on a club night.
      if (n.page) { assert.equal(n.page, 'screen', key); assert.match(read('electron-app/static/window/words.js'), new RegExp(`\\n    screen: '${n.text.replace('?', '\\?')}'`), 'its button is the title of that page'); continue; }
      assert.ok(Object.hasOwn(ACTIONS, n.action), `${key}: ${n.action} is not in window-actions.js`);
      assert.ok(!ACTIONS[n.action].values, `${key}: ${n.action} needs a value, and a card has none to give`);
      assert.equal(n.text, WORDS.buttons[n.action], key);
    }
  });

  it('no step sends anybody through the tray\'s menus, or to a page of settings for something the window does itself', () => {
    // The settings page is named once: for the button that throws tags away, which the window does not have on purpose.
    const once = expand(help.problems.find((p) => p.id === 'hardware').warning);
    for (const line of allText()) assert.doesNotMatch(line === once ? line.replace('Then Printing, At the laptop,', '') : line, /right-click|point to|\btray\b|\bmenu\b|under Printing|At the laptop/i, line);
    assert.deepEqual(help.problems.filter((p) => cardText(p).some((line) => /settings page/i.test(line))).map((p) => p.id), ['hardware']);
  });

  it('that one button on the settings page comes with the whole way there: a button of the window, then the places by their own names (Printing is the tab itself)', () => {
    const { warning } = help.problems.find((p) => p.id === 'hardware');
    assert.match(warning, /^Only if old tags come out in a pile: \[\[opensettings\]\]\. Then Printing, At the laptop, \[\[clearwaiting\]\]\.$/);
    const settings = (file) => fs.readFileSync(path.join(REPO, 'lobby/src/components/settings', file), 'utf8');
    assert.match(settings('AtTheLaptop.jsx'), /<summary>At the laptop<\/summary>/);
    assert.match(settings('laptop.jsx'), />Clear waiting labels<\/button>/);
  });

  it('American words: children are checked off, not ticked', () => {
    for (const line of allText()) assert.doesNotMatch(line, /\btick/i, line);
  });

  it('the paper way can be read out loud: five steps, no button names in them, and a button to it on every card that may end there', () => {
    assert.equal(help.paper.steps.length, 5);
    for (const step of help.paper.steps) assert.doesNotMatch(step, /\[\[|click|press/i, step);
    for (const id of ['stopped', 'internet', 'signedout', 'hardware']) assert.match(help.problems.find((p) => p.id === id).steps.join(' '), /\[\[byhand\]\]/, id);
    assert.equal(help.names.byhand.action, 'show-paper-way');
  });

  it('the paper way says where the blank tags are, as NIGHT-OF.md has it, and who types the sheet in', () => {
    const { steps } = help.paper;
    assert.match(steps[0], /Blank tags are at the check-in desk/);
    assert.match(read('docs/NIGHT-OF.md').replace(/\s+/g, ' '), /Keep this kit at the desk every week:.*\*\*Blank name tags\*\*/);
    assert.match(steps[4], /a director types the sheet in/);
    for (const line of allText()) assert.doesNotMatch(line, /a leader|your leader|keys? the/i, line);
  });

  it('the words are plain: no technical words, no dashes as punctuation, no long sentences', () => {
    const TECH = /\b(port|server|log|logs|IPC|cache|queue|sync|worker|cloud|URL|localhost|API|HTTP)\b/i;
    for (const line of allText()) {
      assert.doesNotMatch(line, TECH, line);
      assert.doesNotMatch(line, /[\u2014\u2013]| - /, `dash in: ${line}`);
      for (const sentence of line.split(/(?<=[.?!])\s+/)) {
        const n = sentence.split(/\s+/).filter(Boolean).length;
        assert.ok(n <= 18, `${n} words: ${sentence}`);
      }
    }
  });

  it('the volunteer documents use no dashes as punctuation (words-11)', () => {
    // An em dash, an en dash, or a hyphen with a space on both sides in the middle of a line. A hyphen that starts
    // a bullet is a list mark, and is not looked at. Rewrite the sentence; do not just swap the mark.
    for (const rel of DOCS) {
      read(rel).split(/\r?\n/).forEach((line, i) => {
        const text = line.replace(/^\s*[-*]\s+/, '');
        assert.doesNotMatch(text, /[\u2014\u2013]|\S - |\S -- /, `${rel}:${i + 1} has a dash: ${line.trim().slice(0, 100)}`);
      });
    }
  });

  it('the documents say Reset this PC clears the data and that Forget only takes the computer off the Screens list (words-5)', () => {
    for (const rel of ['docs/SETUP.md', 'SECURITY.md']) {
      const t = read(rel).replace(/\s+/g, ' ');
      assert.match(t, /Reset this PC\*\* and choose \*\*Remove everything\*\*\./, rel);
      assert.match(t, /press \*\*Forget\*\* on its row\. Forget only takes it off that list; it clears nothing on the computer/, rel);
      assert.doesNotMatch(t, /forget (it|this computer)\b/i, `${rel} tells people to forget a computer as if that cleared it`);
    }
    const screens = fs.readFileSync(path.join(PRINTER, '..', 'lobby', 'src', 'components', 'settings', 'screens.jsx'), 'utf8');
    assert.match(screens, />Forget<\/button>/, 'the Forget button the documents name');
  });

  it('the screen job is called Screen where people see it: the tray item, the window and the setup page say Screen settings (words-6)', () => {
    const display = fs.readFileSync(path.join(PRINTER, 'electron-app', 'src', 'display', 'display.js'), 'utf8');
    assert.match(display, /label: 'Screen settings\.\.\.'/);
    assert.match(display, /title: `\$\{APP_NAME\}: Screen settings`/);
    const page = read('electron-app/static/display/configure.html');
    assert.match(page, /<title>KVBC Awana: Screen settings<\/title>/);
    // The one mention is for computers still on 12.11.1, whose tray item has the old name.
    assert.doesNotMatch(read('docs/SETUP.md').replace('*Display settings...* before version 13', ''), /Display settings/);
    assert.match(read('docs/SETUP.md'), /\*\*Screen settings\.\.\.\*\*/);
  });

  it('a step nobody has tried on the printer is listed as untried, in a file that is not shipped, and is not in any card (words-10)', () => {
    // The list used to sit inside static/help.json, which the installer ships and a help window reads.
    assert.ok(!('untried' in help), 'the untried notes are in help.json again, where a screen can show them');
    const notes = JSON.parse(read('docs/help-untried.json'));
    assert.ok(notes.untried.length >= 2);
    for (const note of notes.untried) assert.doesNotMatch(JSON.stringify(help), new RegExp(note.what.slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    assert.ok(!pkg.build.files.some((f) => /docs/.test(f)), 'docs/ is shipped in the installer');
    const all = allText().join(' ');
    assert.doesNotMatch(all, /bluetooth|pair\b|pairing/i);
    assert.doesNotMatch(all, /come out by themselves/i);
    for (const u of notes.untried) assert.ok(u.what && u.why);
  });

  it('is shipped inside the installer (static/** is in build.files)', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    assert.ok(pkg.build.files.includes('static/**'));
  });

  it('the check-in page really has a Reprint a name tag section, and its names are tapped, not a Reprint button', () => {
    const phone = fs.readFileSync(path.join(PRINTER, 'print-server/public/phone.html'), 'utf8');
    assert.match(phone, /<h3>Reprint a name tag<\/h3>/);
    const one = help.problems.find((p) => p.id === 'one').steps.join(' ');
    assert.match(one, /Tap the child's name/);
    assert.doesNotMatch(one, /Tap \[\[reprint\]\]/);
  });
});

describe('one word per thing in the app\'s own windows, tray and messages (one-family-2)', () => {
  // The app says "this computer", never "this PC" or "this laptop", and "the
  // check-in website", never "the sync service" and never "the church service" (two people who read it for the
  // first time took "the church service is not answering" for Sunday worship), and "Screen settings", never
  // "Display settings" (the screen job is "Screen"). Comments are the maintainer's and may use any word.
  const BANNED = /\bthis pc\b|this laptop|print station|name tag printer|sync service|church(\\?['’]s)? service|desk laptop|display settings/i;
  const APP = path.resolve(__dirname, '..');
  const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name === 'test') return [];
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return /\.(js|cjs|mjs|jsx|html)$/.test(e.name) ? [p] : [];
  });
  const withoutComments = (s) => s
    .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ''))
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ''))
    .split('\n').map((l) => l.replace(/(^|[^:'"`\\])\/\/.*$/, '$1')).join('\n');

  it('finds the files it is meant to scan', () => {
    assert.ok(files(APP).length > 40);
  });

  it('no banned word in anything the app shows or says', () => {
    const hits = [];
    for (const f of files(APP)) {
      withoutComments(fs.readFileSync(f, 'utf8')).split('\n').forEach((l, i) => {
        if (BANNED.test(l)) hits.push(`${path.relative(APP, f)}:${i + 1}: ${l.trim().slice(0, 120)}`);
      });
    }
    assert.deepEqual(hits, []);
    assert.doesNotMatch(read('electron-app/static/help.json'), BANNED);
  });

  it('what a volunteer reads on paper has the app\'s word for the check-in website', () => {
    for (const rel of ['docs/NIGHT-OF.md', 'TROUBLESHOOTING.md']) {
      const text = read(rel).replace(/\s+/g, ' ');
      assert.doesNotMatch(text, /(church(['’]s)?|sync|check-in) service\b/i, rel);
      assert.match(text, /the check-in website/, rel);
    }
  });

  it('the scan really catches a banned word and lets a comment through', () => {
    assert.ok(BANNED.test(withoutComments("label: 'Set up this PC'")));
    for (const words of ["'The church service is not answering.'", "'Not reaching the church\\'s service.'"]) assert.ok(BANNED.test(words), words);
    assert.ok(!BANNED.test(withoutComments("// this PC was the old word\nconst a = 1;")));
  });
});

describe('the troubleshooting guide says where the log is (words-1)', () => {
  it('does not claim the app shows no log, and names the Screens log', () => {
    const text = read('TROUBLESHOOTING.md').replace(/\s+/g, ' ');
    assert.doesNotMatch(text, /no log lines/i);
    assert.match(text, /Computers part of .{1,60}Screens: find the row for that computer, then \*Show its log\*/);
    assert.match(text, /For a computer that prints, it is the app's own log/);
    assert.doesNotMatch(text, /display log for a TV is at|Show the display log/i);
    const screens = fs.readFileSync(path.resolve(PRINTER, '..', 'lobby/src/components/settings/screens.jsx'), 'utf8');
    // One true thing: a computer that prints sends the app's own log, so the button does not say "display".
    assert.match(screens, /Show its log/);
    assert.doesNotMatch(screens, /Show the display log/);
    // The page is opened from the check-in laptop or a phone, so the button must not say where the person sits.
    assert.doesNotMatch(screens, /Show this computer’s log/);
    assert.doesNotMatch(text, /Show this computer’s log/);
    // the button is rendered only on computer rows, which sit under the "Computers" heading
    assert.match(screens, /screen\.kind === 'computer' && <DisplayLog/);
    assert.match(screens, /kind: 'computer', title: 'Computers'/);
  });
});

describe('every place that says "I looked at it" says where the button is (words-3)', () => {
  it('the help card IS the button now (13.0); NIGHT-OF and TROUBLESHOOTING give the settings path and the tray item', () => {
    const help = JSON.parse(read('electron-app/static/help.json'));
    const card = help.problems.find((p) => p.id === 'check').steps.join(' ');
    assert.match(card, /Then click \[\[lookedat\]\]\. The note goes away\./);
    // The card shows that button in the step (static/window/page-help.js), and it does it: no path to look for.
    assert.equal(help.names.lookedat.action, 'looked-at-printer');
    assert.equal(help.names.lookedat.where, 'the KVBC Awana window');
    for (const rel of ['docs/NIGHT-OF.md', 'TROUBLESHOOTING.md']) {
      const t = read(rel).replace(/\s+/g, ' ');
      assert.match(t, /\*I looked at it\* \(settings page, Printing, At the laptop\), or click the tray item that says Check the printer/, rel);
    }
    // The tray's own words start with the one phrase the three places use.
    assert.match(fs.readFileSync(path.join(__dirname, '..', 'src', 'station.js'), 'utf8'), /label: `⚠ Check the printer: /);
  });
});
