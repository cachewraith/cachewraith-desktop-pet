import { useEffect, useState } from 'react';
import { emit } from '@tauri-apps/api/event';

import { clearActivities } from '../../features/pet/pet.repository';
import {
  databaseLocation,
  exportPetData,
  importPetData,
  wipeAllData,
} from '../../services/database/data';
import { notify } from '../../services/notifications/notifications';
import { AppEvents } from '../../types/events';
import { errorMessage } from '../../utils/errors';
import { logger } from '../../utils/logger';
import { PixelIcon } from '../ui/PixelIcon';
import { LogLine, Panel, Row, SectionHeader } from './SettingsUi';

export function DataSection() {
  const [dbLocation, setDbLocation] = useState('…');
  const [exportText, setExportText] = useState('');
  const [importText, setImportText] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);

  useEffect(() => {
    void databaseLocation()
      .then(setDbLocation)
      .catch(() => setDbLocation('(could not determine the database location)'));
  }, []);

  const doExport = async () => {
    setMessage(null);
    try {
      const json = await exportPetData();
      setExportText(json);
      try {
        await navigator.clipboard.writeText(json);
        setMessage('Export copied to the clipboard (and shown below).');
      } catch {
        setMessage('Export shown below — copy it manually.');
      }
    } catch (error) {
      logger.error('settings', 'export failed', error);
      setMessage('Could not export the pet data.');
    }
  };

  const doImport = async () => {
    setMessage(null);
    try {
      const summary = await importPetData(importText);
      await emit(AppEvents.petProfileChanged, null);
      setImportText('');
      setMessage(`Imported "${summary.name}" (level ${summary.level}).`);
    } catch (error) {
      logger.warn('settings', 'import rejected', error);
      setMessage(`Import rejected: ${errorMessage(error, 'the data could not be imported.')}`);
    }
  };

  const doClearActivities = async () => {
    try {
      await clearActivities();
      setMessage('Activity history cleared.');
    } catch {
      setMessage('Could not clear the activity history.');
    }
  };

  const doWipe = async () => {
    setConfirmWipe(false);
    try {
      await wipeAllData();
      await emit(AppEvents.petProfileChanged, null);
      setMessage('All local data was reset.');
    } catch (error) {
      logger.error('settings', 'wipe failed', error);
      setMessage('Could not reset all data.');
    }
  };

  const testNotification = async () => {
    const sent = await notify('test', 'CacheWraith', 'Notifications are working! Boo.');
    setMessage(sent ? 'Test notification sent.' : 'Notification not sent (permission or setting).');
  };

  return (
    <section aria-labelledby="data-heading">
      <SectionHeader
        id="data-heading"
        path="data"
        title="Data"
        intro="Everything lives on this computer. Back it up, move it, or wipe it."
      />

      <div className="notice">
        <PixelIcon name="floppy" size={18} />
        <p>
          Database: <code className="path-code">{dbLocation}</code>
        </p>
      </div>

      <Panel title="Export" icon="upload">
        <Row label="Pet backup" hint="Copies a JSON snapshot of your pet to the clipboard.">
          <div className="row-actions">
            <button type="button" className="primary" onClick={() => void doExport()}>
              <PixelIcon name="upload" size={18} />
              Export JSON
            </button>
            <button type="button" className="ghost-button" onClick={() => void testNotification()}>
              <PixelIcon name="bell" size={18} />
              Test notification
            </button>
          </div>
        </Row>
        {exportText && (
          <textarea
            className="data-textarea mono-area"
            readOnly
            value={exportText}
            rows={8}
            aria-label="Exported pet data"
          />
        )}
      </Panel>

      <Panel title="Import" icon="download">
        <Row
          label="Restore a backup"
          htmlFor="data-import"
          hint="Paste a CacheWraith export. It is validated before anything is written."
          stack
        >
          <textarea
            id="data-import"
            className="data-textarea mono-area"
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={7}
            placeholder={'{ "format": "cachewraith-export", … }'}
            spellCheck={false}
          />
          <div className="row-actions">
            <button type="button" onClick={() => void doImport()} disabled={!importText.trim()}>
              <PixelIcon name="download" size={18} />
              Validate &amp; import
            </button>
          </div>
        </Row>
      </Panel>

      <Panel title="Maintenance" icon="trash" tone="danger">
        <Row label="Activity history" hint="Forget the log of feeds, pets and naps.">
          <button type="button" onClick={() => void doClearActivities()}>
            Clear history
          </button>
        </Row>
        <Row label="Reset everything" hint="Chats, activities and pet progress.">
          {!confirmWipe ? (
            <button type="button" className="danger" onClick={() => setConfirmWipe(true)}>
              Reset all…
            </button>
          ) : (
            <span className="confirm-row" role="alertdialog" aria-label="Confirm full reset">
              Delete all local data?
              <button type="button" className="danger-solid" onClick={() => void doWipe()}>
                Yes, reset
              </button>
              <button type="button" onClick={() => setConfirmWipe(false)}>
                Cancel
              </button>
            </span>
          )}
        </Row>
      </Panel>

      <LogLine
        message={message}
        tone={message && /rejected|Could not|not sent/.test(message) ? 'error' : undefined}
      />
    </section>
  );
}
