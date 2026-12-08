import { useEffect, useMemo, useRef, useState } from 'react';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

import {
  addCompanion,
  companionBlockedReason,
  getCompanionIds,
  removeCompanion,
  MAX_DESKTOP_PETS,
  type CompanionsChangedPayload,
} from '../../../services/windows/companionWindows';
import { AppEvents } from '../../../types/events';
import {
  DEFAULT_QUERY,
  queryPets,
  type CategoryFilter,
  type OwnershipFilter,
  type SortMode,
} from '../services/pet-filters';
import {
  devUnlockAll,
  loadLibrary,
  resolveActivePetId,
  selectActivePet,
  toggleFavorite,
} from '../services/pet-library.service';
import { PET_CATEGORIES, type LibraryPet } from '../types/pet-library.types';
import { errorMessage } from '../../../utils/errors';
import { logger } from '../../../utils/logger';
import { LogLine, SectionHeader } from '../../../components/settings/SettingsUi';
import { PixelIcon } from '../../../components/ui/PixelIcon';
import { PetAnimationPreview } from './PetAnimationPreview';

const FILTERS: { id: OwnershipFilter; label: string }[] = [
  { id: 'all', label: 'All pets' },
  { id: 'owned', label: 'Unlocked' },
  { id: 'locked', label: 'Locked' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'featured', label: 'Featured' },
  { id: 'new', label: 'New' },
];

function readable(value: string): string {
  return value.replace(/(^|-)\w/g, (part) => part.replace('-', '').toUpperCase());
}

function PetCard({
  pet,
  active,
  companion,
  onOpen,
  onFavorite,
}: {
  pet: LibraryPet;
  active: boolean;
  companion: boolean;
  onOpen: () => void;
  onFavorite: () => void;
}) {
  const { manifest, state } = pet;
  return (
    <article
      className={`library-card library-card-${manifest.rarity} ${active ? 'library-card-active' : ''} ${state.unlocked ? '' : 'library-card-locked'}`}
    >
      <button
        type="button"
        className="library-card-main"
        onClick={onOpen}
        aria-label={`Preview ${manifest.name}`}
      >
        <div className="library-card-preview">
          <span className="library-number">#{String(manifest.number).padStart(2, '0')}</span>
          <PetAnimationPreview manifest={manifest} playing={active} scale={3} />
          {active && <span className="library-active-pill">Active</span>}
          {companion && <span className="library-desktop-pill">On desktop</span>}
          {!state.unlocked && (
            <span className="library-lock">
              <PixelIcon name="lock" size={18} title="Locked" />
            </span>
          )}
        </div>
        <span className="library-card-title-row">
          <strong>{manifest.name}</strong>
          <span className={`library-rarity library-rarity-${manifest.rarity}`}>
            {manifest.rarity}
          </span>
        </span>
        <span className="library-card-description">{manifest.description}</span>
      </button>
      <footer className="library-card-footer">
        <span>{readable(manifest.category)}</span>
        <button
          type="button"
          className={`ghost-button library-favorite ${state.favorite ? 'library-favorite-on' : ''}`}
          aria-label={`${state.favorite ? 'Remove' : 'Add'} ${manifest.name} ${state.favorite ? 'from' : 'to'} favorites`}
          aria-pressed={state.favorite}
          onClick={onFavorite}
        >
          <PixelIcon name={state.favorite ? 'heart' : 'heartOutline'} size={18} />
        </button>
      </footer>
    </article>
  );
}

function PetModal({
  pet,
  active,
  companion,
  onClose,
  onSelect,
  onFavorite,
  onToggleDesktop,
}: {
  pet: LibraryPet;
  active: boolean;
  companion: boolean;
  onClose: () => void;
  onSelect: () => void;
  onFavorite: () => void;
  onToggleDesktop: () => void;
}) {
  const { manifest, state, unlockHint } = pet;
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Move focus into the dialog, close on Escape, and hand focus back after.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      previous?.focus();
    };
  }, []);

  return (
    <div className="library-modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="library-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="library-modal-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="library-modal-bar">
          <span className="library-modal-file">
            {manifest.slug}.pet · #{String(manifest.number).padStart(2, '0')}
          </span>
          <button
            ref={closeRef}
            type="button"
            className="ghost-button icon-only library-modal-close"
            onClick={onClose}
            aria-label="Close preview"
          >
            <PixelIcon name="close" size={18} />
          </button>
        </header>
        <div className="library-modal-preview">
          <PetAnimationPreview manifest={manifest} playing scale={5} />
        </div>
        <div className="library-modal-copy">
          <div className="library-modal-title-row">
            <h3 id="library-modal-title">{manifest.name}</h3>
            <span className={`library-rarity library-rarity-${manifest.rarity}`}>
              {manifest.rarity}
            </span>
          </div>
          <p>{manifest.description}</p>
          <p className="library-lore">{manifest.lore}</p>
          <dl className="library-detail-list">
            <dt>Personality</dt>
            <dd>{manifest.personality}</dd>
            <dt>Category</dt>
            <dd>{readable(manifest.category)}</dd>
          </dl>
          {!state.unlocked && (
            <p className="library-unlock-note">Locked — {unlockHint ?? 'not yet available'}.</p>
          )}
          <div className="library-modal-actions">
            <button
              type="button"
              className="primary"
              onClick={onSelect}
              disabled={!state.unlocked || active}
            >
              {active ? (
                <>
                  <PixelIcon name="check" size={18} />
                  Active
                </>
              ) : state.unlocked ? (
                `Choose ${manifest.name}`
              ) : (
                <>
                  <PixelIcon name="lock" size={18} />
                  Locked
                </>
              )}
            </button>
            {state.unlocked && !active && (
              <button type="button" className="ghost-button" onClick={onToggleDesktop}>
                <PixelIcon name={companion ? 'close' : 'plus'} size={18} />
                {companion ? 'Remove from desktop' : 'Add to desktop'}
              </button>
            )}
            <button type="button" className="ghost-button" onClick={onFavorite}>
              <PixelIcon name={state.favorite ? 'heart' : 'heartOutline'} size={18} />
              {state.favorite ? 'Favorited' : 'Favorite'}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

export function PetLibrarySection() {
  const [pets, setPets] = useState<LibraryPet[]>([]);
  const [activeId, setActiveId] = useState('cachewraith');
  const [companions, setCompanions] = useState<string[]>([]);
  const [selected, setSelected] = useState<LibraryPet | null>(null);
  const [search, setSearch] = useState(DEFAULT_QUERY.search);
  const [category, setCategory] = useState<CategoryFilter>(DEFAULT_QUERY.category);
  const [ownership, setOwnership] = useState<OwnershipFilter>(DEFAULT_QUERY.ownership);
  const [sort, setSort] = useState<SortMode>(DEFAULT_QUERY.sort);
  const [message, setMessage] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const filtersActive =
    search.trim() !== '' ||
    category !== DEFAULT_QUERY.category ||
    ownership !== DEFAULT_QUERY.ownership;

  const clearSearch = () => {
    setSearch('');
    searchInputRef.current?.focus();
  };

  const resetFilters = () => {
    setSearch(DEFAULT_QUERY.search);
    setCategory(DEFAULT_QUERY.category);
    setOwnership(DEFAULT_QUERY.ownership);
  };

  const refresh = async () => {
    try {
      const [next, currentId, companionIds] = await Promise.all([
        loadLibrary(),
        resolveActivePetId(),
        getCompanionIds(),
      ]);
      setPets(next);
      setActiveId(currentId);
      setCompanions(companionIds);
      const selectedPet = next.find((pet) => pet.manifest.id === selected?.manifest.id);
      if (selectedPet) setSelected(selectedPet);
    } catch (error) {
      logger.error('pet-library', 'failed to load library', error);
      setMessage('Could not load the Pet Library.');
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void Promise.all([loadLibrary(), resolveActivePetId(), getCompanionIds()])
        .then(([next, currentId, companionIds]) => {
          setPets(next);
          setActiveId(currentId);
          setCompanions(companionIds);
        })
        .catch((error) => {
          logger.error('pet-library', 'failed to load library', error);
          setMessage('Could not load the Pet Library.');
        });
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Stay in sync when a companion dismisses itself from its own window.
  useEffect(() => {
    const unlisten: Promise<UnlistenFn> = listen<CompanionsChangedPayload>(
      AppEvents.companionsChanged,
      (event) => {
        if (Array.isArray(event.payload)) setCompanions(event.payload);
      }
    );
    return () => {
      unlisten.then((fn) => fn()).catch(() => undefined);
    };
  }, []);

  const shown = useMemo(
    () => queryPets(pets, { search, category, ownership, sort }),
    [pets, search, category, ownership, sort]
  );
  const select = async (pet: LibraryPet) => {
    try {
      await selectActivePet(pet);
      setActiveId(pet.manifest.id);
      setSelected(null);
      setMessage(`${pet.manifest.name} is now your desktop companion.`);
      await refresh();
    } catch (error) {
      setMessage(errorMessage(error, 'Could not select this pet.'));
    }
  };
  const favorite = async (pet: LibraryPet) => {
    try {
      await toggleFavorite(pet.manifest.id, !pet.state.favorite);
      await refresh();
    } catch (error) {
      setMessage(errorMessage(error, 'Could not update favorites.'));
    }
  };
  const toggleDesktop = async (pet: LibraryPet) => {
    const id = pet.manifest.id;
    try {
      if (companions.includes(id)) {
        await removeCompanion(id);
        setMessage(`${pet.manifest.name} left your desktop.`);
      } else {
        const blocked = companionBlockedReason(companions, activeId, id);
        if (blocked) {
          setMessage(blocked);
          return;
        }
        await addCompanion(id);
        setMessage(`${pet.manifest.name} joined your desktop.`);
      }
      setCompanions(await getCompanionIds());
    } catch (error) {
      logger.error('pet-library', 'failed to update desktop pets', error);
      setMessage(errorMessage(error, 'Could not update desktop pets.'));
    }
  };

  return (
    <section className="pet-library" aria-labelledby="pet-library-heading">
      <SectionHeader
        id="pet-library-heading"
        path="library"
        title="Pet Library"
        intro="Pick your main companion, or invite a few more onto the desktop."
        aside={
          <dl className="library-summary">
            <div>
              <dt>Owned</dt>
              <dd>
                {pets.filter((pet) => pet.state.unlocked).length}/{pets.length}
              </dd>
            </div>
            <div>
              <dt>Active</dt>
              <dd>
                {pets.find((pet) => pet.manifest.id === activeId)?.manifest.name ?? 'CacheWraith'}
              </dd>
            </div>
            <div>
              <dt>Desktop</dt>
              <dd>
                {1 + companions.length}/{MAX_DESKTOP_PETS}
              </dd>
            </div>
          </dl>
        }
      />
      <div className="library-toolbar">
        <div className="library-search" role="search">
          <PixelIcon name="search" size={18} className="library-search-icon" />
          <input
            ref={searchInputRef}
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && search) {
                event.preventDefault();
                clearSearch();
              }
            }}
            placeholder="Name, trait or rarity…"
            aria-label="Search pets by name, trait or rarity"
            autoComplete="off"
            spellCheck={false}
          />
          {search !== '' && (
            <button
              type="button"
              className="ghost-button icon-only library-search-clear"
              onClick={clearSearch}
              aria-label="Clear search"
            >
              <PixelIcon name="close" size={18} />
            </button>
          )}
        </div>
        <select
          value={ownership}
          onChange={(event) => setOwnership(event.target.value as OwnershipFilter)}
          aria-label="Filter pets"
        >
          {FILTERS.map((filter) => (
            <option key={filter.id} value={filter.id}>
              {filter.label}
            </option>
          ))}
        </select>
        <select
          value={sort}
          onChange={(event) => setSort(event.target.value as SortMode)}
          aria-label="Sort pets"
        >
          <option value="featured">Sort: Featured</option>
          <option value="name">Sort: Name</option>
          <option value="newest">Sort: Newest</option>
          <option value="rarity">Sort: Rarity</option>
          <option value="recent">Sort: Recently used</option>
        </select>
      </div>
      <div className="library-categories" role="group" aria-label="Pet categories">
        <button
          type="button"
          className={category === 'all' ? 'library-chip library-chip-active' : 'library-chip'}
          aria-pressed={category === 'all'}
          onClick={() => setCategory('all')}
        >
          All
        </button>
        {PET_CATEGORIES.map((item) => (
          <button
            key={item}
            type="button"
            className={category === item ? 'library-chip library-chip-active' : 'library-chip'}
            aria-pressed={category === item}
            onClick={() => setCategory(item)}
          >
            {readable(item)}
          </button>
        ))}
      </div>
      <LogLine message={message} />
      <p className="library-results" aria-live="polite">
        Showing {shown.length} of {pets.length} companions
        {search.trim() && <> for “{search.trim()}”</>}
      </p>
      {shown.length ? (
        <div className="library-grid">
          {shown.map((pet) => (
            <PetCard
              key={pet.manifest.id}
              pet={pet}
              active={activeId === pet.manifest.id}
              companion={companions.includes(pet.manifest.id)}
              onOpen={() => setSelected(pet)}
              onFavorite={() => void favorite(pet)}
            />
          ))}
        </div>
      ) : (
        <div className="library-empty">
          <p>
            {search.trim() ? `No pets match “${search.trim()}”.` : 'No pets match those filters.'}
          </p>
          {filtersActive && (
            <button type="button" onClick={resetFilters}>
              Clear search &amp; filters
            </button>
          )}
        </div>
      )}
      {import.meta.env.DEV && (
        <button
          type="button"
          className="ghost-button library-dev-unlock"
          onClick={() => void devUnlockAll().then(refresh)}
        >
          Developer: unlock all pets
        </button>
      )}
      {selected && (
        <PetModal
          pet={selected}
          active={selected.manifest.id === activeId}
          companion={companions.includes(selected.manifest.id)}
          onClose={() => setSelected(null)}
          onSelect={() => void select(selected)}
          onFavorite={() => void favorite(selected)}
          onToggleDesktop={() => void toggleDesktop(selected)}
        />
      )}
    </section>
  );
}
