import { useEffect, useState } from 'react';

import {
  AiServiceError,
  clearApiKey,
  hasApiKey,
  setApiKey,
  testConnection,
} from '../../services/ai/ai';
import { clearAllChatHistory } from '../../features/chat/chat.repository';
import {
  DEFAULT_AI_MODEL,
  DEFAULT_PERSONALITY,
  getPreference,
  setPreference,
} from '../../services/storage/preferences';
import { usePlatformInfo } from '../../services/platform/platform';
import { PixelIcon } from '../ui/PixelIcon';
import { LogLine, Panel, Row, SectionHeader, Switch } from './SettingsUi';

export function AiSection() {
  const [aiEnabled, setAiEnabled] = useState(false);
  const [keyPresent, setKeyPresent] = useState(false);
  const [keyDraft, setKeyDraft] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState(DEFAULT_AI_MODEL);
  const [personality, setPersonality] = useState(DEFAULT_PERSONALITY);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const platform = usePlatformInfo();

  useEffect(() => {
    void (async () => {
      setAiEnabled(await getPreference('aiEnabled'));
      setModel(await getPreference('aiModel'));
      setPersonality(await getPreference('aiPersonality'));
      setKeyPresent(await hasApiKey().catch(() => false));
    })();
  }, []);

  const toggleAi = async (enabled: boolean) => {
    setAiEnabled(enabled);
    await setPreference('aiEnabled', enabled);
  };

  const saveKey = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await setApiKey(keyDraft);
      setKeyDraft('');
      setKeyPresent(true);
      setMessage(`API key saved to the ${platform.keystore}.`);
    } catch (error) {
      setMessage(error instanceof AiServiceError ? error.message : 'Could not save the key.');
    } finally {
      setBusy(false);
    }
  };

  const removeKey = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await clearApiKey();
      setKeyPresent(false);
      setMessage('API key removed.');
    } catch (error) {
      setMessage(error instanceof AiServiceError ? error.message : 'Could not remove the key.');
    } finally {
      setBusy(false);
    }
  };

  const saveModel = async () => {
    const trimmed = model.trim() || DEFAULT_AI_MODEL;
    setModel(trimmed);
    await setPreference('aiModel', trimmed);
    setMessage('Model saved.');
  };

  const savePersonality = async () => {
    const value = personality.trim() || DEFAULT_PERSONALITY;
    setPersonality(value);
    await setPreference('aiPersonality', value);
    setMessage('Personality saved.');
  };

  const runTest = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await testConnection(model.trim() || DEFAULT_AI_MODEL);
      setMessage('Connection works! CacheWraith can reach OpenAI.');
    } catch (error) {
      setMessage(
        error instanceof AiServiceError ? `Error: ${error.message}` : 'The connection test failed.'
      );
    } finally {
      setBusy(false);
    }
  };

  const doClearHistory = async () => {
    setConfirmClear(false);
    try {
      await clearAllChatHistory();
      setMessage('Chat history cleared.');
    } catch {
      setMessage('Could not clear the chat history.');
    }
  };

  return (
    <section aria-labelledby="ai-heading">
      <SectionHeader
        id="ai-heading"
        path="ai"
        title="AI"
        intro="Optional. Without a key your pet still chats using friendly offline replies."
      />

      <div className="notice">
        <PixelIcon name="info" size={18} />
        <p>
          Uses your own OpenAI API key, which OpenAI may bill you for. The key is stored in the{' '}
          {platform.keystore}, never in files or the database, and requests go straight from this
          app to OpenAI.
        </p>
      </div>

      <Panel title="Connection" icon="key">
        <Row label="AI-powered replies" htmlFor="ai-enabled">
          <Switch id="ai-enabled" checked={aiEnabled} onChange={(v) => void toggleAi(v)} />
        </Row>
        <Row
          label="API key"
          htmlFor="ai-key"
          stack
          hint={
            <span className={keyPresent ? 'status-chip status-ok' : 'status-chip'}>
              <PixelIcon name={keyPresent ? 'check' : 'lock'} size={18} />
              {keyPresent ? 'Key saved' : 'No key yet'}
            </span>
          }
        >
          <div className="inline-field">
            <input
              id="ai-key"
              type={showKey ? 'text' : 'password'}
              value={keyDraft}
              onChange={(e) => setKeyDraft(e.target.value)}
              placeholder={keyPresent ? 'Enter a new key to replace it' : 'sk-…'}
              autoComplete="off"
              spellCheck={false}
            />
            <button
              type="button"
              className="icon-only"
              onClick={() => setShowKey((v) => !v)}
              aria-label={showKey ? 'Hide API key' : 'Show API key'}
              aria-pressed={showKey}
              title={showKey ? 'Hide API key' : 'Show API key'}
            >
              <PixelIcon name={showKey ? 'eyeClosed' : 'eye'} size={18} />
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => void saveKey()}
              disabled={busy || !keyDraft.trim()}
            >
              Save key
            </button>
            {keyPresent && (
              <button
                type="button"
                className="danger"
                onClick={() => void removeKey()}
                disabled={busy}
              >
                Remove
              </button>
            )}
          </div>
        </Row>
        <Row label="Model" htmlFor="ai-model" hint={`Default: ${DEFAULT_AI_MODEL}`}>
          <div className="inline-field">
            <input
              id="ai-model"
              type="text"
              value={model}
              spellCheck={false}
              onChange={(e) => setModel(e.target.value)}
            />
            <button type="button" onClick={() => void saveModel()}>
              Save
            </button>
          </div>
        </Row>
        <Row label="Test" hint="Sends one tiny request with your key.">
          <button type="button" onClick={() => void runTest()} disabled={busy || !keyPresent}>
            <PixelIcon name="send" size={18} />
            {busy ? 'Working…' : 'Test connection'}
          </button>
        </Row>
      </Panel>

      <Panel title="Personality" icon="ghost">
        <Row
          label="System prompt"
          htmlFor="ai-personality"
          hint="How your pet talks. The pet's own character is added on top."
          stack
        >
          <textarea
            id="ai-personality"
            className="mono-area"
            value={personality}
            rows={6}
            onChange={(e) => setPersonality(e.target.value)}
          />
          <div className="row-actions">
            <button type="button" onClick={() => void savePersonality()}>
              Save personality
            </button>
            <button
              type="button"
              className="ghost-button"
              onClick={() => setPersonality(DEFAULT_PERSONALITY)}
            >
              <PixelIcon name="refresh" size={18} />
              Restore default
            </button>
          </div>
        </Row>
      </Panel>

      <Panel title="History" icon="chat" tone="danger">
        <Row label="Chat history" hint="Deletes every saved conversation.">
          {!confirmClear ? (
            <button type="button" className="danger" onClick={() => setConfirmClear(true)}>
              <PixelIcon name="trash" size={18} />
              Clear…
            </button>
          ) : (
            <span
              className="confirm-row"
              role="alertdialog"
              aria-label="Confirm clearing chat history"
            >
              Delete all conversations?
              <button type="button" className="danger-solid" onClick={() => void doClearHistory()}>
                Yes, delete
              </button>
              <button type="button" onClick={() => setConfirmClear(false)}>
                Cancel
              </button>
            </span>
          )}
        </Row>
      </Panel>

      <LogLine message={message} tone={message?.startsWith('Error') ? 'error' : undefined} />
    </section>
  );
}
