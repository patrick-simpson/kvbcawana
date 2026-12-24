'use strict';
// Turns the feed electron-builder wrote (bare file names) into the one the
// site serves (absolute URLs to the release's assets):
//   node write-feed.cjs INPUT OUTPUT BASE_URL
// Shared by release-app.yml and promote-feed.yml.
const fs = require('fs');
const [input, output, base] = process.argv.slice(2);
if (!input || !output || !base) { console.error('usage: write-feed.cjs INPUT OUTPUT BASE_URL'); process.exit(2); }
const abs = (v) => {
  v = v.trim().replace(/^["\x27]|["\x27]$/g, '');
  return /^https?:\/\//.test(v) ? v : `${base}/${encodeURIComponent(v)}`;
};
const out = fs.readFileSync(input, 'utf8').split('\n').map((line) => {
  const m = line.match(/^(\s*(?:-\s+)?(?:url|path):\s*)(.+?)\s*$/);
  return m ? m[1] + abs(m[2]) : line;
}).join('\n');
fs.writeFileSync(output, out);
