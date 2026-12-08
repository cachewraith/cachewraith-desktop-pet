/**
 * Settings → General → Updates: one button that checks, then downloads,
 * installs and restarts into the new version.
 */
import { useEffect, useState } from 'react';

import {
  checkForUpdates,
  installUpdateAndRestart,
  loadUpdateSupport,
  useUpdater,
  type UpdaterState,
} from '../../features/updates/updater';
import { getPreference, setPreference } from '../../services/storage/preferences';
import { PixelIcon } from '../ui/PixelIcon';
import { Panel, Row, Switch } from './SettingsUi';

const SEGMENTS = 20;

function statusText(state: UpdaterState): string {
  switch (state.status) {
    case 'idle':
      return 'Check GitHub for a newer version.';
    case 'unsupported':
      return state.reason;
    case 'checking':
      return 'Asking GitHub for the latest release…';
    case 'upToDate':
      return "You're on the latest version.";
    case 'available':
      return `Version ${state.version} is ready. CacheWraith restarts after installing it.`;
    case 'downloading':
      return `Downloading version ${state.version}…`;
    case 'installing':
      return `Installing version ${state.version}. The app will restart.`;
    case 'error':
      return state.message;
  }
}

function UpdateButton({ state }: { state: UpdaterState }) {
  switch (state.status) {
    case 'unsupported':
      return null;
    case 'available':
      return (
        <button type="button" className="primary" onClick={() => void installUpdateAndRestart()}>
          <PixelIcon name="download" size={18} />
          Update &amp; restart
        </button>
      );
    case 'checking':
      return (
        <button type="button" disabled>
          <PixelIcon name="refresh" size={18} />
          Checking…
        </button>
      );
    case 'downloading':
      return (
        <button type="button" disabled>
          <PixelIcon name="download" size={18} />
          {state.progress === null ? 'Downloading…' : `${Math.round(state.progress * 100)}%`}
        </button>
      );
    case 'installing':
      return (
        <button type="button" disabled>
          Installing…
        </button>
      );
    default:
      return (
        <button type="button" onClick={() => void checkForUpdates()}>
          <PixelIcon name="refresh" size={18} />
          Check for updates
        </button>
      );
  }
}

export function UpdatesPanel() {
  const state = useUpdater();
  const [autoCheck, setAutoCheck] = useState(true);

  useEffect(() => {
    void getPreference('autoCheckUpdates').then(setAutoCheck);
    void loadUpdateSupport();
  }, []);

  const toggleAutoCheck = async (enabled: boolean) => {
    setAutoCheck(enabled);
    await setPreference('autoCheckUpdates', enabled);
  };

  const progress = state.status === 'downloading' ? state.progress : null;
  const busy = state.status === 'downloading' || state.status === 'installing';

  return (
    <Panel title="Updates" icon="download">
      <Row
        label={`Version ${__APP_VERSION__}`}
        hint={
          <span
            className={
              state.status === 'error' ? 'update-status update-status-error' : 'update-status'
            }
            role="status"
          >
            {statusText(state)}
          </span>
        }
      >
        <UpdateButton state={state} />
      </Row>

      {busy && (
        <div
          className="update-bar"
          role="progressbar"
          aria-label="Update download"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress === null ? undefined : Math.round(progress * 100)}
        >
          {Array.from({ length: SEGMENTS }, (_, i) => (
            <i
              key={i}
              className={
                state.status === 'installing' ||
                (progress !== null && i < Math.round(progress * SEGMENTS))
                  ? 'seg seg-on'
                  : progress === null
                    ? 'seg seg-wait'
                    : 'seg'
              }
            />
          ))}
        </div>
      )}

      {state.status === 'available' && state.notes && (
        <details className="update-notes">
          <summary>What's new in {state.version}</summary>
          <p>{state.notes}</p>
        </details>
      )}

      {state.status !== 'unsupported' && (
        <Row
          label="Check automatically"
          hint="When Settings opens. Only the latest version number is fetched from GitHub."
          htmlFor="pref-autoupdate"
        >
          <Switch
            id="pref-autoupdate"
            checked={autoCheck}
            onChange={(v) => void toggleAutoCheck(v)}
          />
        </Row>
      )}
    </Panel>
  );
}
