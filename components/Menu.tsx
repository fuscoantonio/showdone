"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Dots } from "./Icons";

export type MenuItem = { label: string; href?: string; onSelect?: () => void; danger?: boolean };

export function Menu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div className="menu" ref={box}>
      <button type="button" className="icon-btn" aria-label={label} aria-haspopup="menu" aria-expanded={open}
        onClick={() => setOpen((o) => !o)}><Dots /></button>
      {open && (
        <div className="menu-pop" role="menu">
          {items.map((it) => it.href
            ? <Link key={it.label} href={it.href} role="menuitem" className="menu-item">{it.label}</Link>
            : <button key={it.label} type="button" role="menuitem" className={`menu-item${it.danger ? " danger" : ""}`}
                onClick={() => { setOpen(false); it.onSelect?.(); }}>{it.label}</button>)}
        </div>
      )}
    </div>
  );
}
