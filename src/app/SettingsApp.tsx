/**
 * Settings window ("crypt console"): a sidebar with the active pet and an
 * inventory-style section list, plus first-run onboarding.
 */
import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';

import { AboutSection } from '../components/settings/AboutSection';
import { AiSection } from '../components/settings/AiSection';
import { DataSection } from '../components/settings/DataSection';
import { GeneralSection } from '../components/settings/GeneralSection';
import { Onboarding } from '../components/settings/Onboarding';
import { PetSection } from '../components/settings/PetSection';
import { PixelIcon, type PixelIconName } from '../components/ui/PixelIcon';
import { PetAnimationPreview } from '../features/pet-library/components/PetAnimationPreview';
import { PetLibrarySection } from '../features/pet-library/components/PetLibrarySection';
import { useActivePetManifest } from '../features/pet-library/useActivePetManifest';
import { checkForUpdates, useUpdater } from '../features/updates/updater';
import { getPreference } from '../services/storage/preferences';
import { AppEvents } from '../types/events';

type SectionName = 'general' | 'pet' | 'library' | 'ai' | 'data' | 'about';

const SECTIONS: { id: SectionName; label: string; icon: PixelIconName }[] = [
  { id: 'general', label: 'General', icon: 'sliders' },
  { id: 'pet', label: 'Pet', icon: 'paw' },
  { id: 'library', label: 'Pet Library', icon: 'cartridge' },
  { id: 'ai', label: 'AI', icon: 'chip' },
  { id: 'data', label: 'Data', icon: 'floppy' },
  { id: 'about', label: 'About', icon: 'info' },
];

export default function SettingsApp() {
  const [section, setSection] = useState<SectionName>('general');
  const [firstRun, setFirstRun] = useState<boolean | null>(null);
  const activePet = useActivePetManifest();
  const updater = useUpdater();

  // Quiet background check once per Settings session (can be turned off).
  useEffect(() => {
    if (firstRun !== false) return;
    void getPreference('autoCheckUpdates').then((enabled) => {
      if (enabled) void checkForUpdates({ silent: true });
    });
  }, [firstRun]);

  useEffect(() => {
    void getPreference('firstRunDone').then((done) => setFirstRun(!done));
  }, []);

  useEffect(() => {
    const unlisten = listen<string>(AppEvents.openSettingsSection, (event) => {
      const target = event.payload;
      if (SECTIONS.some((s) => s.id === target)) {
        setSection(target as SectionName);
      }
    });
    return () => {
      unlisten.then((fn) => fn()).catch(() => undefined);
    };
  }, []);

  if (firstRun === null) {
    return <main className="console" aria-busy="true" />;
  }

  if (firstRun) {
    return (
      <main className="console console-onboarding">
        <Onboarding onDone={() => setFirstRun(false)} />
      </main>
    );
  }

  return (
    <div className="console">
      <aside className="console-side">
        <div className="console-brand">
          <div className="brand-stage" title={activePet?.name}>
            {activePet && <PetAnimationPreview manifest={activePet} playing scale={2} />}
          </div>
          <div className="brand-text">
            <span className="brand-name">CacheWraith</span>
            <span className="brand-sub">v{__APP_VERSION__}</span>
          </div>
        </div>

        <nav className="console-nav" aria-label="Settings sections">
          {SECTIONS.map((s) => {
            const active = section === s.id;
            return (
              <button
                key={s.id}
                type="button"
                className={active ? 'nav-item nav-item-active' : 'nav-item'}
                aria-current={active ? 'page' : undefined}
                aria-label={s.label}
                title={s.label}
                onClick={() => setSection(s.id)}
              >
                <PixelIcon name="cursor" size={18} className="nav-cursor" />
                <PixelIcon name={s.icon} size={18} />
                <span>{s.label}</span>
              </button>
            );
          })}
        </nav>

        {updater.status === 'available' && (
          <button
            type="button"
            className="update-chip"
            onClick={() => setSection('general')}
            title={`Version ${updater.version} is available`}
            aria-label={`Update to version ${updater.version}`}
          >
            <PixelIcon name="download" size={18} />
            <span>Update {updater.version}</span>
          </button>
        )}

        <p className="console-foot">
          <kbd>Ctrl</kbd>
          <kbd>Shift</kbd>
          <kbd>Space</kbd>
          <span>toggle pet</span>
        </p>
      </aside>

      <main className="console-main">
        <div className="console-content" key={section}>
          {section === 'general' && <GeneralSection />}
          {section === 'pet' && <PetSection />}
          {section === 'library' && <PetLibrarySection />}
          {section === 'ai' && <AiSection />}
          {section === 'data' && <DataSection />}
          {section === 'about' && <AboutSection />}
        </div>
      </main>
    </div>
  );
}
