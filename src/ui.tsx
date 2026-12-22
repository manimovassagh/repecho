// Small design-system pieces: icons, confirmation sheet, switch, stat tiles.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

const PATHS: Record<string, ReactNode> = {
  back: <path d="M15 18l-6-6 6-6" />,
  chevron: <path d="M9 6l6 6-6 6" />,
  settings: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  undo: <path d="M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  alert: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5.5M12 16.5v.01" />
    </>
  ),
  trash: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  dumbbell: <path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  stack: <path d="M4 17h16M4 12h16M4 7h16" />,
  volume: <path d="M5 20V11M12 20V5M19 20v-6" />,
  logout: <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3" />,
  refresh: <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4.5V11h-6.5" />,
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.6 9.2a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .8-1 1.5v.4M12 16.8v.01" />
    </>
  ),
  edit: <path d="M4 20h4L19 9l-4-4L4 16v4z" />,
  list: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  bolt: <path d="M13 3L5 14h6l-1 7 8-11h-6l1-7z" />,
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </>
  ),
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {PATHS[name]}
    </svg>
  );
}

/* ---------- Confirmation sheet (replaces window.confirm) ---------- */

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  icon?: IconName;
}

type ConfirmFn = (o: ConfirmOptions) => Promise<boolean>;
const ConfirmCtx = createContext<ConfirmFn>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const [closing, setClosing] = useState(false);
  const primary = useRef<HTMLButtonElement>(null);

  const confirm = useCallback<ConfirmFn>((o) => new Promise((resolve) => setReq({ ...o, resolve })), []);

  const done = useCallback(
    (v: boolean) => {
      if (!req) return;
      setClosing(true);
      window.setTimeout(() => {
        req.resolve(v);
        setReq(null);
        setClosing(false);
      }, 160);
    },
    [req],
  );

  useEffect(() => {
    if (!req) return;
    primary.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && done(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [req, done]);

  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      {req && (
        <div className={`backdrop ${closing ? 'out' : ''}`} onClick={() => done(false)}>
          <div
            className="dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="dlg-title"
            aria-describedby={req.message ? 'dlg-msg' : undefined}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`dialog-icon ${req.danger ? 'danger' : ''}`}>
              <Icon name={req.icon ?? (req.danger ? 'trash' : 'help')} size={24} />
            </div>
            <h2 id="dlg-title">{req.title}</h2>
            {req.message && <p id="dlg-msg">{req.message}</p>}
            <div className="dialog-actions">
              <button ref={primary} className={req.danger ? 'btn danger-solid' : 'btn primary'} onClick={() => done(true)}>
                {req.confirmLabel}
              </button>
              <button className="btn quiet" onClick={() => done(false)}>
                {req.cancelLabel ?? 'Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmCtx.Provider>
  );
}

/* ---------- Switch ---------- */

export function Switch({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="row-item switch-row">
      <span className="row-text">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </span>
      <span className={`switch ${checked ? 'on' : ''}`}>
        <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="knob" />
      </span>
    </label>
  );
}

/* ---------- Stats ---------- */

export function Stats({ items }: { items: { icon: IconName; label: string; value: string }[] }) {
  return (
    <div className="stats" style={{ ["--cols" as string]: items.length === 4 ? 2 : items.length }}>
      {items.map((s) => (
        <div className="stat" key={s.label}>
          <Icon name={s.icon} size={18} />
          <b>{s.value}</b>
          <small>{s.label}</small>
        </div>
      ))}
    </div>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="skeleton-list" aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skeleton" />
      ))}
    </div>
  );
}
