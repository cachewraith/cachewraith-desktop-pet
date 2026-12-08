import { useEffect, useState } from 'react';
import { emit } from '@tauri-apps/api/event';

import {
  loadPetProfile,
  resetPetProgress,
  savePetName,
  savePetStats,
} from '../../features/pet/pet.repository';
import {
  applyDelta,
  experienceForLevel,
  INTERACTION_DELTAS,
  moodForStats,
} from '../../features/pet/pet.stats';
import { PetAnimationPreview } from '../../features/pet-library/components/PetAnimationPreview';
import { useActivePetManifest } from '../../features/pet-library/useActivePetManifest';
import type { PetProfile } from '../../features/pet/pet.types';
import { AppEvents } from '../../types/events';
import { errorMessage } from '../../utils/errors';
import { logger } from '../../utils/logger';
import { PixelIcon, type PixelIconName } from '../ui/PixelIcon';
import { LogLine, Panel, Row, SectionHeader } from './SettingsUi';

const SEGMENTS = 12;

/** Segmented "HP bar". `invert` marks stats where high is bad (hunger). */
function StatBar({
  label,
  value,
  icon,
  invert,
}: {
  label: string;
  value: number;
  icon: PixelIconName;
  invert?: boolean;
}) {
  const lit = Math.round((value / 100) * SEGMENTS);
  const level = invert ? 100 - value : value;
  const tone = level <= 20 ? 'bad' : level <= 45 ? 'warn' : 'good';
  return (
    <div className={`stat stat-${tone}`}>
      <PixelIcon name={icon} size={18} className="stat-icon" />
      <span className="stat-label">{label}</span>
      <div
        className="stat-bar"
        role="progressbar"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <i key={i} className={i < lit ? 'seg seg-on' : 'seg'} />
        ))}
      </div>
      <span className="stat-value">{value}</span>
    </div>
  );
}

export function PetSection() {
  const [profile, setProfile] = useState<PetProfile | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const manifest = useActivePetManifest();

  const refresh = async () => {
    try {
      const p = await loadPetProfile();
      setProfile(p);
      setNameDraft(p.name);
    } catch (error) {
      logger.error('settings', 'failed to load pet profile', error);
      setMessage('Could not load the pet profile.');
    }
  };

  useEffect(() => {
    // Invoked from a microtask so the effect body itself stays setState-free.
    void Promise.resolve().then(refresh);
  }, []);

  const rename = async () => {
    try {
      await savePetName(nameDraft);
      await emit(AppEvents.petProfileChanged, null);
      await refresh();
      setMessage('Name saved.');
    } catch (error) {
      setMessage(errorMessage(error, 'Could not save the name.'));
    }
  };

  const interact = async (kind: 'feed' | 'pet') => {
    if (!profile) return;
    const next = applyDelta(profile, INTERACTION_DELTAS[kind]);
    await savePetStats(next, moodForStats(next));
    // petProfileChanged (not feedPet) so the pet window reloads the profile
    // instead of applying the interaction delta a second time.
    await emit(AppEvents.petProfileChanged, null);
    await refresh();
  };

  const doReset = async () => {
    setConfirmReset(false);
    try {
      await resetPetProgress();
      await emit(AppEvents.petProfileChanged, null);
      await refresh();
      setMessage('Pet progress was reset.');
    } catch (error) {
      logger.error('settings', 'reset failed', error);
      setMessage('Could not reset the pet.');
    }
  };

  const xpFloor = profile ? experienceForLevel(profile.level) : 0;
  const xpCeil = profile ? experienceForLevel(profile.level + 1) : 1;
  const xpPct = profile
    ? Math.min(
        100,
        Math.round(((profile.experience - xpFloor) / Math.max(1, xpCeil - xpFloor)) * 100)
      )
    : 0;

  return (
    <section aria-labelledby="pet-heading">
      <SectionHeader
        id="pet-heading"
        path="pet"
        title="Pet"
        intro="Your ghost's name, mood and vital stats."
      />

      <div className="pet-hero">
        <div className="pet-stage" aria-hidden="true">
          {manifest && <PetAnimationPreview manifest={manifest} playing scale={4} />}
        </div>
        <div className="pet-hero-info">
          <label className="row-label" htmlFor="pet-name">
            Name
          </label>
          <div className="inline-field">
            <input
              id="pet-name"
              type="text"
              value={nameDraft}
              maxLength={40}
              onChange={(e) => setNameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && nameDraft.trim()) void rename();
              }}
            />
            <button type="button" onClick={() => void rename()} disabled={!nameDraft.trim()}>
              Save
            </button>
          </div>
          {profile && (
            <>
              <div className="level-line">
                <span className="level-tag">LV {profile.level}</span>
                <span className="mood-tag">{profile.mood}</span>
              </div>
              <div
                className="xp-bar"
                role="progressbar"
                aria-label="Experience to next level"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={xpPct}
              >
                <span style={{ width: `${xpPct}%` }} />
              </div>
              <p className="row-hint">
                {profile.experience} XP · {Math.max(0, xpCeil - profile.experience)} to LV{' '}
                {profile.level + 1} · adopted {profile.createdAt.slice(0, 10)}
              </p>
            </>
          )}
        </div>
      </div>

      {profile && (
        <Panel title="Vitals" icon="heart">
          <StatBar label="Happiness" icon="heart" value={profile.happiness} />
          <StatBar label="Energy" icon="bolt" value={profile.energy} />
          <StatBar label="Hunger" icon="cookie" value={profile.hunger} invert />
          <div className="row-actions panel-actions">
            <button type="button" className="primary" onClick={() => void interact('feed')}>
              <PixelIcon name="cookie" size={18} />
              Feed
            </button>
            <button type="button" onClick={() => void interact('pet')}>
              <PixelIcon name="heart" size={18} />
              Pet
            </button>
            <button type="button" className="ghost-button" onClick={() => void refresh()}>
              <PixelIcon name="refresh" size={18} />
              Refresh
            </button>
          </div>
        </Panel>
      )}

      <Panel title="Danger zone" icon="warn" tone="danger">
        <Row label="Reset progress" hint="Level, XP and stats go back to a fresh ghost.">
          {!confirmReset ? (
            <button type="button" className="danger" onClick={() => setConfirmReset(true)}>
              Reset…
            </button>
          ) : (
            <div className="confirm-row" role="alertdialog" aria-label="Confirm pet reset">
              <span>This cannot be undone.</span>
              <button type="button" className="danger-solid" onClick={() => void doReset()}>
                Yes, reset
              </button>
              <button type="button" onClick={() => setConfirmReset(false)}>
                Cancel
              </button>
            </div>
          )}
        </Row>
      </Panel>

      <LogLine message={message} />
    </section>
  );
}
