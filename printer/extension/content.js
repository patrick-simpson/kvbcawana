// Watches TwoTimTwo's check-in page in this browser (sniff.js has the rules).
// One MutationObserver on the page: no timer, no request, no reload. Each
// child who becomes checked in while the page is open goes to background.js,
// which asks the print server on this computer to print the name tag.
'use strict';

(function () {
  const S = globalThis.KvbcSniff;
  if (!S || !document.querySelector('.clubber[recid]')) return;   // not the check-in page's list
  const sniffer = S.createSniffer();
  const boxes = () => [...document.querySelectorAll('.clubber[recid]')].map(S.readBox);
  sniffer.look(boxes());   // what is already checked in when the page loads is never printed

  let queued = false;
  const check = () => {
    queued = false;
    for (const child of sniffer.look(boxes())) {
      try { chrome.runtime.sendMessage({ type: 'kvbc-checkin', child }); } catch { /* the extension was reloaded: this page is stale */ }
    }
  };
  // Many changes arrive at once when the page redraws: look once per frame.
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(check);
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
})();
