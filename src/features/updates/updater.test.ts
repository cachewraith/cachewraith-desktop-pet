import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: vi.fn() }));
vi.mock('@tauri-apps/plugin-updater', () => ({ check: vi.fn() }));

const { friendlyUpdateError } = await import('./updater');

describe('friendlyUpdateError', () => {
  it('explains a missing release manifest', () => {
    expect(friendlyUpdateError('Could not fetch a valid release JSON from the remote')).toMatch(
      /No published release/
    );
  });

  it('explains signature failures', () => {
    expect(friendlyUpdateError('signature verification failed')).toMatch(/signature check/);
  });

  it('explains network failures', () => {
    expect(friendlyUpdateError(new Error('error sending request: dns error'))).toMatch(
      /Couldn't reach GitHub/
    );
  });

  it('passes other messages through', () => {
    expect(friendlyUpdateError('disk full')).toBe('disk full');
  });
});
