import React from 'react';
import ReactDOM from 'react-dom/client';
import App, { ErrorBoundary } from './App.jsx';
import './index.css';
import { mountSendToTvButton } from '../../../shared/sendToTvButton.js';

// Offline shell shared with the signage page — cache-first club art
// means a network blip mid-club never degrades logos to text badges.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// Send to a TV (owner 2026-12-09; docs/SEND-TO-TV.md): a phone opening the projector
// gets a small button to the phone page (never on the projector itself or in the app).
mountSendToTvButton('projector');

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Could not find root element to mount to');
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
