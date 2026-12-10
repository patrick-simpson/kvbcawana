/* ── Send to a TV (owner 2026-12-09; docs/SEND-TO-TV.md) ─────────────
   A phone opening this page gets a small "Send to a TV" button to the phone
   page (awana.kvbchurch.org/tv/send/?screen=journey). The rule and the button
   are the family's one copy (shared/sendToTvButton.js, a byte copy beside this
   script, asked for with this script's own ?v=); it decides itself: never on
   the kiosk (the KVBC Awana app, a mouse, a wide window), never framed, never
   in configure mode. Test seam: window.journeySendToTvModule. */
if (!CONFIGURE_MODE) {
  (() => {
    const own = document.currentScript && document.currentScript.src;
    const url = new URL('shared/sendToTvButton.js', own || new URL('src/schedule.js', window.location.href).href);
    if (own) url.search = new URL(own).search;
    (window.journeySendToTvModule ? Promise.resolve(window.journeySendToTvModule) : import(url.href))
      // zIndex 8: under the chip and gap (9), the corner buttons and video controls (10), Settings (20) and every view
      .then((m) => { if (m && typeof m.mountSendToTvButton === 'function') m.mountSendToTvButton('journey', window, { zIndex: 8 }); })
      .catch(() => { /* no button */ });
  })();
}
