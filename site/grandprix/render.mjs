// Build-time drawing for the Grand Prix pages (site/build.mjs): the sign-up page's live spans
// filled with the season's defaults, its rules, the torn band's edge, and the whole FAQ page.
// Static HTML out: the pages need no script to read (the sign-up form itself does).
import { FAQ, RULES, publishedFaq, wordsHtml } from './content.mjs';

/**
 * The torn paper edge of the black band (a diagonal from the left side to the top, ragged),
 * as an SVG path in a 0 0 400 300 box. Seeded, so every build draws the same edge.
 */
export function tearPath(seed = 7) {
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const pts = [];
  // From (0, 230) up to (400, 40): a line with small ragged bites.
  const n = 46;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = t * 400;
    const y = 230 - t * 190;
    const jag = (rnd() - 0.5) * 16 + (i % 2 ? 5 : -5);
    pts.push(`${x.toFixed(1)},${(y + jag).toFixed(1)}`);
  }
  return `M0,0 L400,0 L400,40 L${pts.reverse().join(' L')} L0,230 Z`;
}

/** A starburst's points (an SVG polygon in a 0 0 200 200 box). @param {number} spikes */
export function starburst(spikes = 16) {
  const out = [];
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 ? 80 : 98;
    const a = (Math.PI * i) / spikes - Math.PI / 2;
    out.push(`${(100 + r * Math.cos(a)).toFixed(1)},${(100 + r * Math.sin(a)).toFixed(1)}`);
  }
  return out.join(' ');
}

/** The rules disclosure's body. @param {Record<string, string>} tokens */
export function rulesHtml(tokens) {
  return RULES.map((g) => `<h3>${wordsHtml(g.title, tokens)}</h3>\n<ul>${g.items.map((i) => `<li>${wordsHtml(i, tokens)}</li>`).join('')}</ul>`).join('\n');
}

/**
 * The sign-up page: every empty `<span data-gp="x"></span>` filled with the default, the rules
 * and the drawings put in.
 * @param {string} html @param {Record<string, string>} tokens
 */
export function signupPage(html, tokens) {
  return html
    .replace(/<span data-gp="(\w+)"><\/span>/g, (m, k) => {
      if (!(k in tokens)) throw new Error(`grandprix page: unknown token ${k}`);
      return `<span data-gp="${k}">${tokens[k].replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] || c)}</span>`;
    })
    .replace('<!--GP:RULES-->', rulesHtml(tokens))
    .replaceAll('<!--GP:TEAR-->', tearPath())
    .replaceAll('<!--GP:STAR-->', starburst());
}

/** The FAQ page (awana.kvbchurch.org/grandprix/faq/). @param {Record<string, string>} tokens */
export function faqPage(tokens) {
  const items = publishedFaq();
  const jump = items.map((f) => `<li><a href="#${f.id}">${wordsHtml(f.q, tokens)}</a></li>`).join('\n      ');
  const body = items.map((f) => `
    <details class="faq" id="${f.id}">
      <summary><h2>${wordsHtml(f.q, tokens)}</h2></summary>
      <div class="faq-a">
        ${f.a.filter(Boolean).map((p) => `<p>${wordsHtml(p, tokens)}</p>`).join('\n        ')}
        ${f.list ? `<ul>${f.list.map((i) => `<li>${wordsHtml(i, tokens)}</li>`).join('')}</ul>` : ''}
        <p class="faq-link"><a href="#${f.id}" aria-label="Link to this question">#${f.id}</a></p>
      </div>
    </details>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>Grand Prix questions · KVBC Awana</title>
  <meta name="description" content="Questions and answers about the Awana Grand Prix at Kennebec Valley Baptist Church.">
  <meta name="theme-color" content="#1E1E22">
  <link rel="icon" href="../car.svg" type="image/svg+xml">
  <link rel="stylesheet" href="../gp.css">
  <script type="module" src="../faq.js"></script>
</head>
<body class="gp gp-faq">
  <header class="top top--small">
    <svg class="tear" viewBox="0 0 400 300" preserveAspectRatio="none" aria-hidden="true"><path d="${tearPath()}"/></svg>
    <a class="mark" href="../" aria-label="Awana Grand Prix sign-up">
      <span class="mark-flag" aria-hidden="true"></span>
      <span class="mark-awana">AWANA</span>
      <span class="mark-gp">GRAND PRIX</span>
    </a>
    <nav class="top-nav"><a href="../">Sign up</a></nav>
  </header>
  <main class="faq-main">
    <h1 class="h2"><span class="blue">Grand Prix</span> <span class="red">questions</span></h1>
    <p class="lede">Race day is <strong><span data-gp="raceDay">${tokens.raceDay}</span></strong> at <span data-gp="raceTime">${tokens.raceTime}</span>. Tap a question to open it.</p>
    <nav class="jump" aria-label="Questions">
      <ul>
      ${jump}
      </ul>
    </nav>
    ${body}
    <p class="faq-cta"><a class="btn btn--ink" href="../#signup">Sign up for the Grand Prix</a></p>
  </main>
  <footer class="foot"><span class="checker" aria-hidden="true"></span><p>Kennebec Valley Baptist Church Awana</p></footer>
</body>
</html>
`;
}

/** Every question id, drafts included (for the report). */
export const allFaqIds = () => FAQ.map((f) => f.id);
