import { useEffect, useState, type CSSProperties } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';

import { getAutostartEnabled, setAutostartEnabled } from '../../services/autostart/autostart';
import {
  autostartLabel,
  isWaylandSession,
  usePlatformInfo,
} from '../../services/platform/platform';
import { applyReducedMotion, applyTheme } from '../../services/theme/theme';
import { playSound, setVolume } from '../../services/sound/sound';
import { formatAccelerator, getShortcutStatus } from '../../services/shortcuts/shortcuts';
import type { ShortcutStatus } from '../../services/shortcuts/shortcuts';
import {
  getPreference,
  setPreference,
  type PetSizeName,
  type ThemeName,
} from '../../services/storage/preferences';
import { AppEvents } from '../../types/events';
import { logger } from '../../utils/logger';
import { PixelIcon } from '../ui/PixelIcon';
import { LogLine, Panel, Row, SectionHeader, Segmented, Switch } from './SettingsUi';
import { UpdatesPanel } from './UpdatesPanel';

export function GeneralSection() {
  const [autostart, setAutostart] = useState(false);
  const [sound, setSound] = useState(true);
  const [volume, setVolumeState] = useState(70);
  const [reducedMotion, setReducedMotionPref] = useState(false);
  const [theme, setTheme] = useState<ThemeName>('system');
  const [petSize, setPetSize] = useState<PetSizeName>('medium');
  const [shortcut, setShortcut] = useState<ShortcutStatus | null>(null);
  const [petVisible, setPetVisible] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const platform = usePlatformInfo();

  useEffect(() => {
    void (async () => {
      setAutostart(await getAutostartEnabled());
      setSound(await getPreference('soundEnabled'));
      const savedVolume = await getPreference('soundVolume');
      setVolumeState(savedVolume);
      setVolume(savedVolume);
      setReducedMotionPref(await getPreference('reducedMotion'));
      setTheme(await getPreference('theme'));
      setPetSize(await getPreference('petSize'));
      setShortcut(await getShortcutStatus());
    })();
  }, []);

  // Track pet visibility so the toggle button stays accurate even when the
  // pet is shown/hidden via the tray or the global shortcut.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
        const pet = await WebviewWindow.getByLabel('pet');
        if (pet && !cancelled) setPetVisible(await pet.isVisible());
      } catch (error) {
        logger.error('settings', 'read pet visibility failed', error);
      }
    })();
    const unlistenShow = listen(AppEvents.showPet, () => setPetVisible(true));
    const unlistenHide = listen(AppEvents.hidePet, () => setPetVisible(false));
    return () => {
      cancelled = true;
      void unlistenShow.then((fn) => fn());
      void unlistenHide.then((fn) => fn());
    };
  }, []);

  const toggleAutostart = async (wanted: boolean) => {
    setMessage(null);
    try {
      const actual = await setAutostartEnabled(wanted);
      setAutostart(actual);
      if (actual !== wanted) {
        setMessage('The system reported a different autostart state than requested.');
      }
    } catch (error) {
      setAutostart(await getAutostartEnabled());
      setMessage(error instanceof Error ? error.message : 'Autostart change failed.');
    }
  };

  const toggleSound = async (enabled: boolean) => {
    setSound(enabled);
    await setPreference('soundEnabled', enabled);
    await emit(AppEvents.toggleMute, enabled);
  };

  const changeVolume = async (value: number) => {
    setVolumeState(value);
    setVolume(value); // keep the settings window's own synth in sync for the preview
    await setPreference('soundVolume', value);
    await emit(AppEvents.soundVolumeChanged, value);
    if (sound) playSound('happy'); // audible preview at the new volume
  };

  const toggleReducedMotion = async (enabled: boolean) => {
    setReducedMotionPref(enabled);
    applyReducedMotion(enabled);
    await setPreference('reducedMotion', enabled);
  };

  const changeTheme = async (value: ThemeName) => {
    setTheme(value);
    applyTheme(value);
    await setPreference('theme', value);
    await emit(AppEvents.themeChanged, value);
  };

  const changePetSize = async (value: PetSizeName) => {
    setPetSize(value);
    await setPreference('petSize', value);
    await emit(AppEvents.petSizeChanged, value);
  };

  const resetPosition = async () => {
    try {
      await invoke('reset_pet_position');
      await emit(AppEvents.resetPosition, null);
      setMessage('Pet position was reset to the bottom-right corner.');
    } catch (error) {
      logger.error('settings', 'reset position failed', error);
      setMessage('Could not reset the pet position.');
    }
  };

  const togglePetVisibility = async () => {
    try {
      const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
      const pet = await WebviewWindow.getByLabel('pet');
      if (!pet) return;
      const show = !(await pet.isVisible());
      if (show) {
        await pet.show();
        await emit(AppEvents.showPet, null);
      } else {
        await pet.hide();
        await emit(AppEvents.hidePet, null);
      }
      setPetVisible(show);
    } catch (error) {
      logger.error('settings', 'toggle pet visibility failed', error);
    }
  };

  const shortcutLabel = shortcut
    ? shortcut.registered
      ? formatAccelerator(shortcut.accelerator)
      : `Not registered${shortcut.error ? ` (${shortcut.error})` : ''}`
    : 'Checking…';

  return (
    <section aria-labelledby="general-heading">
      <SectionHeader
        id="general-heading"
        path="general"
        title="General"
        intro="How CacheWraith starts, sounds and sits on your desktop."
      />

      <UpdatesPanel />

      <Panel title="Startup & sound" icon="bell">
        <Row
          label={autostartLabel(platform)}
          hint="Wake up the ghost when you sign in."
          htmlFor="pref-autostart"
        >
          <Switch
            id="pref-autostart"
            checked={autostart}
            onChange={(v) => void toggleAutostart(v)}
          />
        </Row>
        <Row
          label="Sound effects"
          hint={
            platform.soundAvailable
              ? 'Chomps, snores and keyboard clicks.'
              : "Unavailable: install GStreamer's good plugins (gst-plugins-good / gstreamer1.0-plugins-good) and restart."
          }
          htmlFor="pref-sound"
        >
          <Switch
            id="pref-sound"
            checked={sound && platform.soundAvailable}
            disabled={!platform.soundAvailable}
            onChange={(v) => void toggleSound(v)}
          />
        </Row>
        <Row label="Volume" htmlFor="pref-volume">
          <div className="range-wrap">
            <input
              id="pref-volume"
              className="px-range"
              type="range"
              min={0}
              max={100}
              step={5}
              value={volume}
              disabled={!sound}
              style={{ '--fill': `${volume}%` } as CSSProperties}
              onChange={(e) => void changeVolume(Number(e.target.value))}
            />
            <output className="range-value" htmlFor="pref-volume">
              {String(volume).padStart(3, '\u2007')}%
            </output>
          </div>
        </Row>
      </Panel>

      <Panel title="Pet window" icon="ghost">
        <Row label="Pet size">
          <Segmented
            label="Pet size"
            value={petSize}
            onChange={(v) => void changePetSize(v)}
            options={[
              { value: 'small', label: 'S' },
              { value: 'medium', label: 'M' },
              { value: 'large', label: 'L' },
            ]}
          />
        </Row>
        <Row
          label="Reduced motion"
          hint="Calmer animations. Fully applies after the pet window reopens."
          htmlFor="pref-motion"
        >
          <Switch
            id="pref-motion"
            checked={reducedMotion}
            onChange={(v) => void toggleReducedMotion(v)}
          />
        </Row>
        <Row label="Position & visibility">
          <div className="row-actions">
            <button type="button" onClick={() => void resetPosition()}>
              <PixelIcon name="refresh" size={18} />
              Reset position
            </button>
            <button type="button" onClick={() => void togglePetVisibility()}>
              <PixelIcon name={petVisible ? 'eyeClosed' : 'eye'} size={18} />
              {petVisible ? 'Hide pet' : 'Show pet'}
            </button>
          </div>
        </Row>
      </Panel>

      <Panel title="Look" icon="sun">
        <Row label="Theme" hint="System follows your desktop's light/dark setting.">
          <Segmented
            label="Theme"
            value={theme}
            onChange={(v) => void changeTheme(v)}
            options={[
              { value: 'system', label: 'System' },
              { value: 'dark', label: 'Dark', icon: 'moon' },
              { value: 'light', label: 'Light', icon: 'sun' },
            ]}
          />
        </Row>
        <Row
          label="Global shortcut"
          hint={
            isWaylandSession(platform) ? (
              <>
                Wayland only delivers global keys to some apps. For a reliable hotkey, bind{' '}
                <code>cachewraith --toggle</code> in your {platform.desktop ?? 'compositor'}{' '}
                keyboard settings.
              </>
            ) : (
              'Shows or hides the pet from anywhere.'
            )
          }
        >
          <span
            className={
              shortcut?.registered
                ? 'status-chip status-ok'
                : shortcut
                  ? 'status-chip status-warn'
                  : 'status-chip'
            }
          >
            <PixelIcon name={shortcut?.registered ? 'check' : 'warn'} size={18} />
            {shortcutLabel}
          </span>
        </Row>
      </Panel>

      <LogLine message={message} />
    </section>
  );
}
