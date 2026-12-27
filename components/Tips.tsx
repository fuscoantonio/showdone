"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

/* One tooltip for the whole app, in place of the browser's own `title`,
   which is small, slow and cut short. Anything with `data-tip` gets it, and
   `data-tip-head` adds a first line in bold. It shows on hover after a pause,
   at once when moving from one tip to the next, and on keyboard focus. */
const WAIT_MS = 350;

type Tip = { head: string; text: string; x: number; y: number; below: boolean };

export function Tips() {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const on = useRef<Element | null>(null);
  /* a tip was showing a moment ago: the next one needs no pause */
  const warm = useRef(0);

  useEffect(() => {
    const clear = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
    const hide = () => {
      clear();
      if (on.current) { on.current.removeAttribute("aria-describedby"); warm.current = Date.now(); }
      on.current = null;
      setTip(null);
    };
    const show = (el: Element) => {
      const text = el.getAttribute("data-tip") ?? "";
      const head = el.getAttribute("data-tip-head") ?? "";
      if (!text && !head) return;
      const r = el.getBoundingClientRect();
      on.current = el;
      el.setAttribute("aria-describedby", "tip");
      setTip({ head, text, x: r.left + r.width / 2, y: r.top < 120 ? r.bottom : r.top, below: r.top < 120 });
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const el = (e.target as Element | null)?.closest?.("[data-tip]") ?? null;
      if (el === on.current) return;
      hide();
      if (!el) return;
      if (Date.now() - warm.current < 500) show(el);
      else timer.current = setTimeout(() => show(el), WAIT_MS);
    };
    const focus = (e: FocusEvent) => {
      const el = (e.target as Element | null)?.closest?.("[data-tip]") ?? null;
      hide();
      if (el && (e.target as Element).matches(":focus-visible")) show(el);
    };
    document.addEventListener("pointerover", over);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", hide);
    document.addEventListener("pointerdown", hide);
    document.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      clear();
      document.removeEventListener("pointerover", over);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("pointerdown", hide);
      document.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, []);

  /* centred on what it describes, kept inside the window */
  const [left, setLeft] = useState(0);
  useLayoutEffect(() => {
    const w = box.current?.offsetWidth ?? 0;
    if (tip) setLeft(Math.min(Math.max(8, tip.x - w / 2), window.innerWidth - w - 8));
  }, [tip]);

  if (!tip) return null;
  return (
    <div ref={box} id="tip" role="tooltip" className="app-tip"
         style={tip.below ? { top: tip.y + 8, left } : { bottom: window.innerHeight - tip.y + 8, left }}>
      {tip.head && <b>{tip.head}</b>}
      {tip.text && <span>{tip.text}</span>}
    </div>
  );
}
