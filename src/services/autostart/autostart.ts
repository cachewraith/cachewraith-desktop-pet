/**
 * Start-on-login via the official Tauri autostart plugin: a registry Run
 * entry on Windows, an XDG `~/.config/autostart/*.desktop` file on Linux.
 * Always report the real OS state; never assume a toggle succeeded.
 */
import { disable, enable, isEnabled } from '@tauri-apps/plugin-autostart';

import { logger } from '../../utils/logger';

export async function getAutostartEnabled(): Promise<boolean> {
  try {
    return await isEnabled();
  } catch (error) {
    logger.warn('autostart', 'failed to read autostart state', error);
    return false;
  }
}

/**
 * Set the autostart state and return the state the OS actually reports
 * afterwards. Throws a friendly error when the plugin call fails.
 */
export async function setAutostartEnabled(wanted: boolean): Promise<boolean> {
  try {
    if (wanted) {
      await enable();
    } else {
      await disable();
    }
  } catch (error) {
    logger.error('autostart', 'failed to change autostart', error);
    throw new Error(
      wanted
        ? "The system did not allow enabling autostart. Add CacheWraith to your startup apps manually (Windows: Task Manager → Startup apps; Linux: your desktop's autostart settings or exec-once)."
        : 'Could not disable autostart. Remove CacheWraith from your startup apps manually.',
      { cause: error }
    );
  }
  return getAutostartEnabled();
}
