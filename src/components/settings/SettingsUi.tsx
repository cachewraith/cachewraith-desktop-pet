/**
 * Small building blocks shared by every settings section so the console
 * keeps one rhythm: a terminal-path header, titled panels, and label /
 * control rows.
 */
import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';

import { PixelIcon, type PixelIconName } from '../ui/PixelIcon';

export function SectionHeader({
  id,
  path,
  title,
  intro,
  aside,
}: {
  id: string;
  path: string;
  title: string;
  intro?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <header className="section-head">
      <div>
        <p className="section-path" aria-hidden="true">
          ~/crypt/{path}
          <span className="blink">_</span>
        </p>
        <h2 id={id}>{title}</h2>
        {intro && <p className="section-intro">{intro}</p>}
      </div>
      {aside}
    </header>
  );
}

export function Panel({
  title,
  icon,
  tone,
  children,
}: {
  title: string;
  icon?: PixelIconName;
  tone?: 'danger';
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section
      className={tone === 'danger' ? 'px-panel px-panel-danger' : 'px-panel'}
      aria-labelledby={headingId}
    >
      <h3 className="px-panel-title" id={headingId}>
        {icon && <PixelIcon name={icon} size={18} />}
        {title}
      </h3>
      <div className="px-panel-body">{children}</div>
    </section>
  );
}

/** A label + hint on the left, the control on the right. */
export function Row({
  label,
  hint,
  htmlFor,
  stack,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  htmlFor?: string;
  /** Put the control under the text (for wide inputs). */
  stack?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={stack ? 'row row-stack' : 'row'}>
      <div className="row-text">
        {htmlFor ? (
          <label className="row-label" htmlFor={htmlFor}>
            {label}
          </label>
        ) : (
          <span className="row-label">{label}</span>
        )}
        {hint && <p className="row-hint">{hint}</p>}
      </div>
      <div className="row-control">{children}</div>
    </div>
  );
}

export function Switch({
  id,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <span className="switch-wrap">
      <span className="switch-state" aria-hidden="true">
        {checked ? 'ON' : 'OFF'}
      </span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="px-switch"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </span>
  );
}

/** A radio group drawn as a row of pixel keys; arrow keys move the choice. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; icon?: PixelIconName }[];
  onChange: (value: T) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            className={selected ? 'segment segment-on' : 'segment'}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {option.icon && <PixelIcon name={option.icon} size={18} />}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** One-line terminal-style status output under a section. */
export function LogLine({ message, tone }: { message: string | null; tone?: 'error' }) {
  if (!message) return null;
  return (
    <p className={tone === 'error' ? 'log-line log-line-error' : 'log-line'} role="status">
      <span className="log-prompt" aria-hidden="true">
        &gt;
      </span>
      {message}
    </p>
  );
}
