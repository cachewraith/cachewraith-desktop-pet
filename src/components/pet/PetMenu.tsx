/**
 * RPG-style command window shown after a right-click on a pet. Focus lands
 * on the first command; arrow keys, Home and End move a ▶ cursor, Enter
 * runs the command (Escape is handled by the owning window).
 */
import { useEffect, useRef, type KeyboardEvent } from 'react';

import { PixelIcon, type PixelIconName } from '../ui/PixelIcon';

export interface MenuCommand {
  label: string;
  icon: PixelIconName;
  action: () => void;
  tone?: 'danger';
}

export function CommandMenu({
  title,
  label,
  commands,
  onClose,
}: {
  title: string;
  label: string;
  commands: MenuCommand[];
  onClose: () => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    refs.current[0]?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = refs.current.filter(Boolean) as HTMLButtonElement[];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (event.key === 'ArrowDown') next = (index + 1) % items.length;
    else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    if (next >= 0) {
      event.preventDefault();
      items[next].focus();
    }
  };

  return (
    <div className="pet-menu" role="menu" aria-label={label} onKeyDown={onKeyDown}>
      <p className="pet-menu-title" aria-hidden="true">
        {title}
      </p>
      {commands.map((command, i) => (
        <button
          key={command.label}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="menuitem"
          className={command.tone === 'danger' ? 'pet-menu-item pet-menu-danger' : 'pet-menu-item'}
          onClick={() => {
            command.action();
            onClose();
          }}
        >
          <PixelIcon name="cursor" size={18} className="pet-menu-cursor" />
          <PixelIcon name={command.icon} size={18} />
          <span>{command.label}</span>
        </button>
      ))}
    </div>
  );
}

interface PetMenuProps {
  petName: string;
  sleeping: boolean;
  onFeed: () => void;
  onPet: () => void;
  onSlap: () => void;
  onTalk: () => void;
  onToggleSleep: () => void;
  onOpenSettings: () => void;
  onHide: () => void;
  onClose: () => void;
}

export function PetMenu({
  petName,
  sleeping,
  onFeed,
  onPet,
  onSlap,
  onTalk,
  onToggleSleep,
  onOpenSettings,
  onHide,
  onClose,
}: PetMenuProps) {
  return (
    <CommandMenu
      title={petName}
      label="Pet interactions"
      onClose={onClose}
      commands={[
        { label: 'Feed', icon: 'cookie', action: onFeed },
        { label: 'Pet', icon: 'heart', action: onPet },
        { label: 'Slap', icon: 'pow', action: onSlap },
        { label: 'Talk', icon: 'chat', action: onTalk },
        sleeping
          ? { label: 'Wake up', icon: 'sun', action: onToggleSleep }
          : { label: 'Sleep', icon: 'moon', action: onToggleSleep },
        { label: 'Settings', icon: 'gear', action: onOpenSettings },
        { label: 'Hide', icon: 'eyeClosed', action: onHide },
      ]}
    />
  );
}
