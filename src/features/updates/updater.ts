/**
 * In-app updates: check GitHub Releases for a signed build, download it
 * with progress, install it, and restart. State lives in a tiny module
 * store so the Settings sidebar badge and the Updates panel stay in sync.
 */
import { useSyncExternalStore } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { relaunch } from '@tauri-apps/plugin-process';
import { check, type Update } from '@tauri-apps/plugin-updater';

import { errorMessage } from '../../utils/errors';
import { logger } from '../../utils/logger';

export interface UpdateSupport {
  supported: boolean;
  reason: string | null;
}

export type UpdaterState =
  | { status: 'idle' }
  | { status: 'unsupported'; reason: string }
  | { status: 'checking' }
  | { status: 'upToDate'; checkedAt: Date }
  | { status: 'available'; version: string; notes: string | null; date: string | null }
  | { status: 'downloading'; version: string; progress: number | null }
  | { status: 'installing'; version: string }
  | { status: 'error'; message: string };

let state: UpdaterState = { status: 'idle' };
let pending: Update | null = null;
const listeners = new Set<() => void>();

function setState(next: UpdaterState): void {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useUpdater(): UpdaterState {
  return useSyncExternalStore(subscribe, () => state);
}

let supportPromise: Promise<UpdateSupport> | null = null;
function getSupport(): Promise<UpdateSupport> {
  supportPromise ??= invoke<UpdateSupport>('update_support').catch(() => ({
    supported: false,
    reason: 'Updates are not available in this build.',
  }));
  return supportPromise;
}

/** Show "unsupported" right away (no network) for builds that can't update. */
export async function loadUpdateSupport(): Promise<void> {
  const support = await getSupport();
  if (!support.supported && state.status === 'idle') {
    setState({ status: 'unsupported', reason: support.reason ?? 'Updates are not available.' });
  }
}

/** Turn updater/network failures into something a user can act on. */
export function friendlyUpdateError(error: unknown): string {
  const raw = errorMessage(error, 'The update check failed.');
  if (/valid release JSON|404|Not Found/i.test(raw)) {
    return 'No published release found yet. Try again after the next release.';
  }
  if (/signature/i.test(raw)) {
    return 'The downloaded update failed its signature check and was not installed.';
  }
  if (/network|dns|connect|timed? ?out|offline/i.test(raw)) {
    return "Couldn't reach GitHub. Check your internet connection and try again.";
  }
  return raw;
}

/**
 * Look for a newer version. `silent` (automatic checks) never surfaces
 * errors; a manual check does.
 */
export async function checkForUpdates({ silent = false } = {}): Promise<void> {
  if (
    state.status === 'checking' ||
    state.status === 'downloading' ||
    state.status === 'installing'
  ) {
    return;
  }
  const support = await getSupport();
  if (!support.supported) {
    setState({ status: 'unsupported', reason: support.reason ?? 'Updates are not available.' });
    return;
  }
  setState({ status: 'checking' });
  try {
    const update = await check({ timeout: 20_000 });
    pending = update;
    setState(
      update
        ? {
            status: 'available',
            version: update.version,
            notes: update.body?.trim() || null,
            date: update.date ?? null,
          }
        : { status: 'upToDate', checkedAt: new Date() }
    );
  } catch (error) {
    logger.warn('updates', 'update check failed', error);
    setState(
      silent ? { status: 'idle' } : { status: 'error', message: friendlyUpdateError(error) }
    );
  }
}

/** Download, verify, install, then restart into the new version. */
export async function installUpdateAndRestart(): Promise<void> {
  const update = pending;
  if (!update) return;
  let total = 0;
  let received = 0;
  setState({ status: 'downloading', version: update.version, progress: null });
  try {
    await update.downloadAndInstall((event) => {
      switch (event.event) {
        case 'Started':
          total = event.data.contentLength ?? 0;
          break;
        case 'Progress':
          received += event.data.chunkLength;
          setState({
            status: 'downloading',
            version: update.version,
            progress: total > 0 ? Math.min(1, received / total) : null,
          });
          break;
        case 'Finished':
          setState({ status: 'installing', version: update.version });
          break;
      }
    });
    // Windows installers close the app themselves; elsewhere restart now.
    await relaunch();
  } catch (error) {
    logger.error('updates', 'update install failed', error);
    setState({ status: 'error', message: friendlyUpdateError(error) });
  }
}
