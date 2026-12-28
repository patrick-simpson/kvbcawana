// The Grand Prix pages' share preview (owner 2026-12-12): what Facebook, Messenger, iMessage, X and
// the like show when someone pastes awana.kvbchurch.org/grandprix/ (or the FAQ). Open Graph and a
// Twitter card, added to both pages' <head> by site/build.mjs. The pictures are the owner's approved
// red poster (Design C) laid out at 1200x630 and 1200x1200, made outside the repo with the
// official logo art (C:\Users\User\previews\gp-share.mjs) and committed here in share/. They are
// served for good (Cache-Control immutable, site/build.mjs): a changed picture gets a NEW FILE NAME.
// Absolute https addresses: a crawler never resolves a relative one.

export const SHARE_ORIGIN = 'https://awana.kvbchurch.org';
export const SHARE_TITLE = 'Awana Grand Prix 2027 sign-up';
export const SHARE_DESCRIPTION = 'Family race day is Saturday, March 20th, at 2:00 p.m. at Kennebec Valley Baptist Church. Sign up by February 27th.';
export const SHARE_ALT = 'Awana Grand Prix. Family race day at Kennebec Valley Baptist Church, March 20th, Saturday at 2:00 p.m. Free for kids. Adults League After the Kids. Sign up by February 27th at awana.kvbchurch.org/grandprix.';
/** The pictures, biggest-first by what a card wants: the wide one leads (Facebook and X take the first). */
export const SHARE_IMAGES = [
  { file: 'grand-prix-2027-family-1200x630.jpg', width: 1200, height: 630, type: 'image/jpeg' },
  { file: 'grand-prix-2027-family-1200x1200.jpg', width: 1200, height: 1200, type: 'image/jpeg' },
];
/** Where they are served (site/build.mjs copies site/grandprix/share/ there). */
export const SHARE_PATH = '/grandprix/share/';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The tags for one page. @param {string} pagePath e.g. '/grandprix/' or '/grandprix/faq/' */
export function shareMeta(pagePath) {
  const url = `${SHARE_ORIGIN}${pagePath}`;
  const tag = (attr, key, value) => `  <meta ${attr}="${key}" content="${esc(value)}">`;
  const lines = [
    tag('property', 'og:type', 'website'),
    tag('property', 'og:site_name', 'KVBC Awana'),
    tag('property', 'og:title', SHARE_TITLE),
    tag('property', 'og:description', SHARE_DESCRIPTION),
    tag('property', 'og:url', url),
    tag('property', 'og:locale', 'en_US'),
  ];
  for (const im of SHARE_IMAGES) {
    lines.push(
      tag('property', 'og:image', `${SHARE_ORIGIN}${SHARE_PATH}${im.file}`),
      tag('property', 'og:image:type', im.type),
      tag('property', 'og:image:width', String(im.width)),
      tag('property', 'og:image:height', String(im.height)),
      tag('property', 'og:image:alt', SHARE_ALT),
    );
  }
  lines.push(
    tag('name', 'twitter:card', 'summary_large_image'),
    tag('name', 'twitter:title', SHARE_TITLE),
    tag('name', 'twitter:description', SHARE_DESCRIPTION),
    tag('name', 'twitter:image', `${SHARE_ORIGIN}${SHARE_PATH}${SHARE_IMAGES[0].file}`),
    tag('name', 'twitter:image:alt', SHARE_ALT),
  );
  return `  <link rel="canonical" href="${esc(url)}">\n${lines.join('\n')}\n`;
}

/** The page's HTML with the tags put in just before </head> (once). @param {string} html @param {string} pagePath */
export function withShareMeta(html, pagePath) {
  if (!html.includes('</head>')) throw new Error('withShareMeta: no </head>');
  return html.replace('</head>', `${shareMeta(pagePath)}</head>`);
}
