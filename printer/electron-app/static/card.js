// The small card's page (src/corner-card.js). It draws what it is told, with words it was given, and
// sends back the name of the button pressed. It never asks for focus: its window cannot take it.
(() => {
  const $ = (id) => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';
  // Each picture has its own SHAPE, so no card depends on its color: a printer with a bar across it
  // (cannot print), a padlock (signed out), a printer with a question mark (look), a star (news).
  const PICTURES = {
    printer: '<rect x="9" y="17" width="26" height="15" rx="3" fill="#fff"/><rect x="14" y="8" width="16" height="10" rx="1.5" fill="#fff" opacity=".85"/><rect x="14" y="27" width="16" height="9" rx="1.5" fill="#231F20"/>',
    lock: '<rect x="11" y="20" width="22" height="16" rx="3" fill="#231F20"/><path d="M15 20v-5a7 7 0 0 1 14 0v5" fill="none" stroke="#231F20" stroke-width="3.5"/>',
    star: '<path d="M22 6l4.6 10.2L38 17.6l-8.4 7.7L32 36.4 22 30.8 12 36.4l2.4-11.1L6 17.6l11.4-1.4z" fill="#fff"/>',
  };
  // The sign in the corner of the picture, by tone: a bar across (cannot), a question mark (look at it).
  const SIGNS = {
    bad: '<circle cx="35" cy="35" r="9" fill="#231F20"/><path d="M30.5 30.5l9 9M39.5 30.5l-9 9" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>',
    look: '',
    good: '',
  };
  function draw(card) {
    const sign = card.picture === 'printer' ? (card.kind === 'check' ? '<circle cx="35" cy="35" r="9" fill="#231F20"/><text x="35" y="39.5" text-anchor="middle" font-size="13" font-weight="800" fill="#fff" font-family="Figtree, Segoe UI, sans-serif">?</text>' : SIGNS[card.tone]) : '';
    $('pane').innerHTML = `<svg viewBox="0 0 44 44" xmlns="${NS}">${PICTURES[card.picture] || PICTURES.printer}${sign}</svg>`;
  }
  function show(card) {
    $('card').dataset.tone = card.tone || 'bad';
    // A narrow screen gets the flat card: the sentence and the two buttons, no small line.
    $('card').classList.toggle('flat', card.flat === true);
    $('txt').setAttribute('role', card.tone === 'bad' ? 'alert' : 'status');
    draw(card);
    $('title').textContent = card.title || '';
    $('body').textContent = card.body || '';
    const main = $('main');
    main.hidden = !card.main;
    main.textContent = card.main ? card.main.label : '';
    $('later').textContent = card.later || '';
    $('later').hidden = !card.later;
    // The window is as tall as the card, and never taller than 150.
    setTimeout(() => window.corner.size(Math.ceil($("card").getBoundingClientRect().height)), 20);
  }
  $('main').addEventListener('click', () => window.corner.press('main'));
  $('later').addEventListener('click', () => window.corner.press('later'));
  window.corner.onShow(show);
})();
