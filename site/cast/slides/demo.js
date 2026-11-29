// The renderer's check page (demo.html, not linked): sample-deck.json drawn by render.js.
import { sanitizeDeck } from '../shared/castSlides.js';
import { fitStage, renderSlide, settleSlide, updateLive } from './render.js';

const q = new URLSearchParams(location.search);
const live = q.get('live') === '1';
// A fixed evening (Wednesday 6:42 pm) so screenshots are the same every time.
const FIXED = new Date(2026, 10, 25, 18, 42, 0).getTime();
const started = Date.now();
const now = () => (live ? Date.now() : FIXED);

/** A stand-in photo for the sample's picture: a store table, drawn on a canvas. */
function storeTable() {
  const c = document.createElement('canvas');
  c.width = 1600;
  c.height = 1000;
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, 1000);
  sky.addColorStop(0, '#d9cbb8');
  sky.addColorStop(1, '#a88f74');
  g.fillStyle = sky;
  g.fillRect(0, 0, 1600, 1000);
  // Bunting.
  const flags = ['#344f3d', '#b9a48e', '#8a3a22', '#f6f2ea'];
  for (let i = 0; i < 16; i += 1) {
    g.fillStyle = flags[i % 4];
    g.beginPath();
    g.moveTo(i * 100, 120 + Math.sin(i / 2) * 10);
    g.lineTo(i * 100 + 100, 120 + Math.sin((i + 1) / 2) * 10);
    g.lineTo(i * 100 + 50, 220);
    g.fill();
  }
  // The table and its prizes.
  g.fillStyle = '#344f3d';
  g.fillRect(150, 640, 1300, 260);
  g.fillStyle = '#2a4032';
  g.fillRect(150, 640, 1300, 30);
  const prize = [['#8a3a22', 260, 120], ['#f6f2ea', 180, 170], ['#b9a48e', 220, 140], ['#3a332a', 160, 200], ['#eee3d7', 240, 110], ['#6e6457', 200, 160]];
  let x = 220;
  for (const [col, w, h] of prize) {
    g.fillStyle = col;
    g.fillRect(x, 640 - h, w * 0.7, h);
    g.fillStyle = 'rgba(255,255,255,.35)';
    g.fillRect(x + 10, 640 - h + 10, w * 0.7 - 20, 14);
    x += w * 0.7 + 40;
  }
  return c.toDataURL('image/png');
}

const ASSETS = {
  alogowhite0001: '../church/kvbc-logo-white.png',
  alogoink000001: '../church/kvbc-logo.png',
  astoretable001: storeTable(),
};
const assetUrl = (id) => Promise.resolve(ASSETS[id] || '');

const deck = sanitizeDeck(await (await fetch('sample-deck.json')).json());
const slides = deck.slides;
let current = Math.min(Math.max(1, Number(q.get('slide')) || 1), slides.length) - 1;
const thumbW = Number(q.get('thumb')) || 320;
document.documentElement.style.setProperty('--thumb-w', `${thumbW}px`);
if (q.get('only') === 'big') document.body.classList.add('only-big');

const big = document.getElementById('big');
const thumbs = document.getElementById('thumbs');
const opts = (mode) => ({ assetUrl, mode, now, live: live ? { igamecount0001: { endsAt: started + 272500 } } : undefined });
const drawn = [];

function drawBig() {
  const stage = renderSlide(slides[current], opts('edit'));
  big.replaceChildren(stage);
  fitStage(stage, big);
  drawn.push([stage, slides[current], 'edit']);
  thumbs.querySelectorAll('.thumb').forEach((t, i) => t.setAttribute('aria-current', String(i === current)));
  return stage;
}

if (q.get('only') !== 'thumbs') drawBig();
else big.remove();
if (q.get('only') !== 'big') {
  slides.forEach((slide, i) => {
    const b = document.createElement('button');
    b.className = 'thumb';
    b.type = 'button';
    b.setAttribute('aria-label', `Slide ${i + 1}`);
    b.setAttribute('aria-current', String(i === current));
    const n = document.createElement('span');
    n.className = 'thumb-n';
    n.textContent = String(i + 1);
    const stage = renderSlide(slide, opts('thumb'));
    b.append(n, stage);
    thumbs.append(b);
    fitStage(stage, b);
    drawn.push([stage, slide, 'thumb']);
    b.addEventListener('click', () => { current = i; if (big.isConnected) drawBig(); });
  });
} else thumbs.remove();

addEventListener('resize', () => {
  if (big.isConnected && big.firstElementChild) fitStage(/** @type {HTMLElement} */ (big.firstElementChild), big);
  for (const b of thumbs.querySelectorAll('.thumb')) fitStage(/** @type {HTMLElement} */ (b.querySelector('.cs-stage')), b);
});

if (live) {
  const tick = () => {
    for (const [stage, slide, mode] of drawn) if (stage.isConnected) updateLive(stage, slide, opts(mode));
    setTimeout(tick, 250);
  };
  tick();
}

// For the tests and screenshots: every stage fitted, every picture decoded.
window.__slidesReady = (async () => {
  await new Promise((r) => requestAnimationFrame(r)); // the pictures' addresses are set
  await Promise.all(drawn.map(([stage]) => settleSlide(stage)));
  await Promise.all([...document.images].filter((i) => !i.src.startsWith('https://')).map((i) => (i.complete ? null : new Promise((r) => { i.onload = r; i.onerror = r; }))));
  return true;
})();
