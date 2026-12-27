"use client";

import { useEffect, useRef, useState } from "react";
import { ARRANGEMENTS, columns, type Arrangement } from "@/lib/layout";

const WORD = { video: "Video", transcript: "Transcript", moments: "Findings" } as const;

export function LayoutMenu({ arrangement, onChoose }: {
  arrangement: Arrangement; onChoose: (a: Arrangement) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [open]);

  return (
    <div className="layout-menu" ref={box}>
      <button type="button" ref={button} className="icon-toggle" aria-expanded={open} aria-controls="layout-choices"
              aria-label="Layout" data-tip={open ? undefined : "Arrange the columns"} onClick={() => setOpen(!open)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="2" /><path d="M10 4v16M16 4v16" />
        </svg>
      </button>
      {open && (
        <div id="layout-choices" className="layout-choices" role="radiogroup" aria-label="Arrangement of the columns">
          {ARRANGEMENTS.map((a) => (
            <button key={a.id} type="button" role="radio" aria-checked={a.id === arrangement.id} aria-label={a.label}
                    className="layout-choice" onClick={() => { onChoose(a); setOpen(false); button.current?.focus(); }}>
              <span className="layout-mini" aria-hidden="true">
                {columns(a).map((c) => <span key={c} className={`mini-${c}`}>{WORD[c]}</span>)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
