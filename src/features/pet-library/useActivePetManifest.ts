/**
 * The manifest of the currently active pet, kept fresh when the user picks
 * a different companion (from the library or another window).
 */
import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';

import { AppEvents } from '../../types/events';
import { getManifest } from './services/pet-asset-loader';
import { resolveActivePetId } from './services/pet-library.service';
import { DEFAULT_PET_ID, type PetCharacterManifest } from './types/pet-library.types';

export function useActivePetManifest(): PetCharacterManifest | null {
  const [manifest, setManifest] = useState<PetCharacterManifest | null>(() =>
    getManifest(DEFAULT_PET_ID)
  );

  useEffect(() => {
    let alive = true;
    const refresh = () =>
      void resolveActivePetId()
        .then((id) => {
          if (alive) setManifest(getManifest(id) ?? getManifest(DEFAULT_PET_ID));
        })
        .catch(() => undefined);
    refresh();
    const unlisten = listen(AppEvents.activePetChanged, refresh);
    return () => {
      alive = false;
      unlisten.then((fn) => fn()).catch(() => undefined);
    };
  }, []);

  return manifest;
}
