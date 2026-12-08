/**
 * Pet-character ownership, favorites and the active pet, stored by the
 * Rust side (src-tauri/src/db/characters.rs). The active pet id lives on
 * the pet_profile row so switching characters can never touch statistics.
 */
import { invoke } from '@tauri-apps/api/core';

import { logger } from '../../../utils/logger';
import { DEFAULT_PET_ID, type PetCharacterState } from '../types/pet-library.types';

export async function loadCharacterStates(): Promise<Map<string, PetCharacterState>> {
  const states = await invoke<PetCharacterState[]>('characters_load');
  return new Map(states.map((state) => [state.id, state]));
}

export async function setFavorite(petId: string, favorite: boolean): Promise<void> {
  await invoke('character_set_favorite', { petId, favorite });
}

/** Development builds only; the Rust command refuses in release builds. */
export async function unlockAllCharacters(): Promise<void> {
  await invoke('characters_unlock_all');
}

export async function getActivePetId(): Promise<string> {
  try {
    return await invoke<string>('active_pet_get');
  } catch (error) {
    logger.warn('pet-library', 'failed to read active pet, using default', error);
    return DEFAULT_PET_ID;
  }
}

/** Persist the selection; Rust rejects unknown or still-locked pets. */
export async function persistActivePet(petId: string): Promise<void> {
  await invoke('active_pet_set', { petId });
}
