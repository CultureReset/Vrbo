'use client';

/**
 * Shared UI primitives.
 *
 * The sheet is the centrepiece: on a phone it slides up from the bottom edge
 * within thumb reach, and on a wide screen the same component renders as a
 * centred dialog. Nothing that uses it needs to know which.
 */

import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Minus, Plus, Star, X } from './icons';

// ---------------------------------------------------------------------------
// Sheet / dialog
// ---------------------------------------------------------------------------

export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose(): void;
  title?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    // Escape closes; the body is frozen so the page behind cannot scroll.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');

    // Move focus into the panel so screen readers and keyboards follow.
    const timer = setTimeout(() => panelRef.current?.focus(), 30);

    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('no-scroll');
      clearTimeout(timer);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden />
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={panelRef}
        tabIndex={-1}
      >
        <div className="sheet-grip" />
        {title && (
          <div className="sheet-header">
            <h2 className="t-lg strong">{title}</h2>
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <X size={20} />
            </button>
          </div>
        )}
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-footer">{footer}</div>}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Form pieces
// ---------------------------------------------------------------------------

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label?: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="field">
      {label && <span className="label">{label}</span>}
      {children}
      {error ? <span className="error-text">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

export function Stepper({
  label,
  sublabel,
  value,
  onChange,
  min = 0,
  max = 20,
}: {
  label: string;
  sublabel?: string;
  value: number;
  onChange(next: number): void;
  min?: number;
  max?: number;
}) {
  return (
    <div className="switch-row">
      <div>
        <div className="semibold">{label}</div>
        {sublabel && <div className="t-xs muted">{sublabel}</div>}
      </div>
      <div className="row" style={{ gap: 'var(--sp-3)' }}>
        <button
          type="button"
          className="icon-btn"
          style={{ border: '1px solid var(--ink-300)' }}
          onClick={() => onChange(Math.max(min, value - 1))}
          disabled={value <= min}
          aria-label={`Decrease ${label}`}
        >
          <Minus size={16} />
        </button>
        <span className="tabular semibold" style={{ minWidth: 24, textAlign: 'center' }}>
          {value}
        </span>
        <button
          type="button"
          className="icon-btn"
          style={{ border: '1px solid var(--ink-300)' }}
          onClick={() => onChange(Math.min(max, value + 1))}
          disabled={value >= max}
          aria-label={`Increase ${label}`}
        >
          <Plus size={16} />
        </button>
      </div>
    </div>
  );
}

export function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange(next: boolean): void;
}) {
  const id = useId();
  return (
    <div className="switch-row">
      <label htmlFor={id} style={{ cursor: 'pointer' }}>
        <div className="semibold">{label}</div>
        {hint && <div className="t-xs muted">{hint}</div>}
      </label>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        style={{ width: 22, height: 22, accentColor: 'var(--blue-700)' }}
      />
    </div>
  );
}

/** A collapsible section — used heavily to keep long mobile pages scannable. */
export function Accordion({
  title,
  children,
  defaultOpen = false,
}: {
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={{ borderBottom: '1px solid var(--ink-100)' }}>
      <button
        className="row-between"
        style={{ width: '100%', padding: 'var(--sp-4) 0', textAlign: 'left' }}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="semibold t-md">{title}</span>
        <ChevronDown
          size={18}
          className=""
          {...({ style: { transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .2s' } } as object)}
        />
      </button>
      {open && <div style={{ paddingBottom: 'var(--sp-4)' }}>{children}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Display
// ---------------------------------------------------------------------------

export function Rating({ value, count, size = 14 }: { value: number | null; count?: number; size?: number }) {
  if (value === null) return <span className="t-sm muted">New listing</span>;
  return (
    <span className="rating t-sm">
      <Star size={size} filled />
      <span>{value.toFixed(1)}</span>
      {count !== undefined && count > 0 && <span className="muted" style={{ fontWeight: 400 }}>({count})</span>}
    </span>
  );
}

export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <span className="stars" aria-label={`${value} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={size} filled={n <= Math.round(value)} />
      ))}
    </span>
  );
}

export function Empty({
  icon,
  title,
  body,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  body?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <h3 className="t-lg" style={{ marginBottom: 'var(--sp-2)' }}>
        {title}
      </h3>
      {body && <p className="t-sm" style={{ maxWidth: 380, margin: '0 auto var(--sp-4)' }}>{body}</p>}
      {action}
    </div>
  );
}

export function Alert({
  kind = 'info',
  children,
}: {
  kind?: 'info' | 'error' | 'warn' | 'ok';
  children: React.ReactNode;
}) {
  return <div className={`alert alert-${kind}`}>{children}</div>;
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="row center" style={{ justifyContent: 'center', padding: 'var(--sp-8)', gap: 'var(--sp-3)' }}>
      <span className="spinner" />
      {label && <span className="t-sm muted">{label}</span>}
    </div>
  );
}

export function SkeletonCard() {
  return (
    <div>
      <div className="skeleton" style={{ aspectRatio: '4 / 3', borderRadius: 'var(--r-lg)' }} />
      <div className="skeleton" style={{ height: 14, marginTop: 'var(--sp-3)', width: '70%' }} />
      <div className="skeleton" style={{ height: 12, marginTop: 'var(--sp-2)', width: '45%' }} />
    </div>
  );
}

export function Avatar({
  src,
  name,
  size = 40,
}: {
  src?: string | null;
  name: string;
  size?: number;
}) {
  const letters = name
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        style={{ borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
      />
    );
  }

  return (
    <span
      aria-hidden
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        display: 'grid',
        placeItems: 'center',
        background: 'var(--blue-100)',
        color: 'var(--blue-800)',
        fontWeight: 700,
        fontSize: size * 0.38,
        flexShrink: 0,
      }}
    >
      {letters || '?'}
    </span>
  );
}

/** Segmented control — the mobile stand-in for a sidebar or tab strip. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; badge?: number }[];
  value: T;
  onChange(next: T): void;
}) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
          {o.badge !== undefined && o.badge > 0 && (
            <span className="badge badge-accent" style={{ marginLeft: 6 }}>
              {o.badge}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export function CheckList({ items }: { items: string[] }) {
  return (
    <ul className="stack stack-2">
      {items.map((item) => (
        <li key={item} className="row" style={{ alignItems: 'flex-start' }}>
          <span style={{ color: 'var(--ok-500)', marginTop: 2 }}>
            <Check size={16} />
          </span>
          <span className="t-sm">{item}</span>
        </li>
      ))}
    </ul>
  );
}
