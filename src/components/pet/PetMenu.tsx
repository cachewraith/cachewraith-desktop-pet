/**
 * Right-click action bar: a single row of pixel icon keys across the top
 * of the pet window, above the pet, so it never covers the pet itself.
 * Focus lands on the first action; arrow keys / Home / End move it, Enter
 * runs it (Escape is handled by the owning window). The hovered or focused
 * action's name is shown in a small label under the bar.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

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
  const [current, setCurrent] = useState<number | null>(null);

  useEffect(() => {
    refs.current[0]?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = refs.current.filter(Boolean) as HTMLButtonElement[];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % items.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
      next = (index - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    if (next >= 0) {
      event.preventDefault();
      items[next].focus();
    }
  };

  const shown = current === null ? null : commands[current];

  return (
    <div
      className="pet-menu"
      role="menu"
      aria-label={label}
      aria-orientation="horizontal"
      onKeyDown={onKeyDown}
      onMouseLeave={() => setCurrent(null)}
    >
      <div className="pet-menu-bar">
        {commands.map((command, i) => (
          <button
            key={command.label}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="menuitem"
            aria-label={command.label}
            title={command.label}
            className={
              command.tone === 'danger' ? 'pet-menu-item pet-menu-danger' : 'pet-menu-item'
            }
            onMouseEnter={() => setCurrent(i)}
            onFocus={() => setCurrent(i)}
            onClick={() => {
              command.action();
              onClose();
            }}
          >
            <PixelIcon name={command.icon} size={18} />
          </button>
        ))}
      </div>
      <p className="pet-menu-label" aria-hidden="true">
        {shown ? shown.label : title}
      </p>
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
