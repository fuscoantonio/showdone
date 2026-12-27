"use client";

import Link from "next/link";
import { BookmarkButton } from "./BookmarkButton";
import type { Bookmark } from "@/lib/bookmarks";
import { useEffect, useRef, useState } from "react";
import type { Follow } from "@/lib/follow";
import { traitFor, type Trait } from "@/lib/traits";
import { SIGNAL_LABEL, type Moment, type MomentStatus } from "@/lib/moments";
import { BackTo, keepInView, takeover, whereIs } from "./video/Follow";

/* past this many traits the chips become one menu */
const CHIPS = 4;

/* What a review lets the list follow: its playhead. A review where nothing plays has none. */
export type Following = { follow: Follow; jump: number; nowLabel: string; onTouch: () => void; onBack: () => void };

/* The findings of any content: the same panel on every review. What a medium
   changes is given: where a finding is (`placeOf`, `atOf`), whether the list
   follows a playhead, and whether its signals say anything. */
export function Findings({ status, total, visible, traits, declared, trait, selRef, hiddenCount, copied, bookmarkOf, placeOf, atOf,
                           following, signals = true, processHref, unread, className,
                           onTrait, onPick, onCopy, onHide, onUnhide, onClose }: {
  status: MomentStatus | null;
  total: number;
  onClose?: () => void;
  visible: Moment[];
  /* the traits this media was analysed for */
  traits: Trait[];
  /* whether the workspace declares any at all */
  declared: boolean;
  trait: string;
  selRef: string | null;
  hiddenCount: number;
  copied: string | null;
  bookmarkOf: (m: Moment) => Bookmark;
  /* where a finding is, on its card (a span of time, a page) and in its actions (where its link opens) */
  placeOf: (m: Moment) => string;
  atOf: (m: Moment) => string;
  following?: Following;
  signals?: boolean;
  /* where to ask for the content to be looked at, when it has not been */
  processHref?: string;
  /* what could not be loaded, said in place of the list */
  unread?: string | null;
  className?: string;
  onTrait: (slug: string) => void;
  onPick: (m: Moment) => void;
  onCopy: (m: Moment) => void;
  onHide: (m: Moment) => void;
  onUnhide: () => void;
}) {
  const none = total === 0 || traits.length === 0;
  const list = useRef<HTMLOListElement>(null);
  const [dir, setDir] = useState<"up" | "down">("down");
  const card = () => list.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(selRef ?? "")}"]`) ?? null;
  /* the selection only moves while playing if the list follows, or when the
     reader chose: either way, show it */
  /* a list that follows nothing stays where the reader put it, and shows the pick */
  const locked = following?.follow.locked ?? false;
  useEffect(() => { if (following ? locked : selRef) keepInView(list.current, card()); }, [selRef, following?.jump, locked]);
  useEffect(() => { if (following && !locked) setDir(whereIs(list.current, card())); }, [locked, selRef]);
  return (
    <section aria-labelledby="mo-h" className={`moments${className ? ` ${className}` : ""}`}>
      <div className="moments-head">
        <h2 id="mo-h">Findings</h2>
        <span className="note">{visible.length} of {total}</span>
        {onClose && <button type="button" className="close" aria-label="Close the findings panel" onClick={onClose}>×</button>}
      </div>

      {unread ? (
        <p className="empty" role="status">{unread}</p>
      ) : none ? (
        <>
          <p className="empty">
            {!declared ? "This workspace declares no traits yet, so there is nothing to look for."
              : status === "ready" ? "Nothing here matched a trait."
              : "Not looked at for traits yet."}
            {declared && status !== "ready" && processHref && <>{" "}<Link href={processHref}>Look for findings</Link></>}
          </p>
        </>
      ) : (
        <>
          {/* a few traits read best as chips; past that they would push the list down a row each, so one menu */}
          {traits.length <= CHIPS ? (
            <div role="group" aria-label="Traits" className="chips">
              <button type="button" className="chip" aria-pressed={trait === "all"} onClick={() => onTrait("all")}>All traits</button>
              {traits.map((L) => (
                <button key={L.slug} type="button" className="chip" aria-pressed={trait === L.slug} onClick={() => onTrait(L.slug)}>
                  <span className="dot" style={{ background: L.color }} />{L.name}
                </button>
              ))}
            </div>
          ) : (
            <div className="chips">
              <label className="trait-pick">
                <span className="dot" style={{ background: traits.find((L) => L.slug === trait)?.color ?? "transparent" }} />
                <select aria-label="Traits" value={trait} onChange={(e) => onTrait(e.target.value)}>
                  <option value="all">All {traits.length} traits</option>
                  {traits.map((L) => <option key={L.slug} value={L.slug}>{L.name}</option>)}
                </select>
              </label>
            </div>
          )}
          {hiddenCount > 0 && (
            <div className="sortbar">
              <button type="button" className="btn-text" onClick={onUnhide}>{hiddenCount} set aside · show</button>
            </div>
          )}
          {visible.length ? (
            <ol className="mlist" ref={list} {...(following ? takeover(following.onTouch) : {})}
                onScroll={() => { if (following && !locked) setDir(whereIs(list.current, card())); }}>
              {visible.map((m) => (
                <Card key={m.key} m={m} L={traitFor(traits, m.trait)} on={m.key === selRef} bookmarkOf={bookmarkOf}
                      copied={copied === m.key} place={placeOf(m)} at={atOf(m)} signals={signals} onPick={onPick} onCopy={onCopy} onHide={onHide} />
              ))}
            </ol>
          ) : (
            <p className="empty">No findings under this trait{hiddenCount ? " that are not set aside" : ""}.</p>
          )}
          {following && <BackTo label={locked ? null : following.nowLabel} dir={dir} onBack={following.onBack} />}
        </>
      )}
    </section>
  );
}

function Card({ m, L, on, bookmarkOf, copied, place, at, signals, onPick, onCopy, onHide }: {
  m: Moment; L: Trait; on: boolean; bookmarkOf: (m: Moment) => Bookmark; copied: boolean; place: string; at: string; signals: boolean;
  onPick: (m: Moment) => void; onCopy: (m: Moment) => void; onHide: (m: Moment) => void;
}) {
  return (
    <li className={`moment${on ? " on" : ""}`} data-key={m.key} style={on ? { borderColor: L.color } : undefined}>
      <BookmarkButton bkey={m.key} make={() => bookmarkOf(m)} what={at ? `${L.short} at ${at}` : L.short} className="line-add moment-add" />
      <button type="button" className="moment-pick" aria-current={on ? "true" : undefined} onClick={() => onPick(m)}>
        <span className="moment-top">
          <span className="mono">{place}</span>
          <span className="trait"><span className="dot" style={{ background: L.color }} />{L.short}</span>
          <span className="spacer" />
          <span className="pips" role="img" aria-label={`Heat ${m.heat} of 5`}>
            {[1, 2, 3, 4, 5].map((i) => (
              <span key={i} style={{ height: 6 + i * 2, background: i <= m.heat ? L.color : "#3A3F47" }} />
            ))}
          </span>
        </span>
        <span className="moment-why">{m.why}</span>
        {m.quote && (
          <span className="moment-quote">“{m.quote}”{m.who && <span className="by"> · {m.who}</span>}</span>
        )}
        {signals && (
          <span className="signals">
            {m.signals.map((s) => <span key={s} className="signal">{SIGNAL_LABEL[s]}</span>)}
            {m.learned && <span className="signal learned">Like lines you stopped on before</span>}
          </span>
        )}
      </button>
      {on && (
        <div className="moment-actions">
          <button type="button" className="btn-small edge" onClick={() => onCopy(m)}>
            {copied ? "Link copied" : at ? `Copy link at ${at}` : "Copy link"}
          </button>
          <button type="button" className="btn-small edge" style={{ color: "#C9CDD3" }} onClick={() => onHide(m)}>Not it</button>
        </div>
      )}
    </li>
  );
}
