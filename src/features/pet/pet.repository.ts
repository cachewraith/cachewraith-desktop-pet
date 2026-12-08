/**
 * Pet profile and activity log. Storage lives on the Rust side
 * (src-tauri/src/db/pet.rs), which validates and clamps every write.
 */
import { invoke } from '@tauri-apps/api/core';

import { logger } from '../../utils/logger';
import type { PetStats } from './pet.stats';
import type { ActivityType, PetProfile } from './pet.types';

export function loadPetProfile(): Promise<PetProfile> {
  return invoke<PetProfile>('pet_profile_load');
}

export async function savePetStats(stats: PetStats, mood: string): Promise<void> {
  await invoke('pet_stats_save', {
    stats: {
      happiness: stats.happiness,
      energy: stats.energy,
      hunger: stats.hunger,
      experience: stats.experience,
    },
    mood,
  });
}

export async function savePetName(name: string): Promise<void> {
  await invoke('pet_profile_rename', { name });
}

export async function touchLastInteraction(): Promise<void> {
  await invoke('pet_touch_interaction');
}

export async function resetPetProgress(): Promise<void> {
  await invoke('pet_progress_reset');
}

export async function logActivity(
  type: ActivityType,
  details: string | null,
  experienceAwarded: number
): Promise<void> {
  try {
    await invoke('activity_log', { activityType: type, details, experienceAwarded });
  } catch (error) {
    // Activity logging must never break an interaction.
    logger.warn('pet', 'failed to log activity', error);
  }
}

export async function clearActivities(): Promise<void> {
  await invoke('activity_clear');
}
