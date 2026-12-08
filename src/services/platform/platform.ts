/**
 * Facts about the OS and display server, from the Rust `platform_info`
 * command, used for wording (keystore, autostart) and Wayland hints.
 */
import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';

export type DisplayServer = 'windows' | 'macos' | 'x11' | 'xwayland' | 'wayland';

export interface PlatformInfo {
  os: string;
  display: DisplayServer;
  keystore: string;
  desktop: string | null;
  /** False when no audio output device can be opened. */
  soundAvailable: boolean;
  /** Linux: sounds are played by Rust (ALSA/PipeWire), not the webview. */
  nativeSound: boolean;
}

const FALLBACK: PlatformInfo = {
  os: 'unknown',
  display: 'x11',
  keystore: 'system keystore',
  desktop: null,
  soundAvailable: true,
  nativeSound: false,
};

let cached: Promise<PlatformInfo> | null = null;

export function getPlatformInfo(): Promise<PlatformInfo> {
  cached ??= invoke<PlatformInfo>('platform_info').catch(() => FALLBACK);
  return cached;
}

export function usePlatformInfo(): PlatformInfo {
  const [info, setInfo] = useState<PlatformInfo>(FALLBACK);
  useEffect(() => {
    let alive = true;
    void getPlatformInfo().then((next) => {
      if (alive) setInfo(next);
    });
    return () => {
      alive = false;
    };
  }, []);
  return info;
}

export function autostartLabel(info: PlatformInfo): string {
  return info.os === 'windows' ? 'Start with Windows' : 'Start on login';
}

/**
 * Native Wayland never tells clients where their window is, and ignores
 * move requests, so saved coordinates there would be garbage that later
 * misplaces the pet under X11/XWayland.
 */
export async function canPersistWindowPositions(): Promise<boolean> {
  return (await getPlatformInfo()).display !== 'wayland';
}

/** Wayland sessions (native or via XWayland) don't pass global keys to apps. */
export function isWaylandSession(info: PlatformInfo): boolean {
  return info.display === 'wayland' || info.display === 'xwayland';
}
