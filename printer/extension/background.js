// Hands a sniffed check-in to the print server on this computer (POST /print,
// loopback only, KVBC Awana's own app). The print server prints the name tag
// (never a second one for the same child tonight), keeps the history row and
// greets the child on the lobby TV through the sync service, which keeps the
// child for the night. This file talks to localhost:3456 ONLY: never to
// TwoTimTwo, never anywhere else.
'use strict';

const PRINT_URL = 'http://localhost:3456/print';
const TRIES = 2;
const RETRY_MS = 3000;

function badge(text, color) {
  try {
    chrome.action?.setBadgeText?.({ text });
    if (color) chrome.action?.setBadgeBackgroundColor?.({ color });
  } catch { /* no action button: fine */ }
}

async function print(child) {
  const body = JSON.stringify({
    firstName: child.firstName, lastName: child.lastName, clubName: child.clubName, clubberId: child.clubberId,
  });
  for (let i = 0; i < TRIES; i++) {
    try {
      const res = await fetch(PRINT_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      // A refusal is final (a duplicate, a bad name): never sent again.
      if (res.status < 500) { badge(res.ok ? '' : '!', '#CF4518'); return; }
    } catch { /* the app is not running yet */ }
    if (i + 1 < TRIES) await new Promise((r) => setTimeout(r, RETRY_MS));
  }
  badge('!', '#CF4518');
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  // Only our own content script on the check-in page.
  if (!msg || msg.type !== 'kvbc-checkin' || !sender || sender.id !== chrome.runtime.id || !sender.tab) return;
  const c = msg.child || {};
  if (!/^\d{1,12}$/.test(String(c.clubberId || '')) || typeof c.firstName !== 'string' || !c.firstName.trim()) return;
  print({
    clubberId: String(c.clubberId),
    firstName: c.firstName.trim().slice(0, 60),
    lastName: String(c.lastName || '').trim().slice(0, 60),
    clubName: String(c.clubName || '').trim().slice(0, 40),
  });
});
