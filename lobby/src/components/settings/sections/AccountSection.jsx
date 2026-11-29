import { useContext, useState } from 'react';
import { useSync } from '../../../hooks/useSync.js';
import { useOverview } from '../../../hooks/useOverview.js';
import { defaultDeviceName, loadDevice, saveDeviceName } from '../../../lib/deviceId.js';
import { ChangePassphraseField, PanelCard, RemoteScreenContext, SettingsPageContext } from '../fields.jsx';
import { ChangeLogCard } from '../ChangeLogCard.jsx';
import { AboutCard } from './StatusSection.jsx';
import SwitchesCard from '../SwitchesCard.jsx';
import { KvbcAwanaCards, SharedSettingsCard, SignInCard, ToolsCard } from './SetupSection.jsx';

/** The name the change log calls this browser (awanaDevice.v1). Saved on Enter or on leaving the field. */
function DeviceCard() {
  const [saved, setSaved] = useState(() => loadDevice().name);
  const [draft, setDraft] = useState(/** @type {string | null} */ (null));
  const [note, setNote] = useState('');
  const value = draft ?? saved;
  const save = () => {
    if (draft == null) return;
    const next = saveDeviceName(draft);
    setSaved(next.name);
    setDraft(null);
    setNote('Saved.');
  };
  return (
    <PanelCard title="This device" tab="var(--brand-trek)">
      <div className="field">
        <label htmlFor="device-name">What the change log calls this device</label>
        <input
          id="device-name" type="text" maxLength={40} autoComplete="off" value={value}
          placeholder={defaultDeviceName()}
          onChange={(e) => { setDraft(e.target.value); setNote(''); }}
          onBlur={save}
          onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
        />
        <span className="hint" role="status">{note ? <strong>{note} </strong> : null}Shown next to every change you make, so the others can tell whose it was. Only this browser keeps it.</span>
      </div>
    </PanelCard>
  );
}

/** The system warning shown above the check-in switches (owner 2026-11-29). */
export const SYSTEM_WARNING = 'These change how the whole system runs. Leave them alone unless you set them up.';

/**
 * System (for the owner), at the bottom of Account & app (owner 2026-11-29:
 * moved out of Tonight). The overview feeds the switches' "what this will
 * break" predictions; it is read only while this section is open.
 */
function SystemCard() {
  const { overview } = useOverview({ enabled: true });
  return (
    <section className="settings-system" data-testid="system-switches" aria-labelledby="settings-system-title">
      <h3 id="settings-system-title" className="settings-subhead">System (for the owner)</h3>
      <p className="hint hint--warn" data-testid="system-warning">{SYSTEM_WARNING}</p>
      <SwitchesCard overview={overview} />
    </section>
  );
}

/**
 * Account & app (docs/SETTINGS-OVERHAUL.md 2.7): sign in, the passphrase, this
 * device's name for the change log, the church-wide settings follow switch
 * (a TV, or a screen opened from the page), the change log, KVBC Awana, this
 * screen's tools (a TV), the trademark line, and last (the page, signed in)
 * System (for the owner): the online check-in switches (owner 2026-11-29).
 */
export function AccountSection({
  form, set, secure, shared, shareStatus, onShareNow, onOpenDebug, onExport, onImport, onResetTally, onReset,
}) {
  const page = useContext(SettingsPageContext);
  const remote = useContext(RemoteScreenContext);
  const sync = useSync();
  return (
    <>
      <SignInCard secure={secure} includePassphrase={false} />
      <PanelCard title="Passphrase" tab="var(--brand-sparks)" scope="screen" keep local>
        <ChangePassphraseField />
        {!sync.signedIn && <p className="hint">Sign in first to change the passphrase.</p>}
      </PanelCard>
      {page && !remote && <DeviceCard />}
      {(!page || remote) && (
        <SharedSettingsCard form={form} set={set} shared={shared} shareStatus={shareStatus} onShareNow={onShareNow} />
      )}
      {page && !remote && <ChangeLogCard />}
      <KvbcAwanaCards />
      {!page && (
        <ToolsCard onOpenDebug={onOpenDebug} onExport={onExport} onImport={onImport} onResetTally={onResetTally} onReset={onReset} />
      )}
      <AboutCard part="legal" />
      {page && !remote && sync.signedIn && <SystemCard />}
    </>
  );
}
