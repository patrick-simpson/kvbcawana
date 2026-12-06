// Club email: the header picture of each look (owner 2026-11-14), saved to
// site/tools/email/art/<name>.png, 1200 x 300 (shown 600 wide). Since 2026-12-05 (owner:
// "Both. Make sure it's high quality") each header is a watercolour painted in Krita,
// scripts/email-art/painted/<name>.png (the club's plate colour as a wash, its wave as a
// wet wash, a painted sparkle, ring and dot; made by paint-headers.py, see its top), with
// the club's white mark from the brand kit (shared/brand/logos/) set on it here.
// The pictures are COMMITTED: an email can only show a picture that is a plain file on
// the site, and mail apps do not draw SVG. Run this by hand after a mark or a painting
// changes:
//
//   cd lobby && npm ci && npx playwright install chromium   (once; it has Playwright)
//   node ../scripts/email-art/make.mjs
//
// The looks themselves (colours, the rest of the email) are site/tools/email/mailhtml.js.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const KIT = path.join(ROOT, 'shared', 'brand');
const OUT = path.join(ROOT, 'site', 'tools', 'email', 'art');
const { chromium } = createRequire(path.join(process.cwd(), 'x.js'))('playwright');
const svg = (rel) => fs.readFileSync(path.join(KIT, rel), 'utf8').replace(/<\?xml[^>]*>/, '');
const painted = (art) => `data:image/png;base64,${fs.readFileSync(path.join(HERE, 'painted', `${art}.png`)).toString('base64')}`;

/** Each look: its file name, its mark and the mark's width in a 600 px header. */
const LOOKS = [
  { art: 'awana', logo: 'kvbc-awana-two-line-white', logoW: 300 },
  ...[['puggles', 150], ['cubbies', 190], ['sparks', 178], ['tnt', 92], ['trek', 210], ['journey', 250]]
    .map(([kit, logoW]) => ({ art: kit, logo: `${kit}-white`, logoW })),
];

function headerHtml(look) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; } html, body { margin: 0; }
    .h { position: relative; width: 600px; height: 150px; overflow: hidden; background: url(${painted(look.art)}) 0 0 / 600px 150px no-repeat; }
    .logo { position: absolute; left: 34px; top: 50%; translate: 0 -54%; width: ${look.logoW}px; } .logo svg { display: block; width: 100%; height: auto; }
  </style></head><body><div class="h">
    <div class="logo">${svg(`logos/${look.logo}.svg`)}</div>
  </div></body></html>`;
}

fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 600, height: 150 }, deviceScaleFactor: 2 });
for (const look of LOOKS) {
  await page.setContent(headerHtml(look));
  await page.screenshot({ path: path.join(OUT, `${look.art}.png`), clip: { x: 0, y: 0, width: 600, height: 150 } });
  console.log('drew', `${look.art}.png`);
}
await browser.close();
