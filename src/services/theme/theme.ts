/**
 * Applies the user's theme preference to the current window by setting
 * `data-theme` on <html>. Every window calls `initTheme()` once at start-up;
 * the settings window broadcasts changes so the pet windows restyle their
 * bubbles and menus live. "system" follows the OS colour scheme.
 */
import { listen } from '@tauri-apps/api/event';

import { AppEvents } from '../../types/events';
import { logger } from '../../utils/logger';
import { getPreference, type ThemeName } from '../storage/preferences';

export type ResolvedTheme = 'dark' | 'light';

let current: ThemeName = 'system';
const lightQuery =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: light)')
    : null;

export function resolveTheme(name: ThemeName, systemPrefersLight: boolean): ResolvedTheme {
  if (name === 'system') return systemPrefersLight ? 'light' : 'dark';
  return name;
}

export function applyTheme(name: ThemeName): void {
  current = name;
  document.documentElement.dataset.theme = resolveTheme(name, lightQuery?.matches ?? false);
}

/** Mirrors the in-app "reduced motion" preference for CSS animations. */
export function applyReducedMotion(enabled: boolean): void {
  document.documentElement.dataset.reducedMotion = String(enabled);
}

export async function initTheme(): Promise<void> {
  applyTheme(current);
  lightQuery?.addEventListener('change', () => applyTheme(current));
  try {
    applyTheme(await getPreference('theme'));
    applyReducedMotion(await getPreference('reducedMotion'));
    await listen<ThemeName>(AppEvents.themeChanged, (event) => applyTheme(event.payload));
  } catch (error) {
    logger.warn('theme', 'could not load the theme preference', error);
  }
}
