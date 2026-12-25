import React, { useState } from 'react';
import { HEALTH_CHECK_ENDPOINT, HEALTH_CHECK_TIMEOUT } from '../src/constants';
import { Ico } from './home/Icons';
import { StepChip } from './home/Kit';

type ConnectionStatus = 'idle' | 'checking' | 'connected' | 'error';

const INSTALLER_URL = 'https://awana.kvbchurch.org/download/kvbc-awana';

const Step: React.FC<{ n: number; title: string; club: string; children: React.ReactNode }> = ({ n, title, club, children }) => (
  <li className="kv-step-card" data-club={club}>
    <StepChip className="kv-step-card__chip" label="Step" value={String(n)} />
    <h3 className="kv-step-card__title"><span className="kv-sr">Step {n}: </span>{title}</h3>
    <div className="kv-step-card__body">{children}</div>
  </li>
);

const Code: React.FC<{ children: React.ReactNode }> = ({ children }) => <code className="kv-code">{children}</code>;

export const InstallGuide: React.FC = () => {
  const [connStatus, setConnStatus] = useState<ConnectionStatus>('idle');
  const [connDetail, setConnDetail] = useState('');

  const testConnection = async () => {
    setConnStatus('checking');
    setConnDetail('');
    try {
      const res = await fetch(HEALTH_CHECK_ENDPOINT, { signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT) });
      const data = await res.json();
      setConnStatus('connected');
      setConnDetail(`The app answers (version ${data.version}). This does not check the sign-in or the label printer.`);
    } catch {
      setConnStatus('error');
      setConnDetail('The app did not answer. Open this page on the check-in computer and make sure KVBC Awana is running there. A phone or another computer cannot reach it.');
    }
  };

  return (
    <section id="install" className="kv-install" aria-labelledby="install-title">
      <div className="kv-wrap">
        <div className="kv-head">
          <p className="kv-tabkicker">Install</p>
          <h2 className="kv-h2" id="install-title">Set it up in a few minutes</h2>
          <p className="kv-lede">
            A Windows PC and any thermal label printer that takes 4×2 inch labels. One installer, with no
            Node.js and no scripts.
          </p>
          <p className="kv-note">
            <Ico name="shield" />
            <span><strong>An independent tool.</strong> KVBC Awana is not affiliated with or endorsed by
            our registration system. It is a companion made by a church that works alongside their check-in system.</span>
          </p>
        </div>

        <ol className="kv-steps">
          <Step n={1} title="Install the app" club="puggles">
            <p className="kv-steps__cta">
              <a href={INSTALLER_URL} className="kv-btn kv-btn--hot"><Ico name="download" />Download KVBC Awana for Windows</a>
              <span>then run the downloaded file</span>
            </p>
            <div className="kv-callout">
              <p><strong>Windows may show a blue “Windows protected your PC” screen.</strong></p>
              <p>
                That’s SmartScreen being cautious about a new community app. Click{' '}
                <strong>More info</strong>, then <strong>Run anyway</strong>. It only happens on the first install.
              </p>
              <p>
                No <strong>Run anyway</strong> button? Windows 11’s Smart App Control is probably blocking it. Ask a
                director first, then open Windows Security, App &amp; browser control, Smart App Control
                settings, choose Off and run the installer again.
              </p>
            </div>
            <p>
              The app is <strong>KVBC Awana</strong>, one app for every computer at club (it was called
              Club Label Printer until version 9). Its setup asks what this computer is for: choose{' '}
              <strong>Print server</strong> (add <strong>Screen</strong> too if this computer also puts a screen
              on a TV), type the church passphrase, give the computer a name, pick your label printer and
              confirm your church’s check-in address. The app then lives in the system tray (near the
              clock), starts automatically when the PC boots, prints a test label on demand, and{' '}
              <strong>updates itself</strong>, so there are no installers to re-run. A computer that already
              ran Club Label Printer updates to KVBC Awana by itself and stays a print server, with no
              setup to redo.
            </p>
            <p className="kv-small">
              Server not running for any reason? Launch <strong>KVBC Awana</strong> from the desktop
              or Start menu again: every launch checks the server and starts it if it’s down. When it is down, the tray
              menu also shows <strong>Start print server</strong> and the print server window shows <strong>Start Server</strong>.
              (When it is running, the tray item says <strong>Restart print server</strong>.)
            </p>
            <p className="kv-small">
              Settings live at <strong>awana.kvbchurch.org/settings</strong> (the tray’s <strong>Settings page...</strong>{' '}
              opens it): open it in Chrome on this computer and it finds the printer by itself. The print server
              answers only this computer, so Windows has nothing to ask about the network, and phones check in at
              awana.kvbchurch.org/checkin.
            </p>
          </Step>

          <Step n={2} title="Check children in at /checkin" club="sparks">
            <p>
              Check-in happens at <strong>awana.kvbchurch.org/checkin</strong>, in any browser at the desk
              (or on a phone), signed in with the church passphrase. Its label prints on this computer within seconds.
              A child checked in on the registration system’s own page, in this laptop’s Chrome, gets a label too.
            </p>
            <div className="kv-callout kv-callout--tint">
              <p><strong>The check-in extension</strong></p>
              <p>
                The app keeps the KVBC Kids Check-in Extension up to date in Chrome. It watches the registration
                system’s check-in page in this laptop’s browser and prints the tag when someone is checked in there.
                It never reloads the page and never asks that site for anything. A laptop that already had it
                updates by itself (the app restarts Chrome after an update that changes the extension). On a new laptop, load it in Chrome once: open
                {' '}<Code>chrome://extensions</Code>, turn on Developer mode, choose Load unpacked and pick
                {' '}<Code>%APPDATA%\awana-label-printer\chrome-extension</Code>.
              </p>
            </div>
            <p className="kv-small">
              With no internet, nothing checks in or prints: use the registration system’s paper sign-in sheet and
              hand-written tags, and key the sheet into the registration system when the connection is back.
            </p>
          </Step>

          <Step n={3} title="Labels know your roster (automatic)" club="tnt">
            <p>
              The church’s check-in service reads your club roster and completed books and seals them
              to this computer, which unlocks allergy icons, birthday cakes, handbook groups, trophy bands
              and the no-photo flag. Only the printing computers can open them.
            </p>
            <p className="kv-small">
              A “no” in the registration system’s photo-release column prints a crossed-out camera on that child’s label,
              so volunteers know not to photograph them. Unknown children still get a basic label; nothing
              ever crashes.
            </p>
          </Step>

          <Step n={4} title="Test the connection" club="journey">
            <p>On the check-in computer, check that the app is running. This does not check the sign-in or the label printer:</p>
            <div className="kv-conn">
              <button type="button" onClick={testConnection} disabled={connStatus === 'checking'} className="kv-btn kv-btn--line">
                {connStatus === 'checking' ? 'Checking…' : 'Test connection'}
              </button>
              <span role="status">
                {connStatus === 'connected' && <span className="kv-conn__ok"><Ico name="check" />{connDetail}</span>}
                {connStatus === 'error' && <span className="kv-conn__err"><Ico name="close" />{connDetail}</span>}
              </span>
            </div>
            <p className="kv-small">
              Then check a child in at awana.kvbchurch.org/checkin. A real label should print. (The
              settings page’s test label works too.)
            </p>
          </Step>
        </ol>
      </div>
    </section>
  );
};
