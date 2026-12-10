import React from 'react';
import ReactDOM from 'react-dom/client';
// Bundled fonts (no CDN) so the display looks right even on a church
// network that blocks or throttles font hosts. The three brand voices
// (shared/brand/README.md): Paytone One shouts (--font-shout) and Londrina Solid labels
// (--font-condensed; the 400 cut only, which is already bold, so no CSS
// weight can reach for the much fatter 900). Both are @font-face rules in
// app.css on the kit's own full font files, never an @fontsource subset,
// because each license reserves the font's name. Figtree is read
// (--font-body) and comes from @fontsource: its license reserves no name.
import '@fontsource-variable/figtree';
// Baloo 2 stays for good: it backs the shout stack for Devanagari, the one
// script a name may use that Paytone One lacks and a chunky face still draws,
// and the browser only fetches that subset when such a name appears.
import '@fontsource-variable/baloo-2';
// The posters' body face (--promo-font-body, the .promo-slide root rule).
// The fall posters' other two faces, Oswald and Lilita One, went with them
// (2026-11-11).
import '@fontsource-variable/nunito';
import App from './App.jsx';
import { RootErrorBoundary } from './components/RootErrorBoundary.jsx';
import { forgetPresentationKey } from './lib/forgetPresentationKey.js';
import { mountSendToTvButton } from '../../shared/sendToTvButton.js';
import { startTvFrame } from './lib/tvFrame.js';
import './styles/app.css';

// Jelly UI web components (<jelly-theme>, <jelly-button>, …), vendored
// locally in public/vendor/ so the always-on display never depends on
// jelly-ui.com being up (see public/vendor/README.md). It's an ES module
// served straight from public/ — resolved against the page URL (works
// under any deploy base) and deliberately NOT bundled (@vite-ignore).
// Custom elements upgrade in place whenever the module lands, so the
// render below never waits on it.
import(/* @vite-ignore */ new URL('vendor/jelly-ui.js', document.baseURI).href);

// The archived presentation's saved history key, left on the lobby computer: gone
// (src/lib/forgetPresentationKey.js; owner 2026-11-09).
forgetPresentationKey();

// Offline shell: cache-first for hashed assets and shared/ club art,
// network-first for HTML/JSON (see src/sw.js — emitted with a per-build
// cache version). Production only; failures are the pre-SW status quo.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// Send to a TV (owner 2026-12-09; docs/SEND-TO-TV.md): a phone opening the lobby
// gets a small button to the phone page; never on a TV, in the app, framed, in
// configure mode or on the settings page (this bundle is settings.html too).
// On a phone the lobby is the TV picture scaled down (src/lib/tvFrame.js), and the
// button sits in a letterbox bar beside or under it, never over it.
startTvFrame(window);
mountSendToTvButton('lobby', window, { zIndex: 20, frame: true }); // panels (100) still cover it

// <jelly-theme> scopes the Jelly UI design tokens to the app (mode="auto"
// follows the OS light/dark preference). It renders display:contents —
// layout-neutral, paints nothing — so the signage stage is unaffected.
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <RootErrorBoundary>
      <jelly-theme mode="auto">
        <App />
      </jelly-theme>
    </RootErrorBoundary>
  </React.StrictMode>,
);
