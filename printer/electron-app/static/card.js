// The small card's page (src/corner-card.js). It draws what it is told, with words it was given, and
// sends back the name of the button pressed. It never asks for focus: its window cannot take it.
(() => {
  const $ = (id) => document.getElementById(id);
  // The picture is static/card-art.js's: the thing as it is, standing on a paint splat in the color of the trouble.
  function draw(card) {
    $('pane').innerHTML = window.cardArt.svg(card.picture, card.tone, card.kind);
  }
  function show(card) {
    $('card').dataset.tone = card.tone || 'bad';
    // A narrow screen gets the flat card: no picture, so the words keep the whole width: the sentence, the small line and the two buttons.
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
