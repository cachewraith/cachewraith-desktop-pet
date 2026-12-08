/**
 * First-run onboarding shown inside the settings window.
 */
import { useState } from 'react';
import { emit } from '@tauri-apps/api/event';

import { savePetName } from '../../features/pet/pet.repository';
import { setAutostartEnabled } from '../../services/autostart/autostart';
import { autostartLabel, usePlatformInfo } from '../../services/platform/platform';
import { setPreference } from '../../services/storage/preferences';
import { AppEvents } from '../../types/events';
import { logger } from '../../utils/logger';
import { PetAnimationPreview } from '../../features/pet-library/components/PetAnimationPreview';
import { getManifest } from '../../features/pet-library/services/pet-asset-loader';
import { DEFAULT_PET_ID } from '../../features/pet-library/types/pet-library.types';
import { PixelIcon, type PixelIconName } from '../ui/PixelIcon';
import { LogLine, Panel, Row, Switch } from './SettingsUi';

const HOWTO: { icon: PixelIconName; title: string; body: string }[] = [
  { icon: 'paw', title: 'Drag', body: 'it anywhere. It remembers its spot.' },
  { icon: 'chat', title: 'Double-click', body: 'to talk.' },
  { icon: 'cursor', title: 'Right-click', body: 'for feed, pet, sleep and more.' },
];

interface OnboardingProps {
  onDone: () => void;
}

export function Onboarding({ onDone }: OnboardingProps) {
  const [name, setName] = useState('CacheWraith');
  const [autostart, setAutostart] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const finish = async () => {
    setBusy(true);
    setMessage(null);
    try {
      if (name.trim()) {
        await savePetName(name);
        await emit(AppEvents.petProfileChanged, null);
      }
      await setPreference('reducedMotion', reducedMotion);
      if (autostart) {
        const actual = await setAutostartEnabled(true).catch((error: unknown) => {
          setMessage(error instanceof Error ? error.message : 'Autostart could not be enabled.');
          return false;
        });
        setAutostart(actual);
      }
      await setPreference('firstRunDone', true);
      onDone();
    } catch (error) {
      logger.error('onboarding', 'finish failed', error);
      setMessage('Something went wrong saving your choices — you can adjust them in Settings.');
      await setPreference('firstRunDone', true).catch(() => undefined);
      onDone();
    } finally {
      setBusy(false);
    }
  };

  const ghost = getManifest(DEFAULT_PET_ID);
  const platform = usePlatformInfo();

  return (
    <section className="onboarding" aria-labelledby="onboarding-heading">
      <div className="onboarding-hero">
        <div className="pet-stage" aria-hidden="true">
          {ghost && (
            <PetAnimationPreview manifest={ghost} animation="celebrate" playing scale={4} />
          )}
        </div>
        <div>
          <p className="section-path" aria-hidden="true">
            ~/crypt/first-boot<span className="blink">_</span>
          </p>
          <h2 id="onboarding-heading">A ghost moved into your taskbar</h2>
          <p className="section-intro">
            It floats above your windows, naps when you are away and cheers when you type.
          </p>
        </div>
      </div>

      <Panel title="How it works" icon="info">
        <ol className="howto">
          {HOWTO.map((step) => (
            <li key={step.title}>
              <PixelIcon name={step.icon} size={18} />
              <span>
                <strong>{step.title}</strong> {step.body}
              </span>
            </li>
          ))}
          <li>
            <PixelIcon name="ghost" size={18} />
            <span>
              <strong>Lost it?</strong> Press <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Space</kbd> or
              use the tray icon near the clock
            </span>
          </li>
        </ol>
      </Panel>

      <Panel title="Set up" icon="sliders">
        <Row label="Name your ghost" htmlFor="onboard-name">
          <input
            id="onboard-name"
            type="text"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
          />
        </Row>
        <Row label={autostartLabel(platform)} htmlFor="onboard-autostart">
          <Switch id="onboard-autostart" checked={autostart} onChange={setAutostart} />
        </Row>
        <Row label="Reduced motion" hint="Calmer, gentler animations." htmlFor="onboard-motion">
          <Switch id="onboard-motion" checked={reducedMotion} onChange={setReducedMotion} />
        </Row>
      </Panel>

      <div className="onboarding-cta">
        <p className="row-hint">
          AI chat is optional and needs your own OpenAI key (usage may cost money). Without one,
          your ghost answers with friendly offline phrases. Set it up later under AI.
        </p>
        <button type="button" className="primary cta" onClick={() => void finish()} disabled={busy}>
          {busy ? 'Saving…' : 'Wake it up'}
          <PixelIcon name="send" size={18} />
        </button>
      </div>
      <LogLine message={message} tone="error" />
    </section>
  );
}
