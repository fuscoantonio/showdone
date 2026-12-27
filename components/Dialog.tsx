"use client";

import { useEffect, useRef, useState } from "react";

/* A confirmation over the page. Escape and the backdrop cancel; focus starts
   on the safe choice. */
export function Confirm({ title, body, confirm, cancel = "Cancel", danger = false, busy = false, onConfirm, onCancel }: {
  title: string; body: React.ReactNode; confirm: string; cancel?: string; danger?: boolean; busy?: boolean;
  onConfirm: () => void; onCancel: () => void;
}) {
  const safe = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    safe.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onCancel]);
  return (
    <div className="backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dialog-h" aria-describedby="dialog-b">
        <h2 id="dialog-h">{title}</h2>
        <div id="dialog-b" className="dialog-body">{body}</div>
        <div className="dialog-actions">
          <button type="button" ref={safe} className="btn-secondary" onClick={onCancel} disabled={busy}>{cancel}</button>
          <button type="button" className={danger ? "btn-danger solid" : "btn-primary"} onClick={onConfirm} disabled={busy}>{confirm}</button>
        </div>
      </div>
    </div>
  );
}

/* A dialog asking for one line of text, such as a name. */
export function Prompt({ title, label, initial = "", confirm, busy = false, error = "", onConfirm, onCancel }: {
  title: string; label: string; initial?: string; confirm: string; busy?: boolean; error?: string;
  onConfirm: (value: string) => void; onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.select();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onCancel]);
  const ok = value.trim().length > 0 && !busy;
  return (
    <div className="backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-h"
        onSubmit={(e) => { e.preventDefault(); if (ok) onConfirm(value.trim()); }}>
        <h2 id="dialog-h">{title}</h2>
        <label className="dialog-field">{label}
          <input ref={field} value={value} maxLength={300} onChange={(e) => setValue(e.target.value)} />
        </label>
        <p className="dialog-error" role="status">{error}</p>
        <div className="dialog-actions">
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={!ok}>{confirm}</button>
        </div>
      </form>
    </div>
  );
}
