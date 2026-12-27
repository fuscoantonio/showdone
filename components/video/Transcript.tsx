"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BookmarkButton } from "../BookmarkButton";
import type { Bookmark } from "@/lib/bookmarks";
import type { Hit, Line } from "@/lib/api";
import { follows, type Follow } from "@/lib/follow";
import { voiceOf, type Voice } from "@/lib/presence";
import { joinWin, LEAD, marks, WINDOW } from "@/lib/text";
import { clock } from "@/lib/time";
import { BackTo, keepInView, takeover, whereIs } from "./Follow";

export type Win = { start: number; window: number; lines: Line[] };

/* The window is swapped only when the time leaves it or comes within MARGIN
   of its end, so choosing a line inside it does not swap the list out from
   under the pointer. */
const MARGIN = 20;

export type Pick = { id: string; t: number; end: number; text: string; who: string | null; href?: string };

export function Transcript({ externalId, total, first, time, follow, playing, jump, layout, onTouch, onBack, onClose,
                             wash, voices, bookmarkOf, onPlay }: {
  externalId: string;
  total: number;
  first: Win | null;
  onClose: () => void;
  time: number;
  follow: Follow;
  playing: boolean;
  jump: number;
  /* changes when the pane moves beside or under the video: lines move too */
  layout: string;
  onTouch: () => void;
  onBack: () => void;
  wash: string;
  voices: Voice[];
  bookmarkOf: (line: Pick) => Bookmark;
  onPlay: (t: number) => void;
}) {
  const [win, setWin] = useState<Win | null>(first);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; count: number; hits: Hit[] } | null>(null);
  const [at, setAt] = useState(-1);
  const [finding, setFinding] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const pane = useRef<HTMLDivElement>(null);
  const [dir, setDir] = useState<"up" | "down">("down");

  /* Lines joined on above would push the ones being read down by their
     height, so the pane keeps its distance from the bottom across the join. */
  const keepFromBottom = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = pane.current;
    if (el && keepFromBottom.current !== null) el.scrollTop = el.scrollHeight - keepFromBottom.current;
    keepFromBottom.current = null;
  }, [win]);
  useEffect(() => { onEdge(); }, [win, loading, found]);
  const EDGE_PX = 900;
  function onEdge() {
    const el = pane.current;
    if (!el || found || loading || !win) return;
    if (el.scrollTop < EDGE_PX && win.start > 0) load(win.start - WINDOW, "before");
    else if (el.scrollTop + el.clientHeight > el.scrollHeight - EDGE_PX && win.start + win.window < total) load(win.start + win.window, "after");
  }

  async function load(start: number, join?: "before" | "after") {
    pending.current?.abort();
    const ac = new AbortController();
    pending.current = ac;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/transcript/${encodeURIComponent(externalId)}?start=${Math.max(0, Math.floor(start))}&window=${WINDOW}`, { signal: ac.signal });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body) throw new Error(typeof body?.detail === "string" ? body.detail : "The transcript did not load.");
      const got = body as Win;
      if (join) {
        if (join === "before" && pane.current) keepFromBottom.current = pane.current.scrollHeight - pane.current.scrollTop;
        setWin((now) => (now ? joinWin(now, got) : got));
      } else setWin(got);
    } catch (err) {
      if (!ac.signal.aborted) setError((err as Error).message || "The transcript did not load.");
    } finally {
      if (pending.current === ac) setLoading(false);
    }
  }

  useEffect(() => {
    if (!follow.locked) return;
    if (win && time >= win.start && time < win.start + win.window - MARGIN) return;
    load(time - LEAD);
    /* deliberately not on `win`: the window it compares against is read fresh */
  }, [time, follow.locked]);

  function step(by: 1 | -1) {
    if (!found || !found.hits.length) return;
    const n = found.hits.length;
    const next = at === -1 ? (by === 1 ? 0 : n - 1) : (at + by + n) % n;
    setAt(next);
    onPlay(found.hits[next].t);
    window.requestAnimationFrame(() => {
      const row = pane.current?.querySelector<HTMLElement>(`[data-hit="${next}"]`);
      if (row) keepInView(pane.current, row);
    });
  }

  async function find(e: React.FormEvent) {
    e.preventDefault();
    const words = q.trim();
    if (!words) { setFound(null); setAt(-1); return; }
    if (found && found.q === words) { step(1); return; }
    setFinding(true);
    setError("");
    try {
      const res = await fetch(`/api/find/${encodeURIComponent(externalId)}?q=${encodeURIComponent(words)}`);
      const body = await res.json().catch(() => null);
      if (!res.ok || !body) throw new Error(typeof body?.detail === "string" ? body.detail : "Find did not answer.");
      const hits: Hit[] = body.hits ?? [];
      setFound({ q: words, count: body.count ?? hits.length, hits });
      setAt(hits.length ? 0 : -1);
      if (hits.length) onPlay(hits[0].t);
    } catch (err) {
      setError((err as Error).message || "Find did not answer.");
    } finally {
      setFinding(false);
    }
  }

  const lines = win?.lines ?? [];
  let current = -1;
  lines.forEach((l, i) => { if (l.t <= time + 0.5) current = i; });
  if (current !== -1 && time - lines[current].t > 120) current = -1;
  const inWindow = !!win && time >= win.start && time < win.start + win.window;
  const line = () => pane.current?.querySelector<HTMLElement>(`[data-i="${current}"]`) ?? null;

  useEffect(() => {
    if (!found && follows(follow, playing)) keepInView(pane.current, line());
  }, [current, playing, follow.locked, win]);
  useEffect(() => {
    if (!found && follow.locked) keepInView(pane.current, line());
  }, [jump, win, layout]);
  useEffect(() => {
    if (!follow.locked) setDir(whereIs(pane.current, line()));
  }, [follow.locked, current]);

  const pick = (l: { t: number; text: string; who: string | null; action?: { href: string } }, next?: number): Pick => {
    const end = next !== undefined && next > l.t ? Math.min(next, l.t + 60) : l.t + 15;
    return { id: `${externalId}@${l.t}`, t: l.t, end, text: l.text, who: l.who, href: l.action?.href };
  };

  return (
    <section aria-labelledby="tx-h" className="panel transcript">
      <div className="tx-head">
        <h2 id="tx-h" className="h2">
          Transcript
          <span className="around">
            {found ? (at >= 0 && found.count > 1 ? `: match ${at + 1} of ${found.count} for “${found.q}”`
              : `: ${found.count} ${found.count === 1 ? "match" : "matches"} for “${found.q}”`)
              : inWindow || !win ? ` around ${clock(time)}` : ` from ${clock(win.start)}`}
          </span>
        </h2>
        <form className="find" role="search" onSubmit={find}>
          <label htmlFor="find-q" className="sr">Search the transcript</label>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" />
          </svg>
          <input id="find-q" type="search" placeholder="Search" value={q}
                 onChange={(e) => { setQ(e.target.value); if (!e.target.value) { setFound(null); setAt(-1); } }}
                 onKeyDown={(e) => {
                   if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); step(-1); }
                   else if (e.key === "Escape") { setQ(""); setFound(null); setAt(-1); e.currentTarget.blur(); }
                 }} />
        </form>
        <button type="button" className="close" aria-label="Close the transcript" onClick={onClose}>×</button>
      </div>

      <p className="alert" role="status">{error || (finding ? "Finding…" : loading ? "Loading the transcript…" : "")}</p>

      <div className="tx-pane" ref={pane} {...takeover(onTouch)}
           onScroll={() => { if (!follow.locked) setDir(whereIs(pane.current, line())); onEdge(); }}>
      {found ? (
        found.hits.length ? (
          <ol className="lines">
            {found.hits.map((h, k) => (
              <Row key={h.ref} hit={k} t={h.t} who={h.who} unsure={false} voices={voices} on={k === at} wash={wash}
                   text={marks(h.text, found.q).map((p, i) => p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>)}
                   bkey={`${externalId}@${h.t}`} make={() => bookmarkOf(pick(h))} onPlay={onPlay} />
            ))}
          </ol>
        ) : <p className="empty">Nothing here says “{found.q}”.</p>
      ) : lines.length ? (
        <ol className="lines">
          {lines.map((l, i) => (
            <Row key={`${l.t}-${i}`} i={i} t={l.t} who={l.who} unsure={l.who_verified === false} voices={voices}
                 on={i === current} wash={wash} text={l.text}
                 bkey={`${externalId}@${l.t}`} make={() => bookmarkOf(pick(l, lines[i + 1]?.t))} onPlay={onPlay} />
          ))}
        </ol>
      ) : (
        !loading && <p className="empty">{win ? "Nobody speaks in this stretch." : "The transcript did not load."}</p>
      )}
      </div>
      <BackTo label={!follow.locked && !found ? `Back to ${clock(time)}` : null}
              dir={dir} onBack={onBack} />

      {found && (
        <div className="tx-foot">
          <button type="button" className="btn-text" onClick={() => { setFound(null); setQ(""); setAt(-1); }}>Back to the transcript</button>
        </div>
      )}
    </section>
  );
}

function Row({ i, hit, t, who, unsure, voices, on, wash, text, bkey, make, onPlay }: {
  i?: number; hit?: number; t: number; who: string | null; unsure: boolean; voices: Voice[]; on: boolean; wash: string;
  text: React.ReactNode; bkey: string; make: () => Bookmark; onPlay: (t: number) => void;
}) {
  const v = voiceOf(voices, who);
  return (
    <li className="line" data-i={i} data-hit={hit} style={{ background: on ? wash : "transparent" }} aria-current={on ? "true" : undefined}>
      <button type="button" className="line-time" aria-label={`Go to ${clock(t)}`} onClick={() => onPlay(t)}>{clock(t)}</button>
      {who
        ? <span className={`who${unsure ? " unsure" : ""}`} style={{ background: v.color, color: v.ink }}
                data-tip={unsure ? "Name not yet confirmed by a person" : undefined}>{who}</span>
        : <span className="who none">Unnamed</span>}
      <span className="line-text" style={{ color: on ? "#EDEEF0" : "#C9CDD3" }}>{text}</span>
      <BookmarkButton bkey={bkey} make={make} what={`line at ${clock(t)}`} className="line-add" />
    </li>
  );
}
