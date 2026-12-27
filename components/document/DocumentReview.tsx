"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { address, byPage, cite, clampPage, findAll, laneCells, momentsOnPassages, onPage, parseDocText, partCite, partOf, partRange,
         passageAt, passageCite, place, quoteParts, textParts, views, type DocText, type Hit, type Passage, type View } from "@/lib/document";
import { bookmarkUrl, LIMIT, type Bookmark } from "@/lib/bookmarks";
import { analysedTraits, sortMoments, visibleMoments, type Moment, type MomentTraits } from "@/lib/moments";
import { typing } from "@/lib/playback";
import { laneOrder, tint, traitFor, type Trait } from "@/lib/traits";
import { BookmarkButton } from "../BookmarkButton";
import { Findings } from "../Findings";
import { SliceScope, useSetAside } from "../stores";

export type DocumentReviewProps = {
  externalId: string;
  title: string;
  meta: string[];
  extent: string;
  /* how many pages are pictured, each one's width and height in points */
  pages: number;
  sizes: [number, number][];
  /* whether the service has read its text */
  hasText: boolean;
  query: { view?: string; p?: string; at?: string };
  /* its moments by trait, and the workspace's traits they are drawn with */
  answer: MomentTraits | null;
  traits: Trait[];
  /* what could not be loaded for the findings, as a person reads it */
  unread?: string | null;
  /* a picture, read as a document of one page: no pages to turn,
     and nothing to cite where a document says its page */
  image?: boolean;
};

type TextState = "loading" | "ready" | "failed";
const LETTER: [number, number] = [612, 792];

/* A document read as pages, as text, or both: the review is made of
   what the document has, and a passage picked in one view is the one shown
   in the other. */
export function DocumentReview(p: DocumentReviewProps) {
  const have = useMemo(() => views(p.pages, p.hasText), [p.pages, p.hasText]);
  /* where the address put the reader when the page came; read once */
  const [start] = useState(() => place(p.query, have, p.pages));
  const [view, setView] = useState<View>(start.view);
  const [page, setPage] = useState(start.page);
  const [at, setAt] = useState<number | null>(start.at);
  const [doc, setDoc] = useState<DocText | null>(null);
  const [state, setState] = useState<TextState>("loading");
  const [hover, setHover] = useState<number | null>(null);
  /* the whole page in the window, or as wide as the column for small print */
  const [fit, setFit] = useState<"page" | "width">("page");
  /* bumped when the text view should bring the selection, or a page, into view */
  const [reveal, setReveal] = useState<{ n: number; to: "passage" | "page" }>({ n: 0, to: "passage" });
  const [trait, setTrait] = useState("all");
  /* find inside the document, over the text already here */
  const [q, setQ] = useState("");
  const [hitAt, setHitAt] = useState(-1);
  const findBox = useRef<HTMLInputElement>(null);
  const scope = useMemo(() => ({ recording: p.externalId }), [p.externalId]);

  /* a workspace that declares no traits proposes nothing, whatever the answer carries */
  const all = useMemo(() => (p.traits.length ? p.answer?.moments ?? [] : []), [p.answer, p.traits]);
  const lanes = useMemo(() => {
    const asked = analysedTraits(p.answer);
    return laneOrder(p.traits.filter((t) => asked.has(t.slug)), null);
  }, [p.answer, p.traits]);
  /* set aside ("Not it") leaves the lanes, the strip and the passages, as it leaves a video's timeline */
  const { hidden, hide, unhide } = useSetAside(p.externalId);
  const kept = useMemo(() => visibleMoments(all, "all", hidden), [all, hidden]);
  const shown = useMemo(() => sortMoments(visibleMoments(all, trait, hidden), "time"), [all, trait, hidden]);
  const onPassage = useMemo(() => momentsOnPassages(shown), [shown]);
  const [picked, setPicked] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const colourOf = (start: number) => {
    const m = onPassage.get(start)?.[0];
    return m ? traitFor(p.traits, m.trait).color : null;
  };

  useEffect(() => {
    if (!p.hasText) return;
    let gone = false;
    fetch(`/api/text/${encodeURIComponent(p.externalId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        if (gone) return;
        const d = parseDocText(raw);
        setDoc(d);
        setState(d ? "ready" : "failed");
        /* an address naming a passage opens on its page */
        const s = d && start.at !== null ? passageAt(d, start.at) : null;
        if (s?.page) setPage(s.page);
        setReveal((r) => ({ n: r.n + 1, to: "passage" }));
      })
      .catch(() => { if (!gone) setState("failed"); });
    return () => { gone = true; };
  }, [p.externalId, p.hasText, start.at]);

  const sel = doc && at !== null ? passageAt(doc, at) : null;
  /* the finding picked, or else the first on the passage picked */
  const onSel = sel ? onPassage.get(sel.start) ?? [] : [];
  const selRef = (onSel.find((m) => m.key === picked) ?? onSel[0])?.key ?? null;
  const hits = useMemo(() => (doc ? findAll(doc, q) : []), [doc, q]);
  const hitsOn = useMemo(() => {
    const out = new Map<number, (Hit & { now: boolean })[]>();
    hits.forEach((h, i) => out.set(h.passage, [...(out.get(h.passage) ?? []), { ...h, now: i === hitAt }]));
    return out;
  }, [hits, hitAt]);
  /* the next or previous match, opening its passage on its page */
  function stepHit(by: 1 | -1) {
    if (!hits.length) return;
    const n = hitAt < 0 ? (by === 1 ? 0 : hits.length - 1) : (hitAt + by + hits.length) % hits.length;
    setHitAt(n);
    setAt(hits[n].start);
    if (hits[n].page) setPage(hits[n].page!);
    setReveal((r) => ({ n: r.n + 1, to: "passage" }));
  }
  /* a document's finding, and a passage picked by hand, as bookmarks */
  const findingMark = (m: Moment): Bookmark => {
    const t = traitFor(p.traits, m.trait);
    return { key: m.key, external_id: p.externalId, title: p.title, start: m.start, end: m.end, kind: "finding",
             trait: { short: t.short, color: t.color }, quote: m.quote, who: null, note: "", href: null,
             place: { cite: p.image ? "" : m.cite || cite(m.page ?? null), page: m.page ?? null } };
  };
  const passageMark = (ps: Passage): Bookmark => ({
    key: `${p.externalId}#p${ps.start}`, external_id: p.externalId, title: p.title, start: ps.start, end: ps.end,
    kind: "passage", trait: null, quote: ps.text.slice(0, LIMIT.quote), who: null, note: "", href: null,
    place: { cite: p.image ? "" : doc ? passageCite(doc, ps) : cite(ps.page), page: ps.page },
  });
  const passageWhat = (ps: Passage) => (passageMark(ps).place?.cite ? `the passage at ${passageMark(ps).place?.cite}` : "this passage");
  useEffect(() => {
    try { window.history.replaceState(null, "", address(view, page, sel?.start ?? at, have)); } catch { /* a convenience */ }
  }, [view, page, at, sel?.start, have]);

  const goPage = (n: number) => setPage(clampPage(n, p.pages));
  function pick(ps: Passage) {
    setAt(ps.start);
    if (ps.page) setPage(ps.page);
  }
  function show(v: View) {
    setView(v);
    if (v === "text") setReveal((r) => ({ n: r.n + 1, to: sel ? "passage" : "page" }));
  }
  function pickMoment(m: Moment) {
    setPicked(m.key);
    setAt(m.start);
    if (m.page) setPage(m.page);
    if (view === "text") setReveal((r) => ({ n: r.n + 1, to: "passage" }));
  }
  const onPageMoments = (n: number) => kept.filter((m) => m.page === n);
  /* a part of a text with no pages: its first finding, else the passage it begins in */
  function toPart(i: number) {
    if (!doc) return;
    const [a, b] = partRange(i, doc.length, textParts(doc));
    const m = kept.find((x) => x.start >= a && x.start < b);
    if (m) { pickMoment(m); return; }
    const ps = passageAt(doc, a);
    if (!ps) return;
    pick(ps);
    setReveal((r) => ({ n: r.n + 1, to: "passage" }));
  }
  const placeOf = useCallback((m: Moment) => (p.image ? "" : m.cite || cite(m.page ?? null)), [p.image]);
  async function copyLink(m: Moment) {
    const url = bookmarkUrl(findingMark(m));
    try {
      await navigator.clipboard.writeText(url);
      setCopied(m.key);
      setTimeout(() => setCopied((c) => (c === m.key ? null : c)), 2000);
    } catch {
      setSaid(`This browser would not copy. The link is ${url}`);
    }
  }
  function stripTo(n: number) {
    goPage(n);
    if (view === "text") setReveal((r) => ({ n: r.n + 1, to: "page" }));
  }

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const el = e.target as HTMLElement | null;
    if (typing({ tag: el?.tagName ?? "body", type: (el as HTMLInputElement | null)?.type, editable: !!el?.isContentEditable })) return;
    /* `/` finds, as in the video review */
    if (e.key === "/" && p.hasText) { e.preventDefault(); findBox.current?.focus(); return; }
    if (view !== "page") return;
    if (e.key === "ArrowLeft" && page > 1) { e.preventDefault(); goPage(page - 1); }
    else if (e.key === "ArrowRight" && page < p.pages) { e.preventDefault(); goPage(page + 1); }
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const pageMark = (n: number | null) => (n ? `${p.externalId}-page-${n}` : "");

  return (
    <SliceScope.Provider value={scope}>
    <main className="doc-review">
      <div className="head slim">
        <div className="head-text">
          <nav aria-label="Breadcrumb" className="crumbs">
            <Link href="/">Library</Link>
          </nav>
          <h1 className="title" data-tip={p.title}>{p.title}</h1>
          <div className="meta">
            {p.meta.map((m, i) => <span key={i}>{m}</span>)}
            {p.extent && <span className="mono">{p.extent}</span>}
          </div>
        </div>
        {(have.length > 1 || p.hasText) && (
          <div className="actions">
            {p.hasText && (
              <form className="find doc-find" role="search" onSubmit={(e) => { e.preventDefault(); stepHit(1); }}>
                <label htmlFor="doc-find-q" className="sr">Find in this document</label>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" />
                </svg>
                <input id="doc-find-q" ref={findBox} type="search" placeholder="Find in this document" value={q}
                       onChange={(e) => { setQ(e.target.value); setHitAt(-1); }}
                       onKeyDown={(e) => {
                         if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); stepHit(-1); }
                         else if (e.key === "Escape") { setQ(""); setHitAt(-1); e.currentTarget.blur(); }
                       }} />
                {q.trim().length >= 2 && (
                  <span className="find-count mono" role="status">
                    {!hits.length ? "none" : hitAt < 0 ? `${hits.length}${hits.length === 2000 ? "+" : ""}`
                      : `${hitAt + 1} of ${hits.length}${hits[hitAt].page && !p.image ? ` \u00b7 ${cite(hits[hitAt].page)}` : ""}`}
                  </span>
                )}
              </form>
            )}
            {have.length > 1 && (
              <div className="seg" role="group" aria-label="Read as">
                <button type="button" aria-pressed={view === "page"} onClick={() => show("page")}>Page</button>
                <button type="button" aria-pressed={view === "text"} onClick={() => show("text")}>Text</button>
              </div>
            )}
          </div>
        )}
      </div>

      {have.length === 0 ? (
        <div className="body">
          <p className="empty">Nothing to read yet: this document has not been processed.{" "}
            <Link href={`/media/${encodeURIComponent(p.externalId)}`}>Process it</Link></p>
        </div>
      ) : (
        <div className="body doc-body">
          {p.pages > 0 && !p.image && (
            <nav className="page-strip" aria-label="Pages">
              <ol>
                {Array.from({ length: p.pages }, (_, i) => i + 1).map((n) => (
                  <li key={n}>
                    <button type="button" aria-current={n === page ? "page" : undefined} aria-label={`Page ${n}`} onClick={() => stripTo(n)}>
                      <img src={`/api/page/${encodeURIComponent(p.externalId)}/${n}`} alt="" loading="lazy"
                           style={{ aspectRatio: ratio(p.sizes[n - 1]) }} />
                      <span className="mono">{n}</span>
                      {onPageMoments(n).length > 0 && (
                        <span className="strip-dots" aria-label={`${onPageMoments(n).length} moment${onPageMoments(n).length === 1 ? "" : "s"}`}>
                          {[...new Set(onPageMoments(n).map((m) => m.trait))].map((slug) => (
                            <i key={slug} style={{ background: traitFor(p.traits, slug).color }} />
                          ))}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ol>
            </nav>
          )}

          <section className="reader" aria-label={view === "page" ? `Page ${page}` : "Text"}>
            {said && <p className="alert" role="status">{said}</p>}
            {/* lanes run along pages or parts; a picture is one of each */}
            {lanes.length > 0 && !p.image && (
              p.pages > 0 ? (
                <PageLanes lanes={lanes} moments={kept} n={p.pages} length={doc?.length ?? 0} here={page - 1} label={(i) => `page ${i + 1}`}
                           onPick={(i) => { const m = kept.find((x) => x.page === i + 1); if (m) pickMoment(m); else stripTo(i + 1); }} />
              ) : (
                /* a text with no pages: its lanes run along parts of it, each a place to go */
                <PageLanes lanes={lanes} moments={kept} n={textParts(doc)} length={doc?.length ?? 0}
                           here={doc && sel ? partOf(sel.start, doc.length, textParts(doc)) : -1}
                           label={(i) => (doc ? partCite(doc, i, textParts(doc)) : "")} onPick={toPart} />
              )
            )}
            {view === "page" ? (
              <>
                <div className="page-bar">
                  {!p.image && <>
                  <button type="button" className="btn-small" disabled={page <= 1} onClick={() => goPage(page - 1)}>Previous page</button>
                  <label className="page-go">
                    Page <input type="number" min={1} max={p.pages} value={page} aria-label="Page"
                                onChange={(e) => e.target.value && goPage(Number(e.target.value))} /> of {p.pages}
                  </label>
                  <button type="button" className="btn-small" disabled={page >= p.pages} onClick={() => goPage(page + 1)}>Next page</button>
                  </>}
                  <span className="spacer" />
                  {doc?.ocr_pages.includes(page) && <span className="note">Read from the picture: the text may have errors</span>}
                  {state === "loading" && p.hasText && <span className="note">Reading the text…</span>}
                  <div className="seg" role="group" aria-label="Fit">
                    <button type="button" aria-pressed={fit === "page"} onClick={() => setFit("page")}>Fit page</button>
                    <button type="button" aria-pressed={fit === "width"} onClick={() => setFit("width")}>Fit width</button>
                  </div>
                </div>
                <div className="reader-pane">
                  <figure className={`doc-page fit-${fit}`}
                          style={{ aspectRatio: ratio(p.sizes[page - 1]), "--ar": aspect(p.sizes[page - 1]),
                                   /* the lanes above take their height from the page's */
                                   "--lanes": `${lanes.length ? lanes.length * 17 + 26 : 0}px` } as React.CSSProperties}>
                    <img src={`/api/page/${encodeURIComponent(p.externalId)}/${page}`} alt={`Page ${page}`} />
                    {/* the passages over the picture, for the pointer; the text view is the same choice for the keyboard */}
                    <div className="boxes" aria-hidden="true">
                      {doc && onPage(doc, page).flatMap((ps) => ps.boxes.map((b, i) => (
                        <span key={`${ps.id}-${i}`} data-passage={ps.id}
                              className={`pbox${sel?.id === ps.id ? " on" : ""}${hover === ps.id ? " hover" : ""}${colourOf(ps.start) ? " carries" : ""}`}
                              style={{ left: pct(b[0]), top: pct(b[1]), width: pct(b[2] - b[0]), height: pct(b[3] - b[1]),
                                       ...(colourOf(ps.start) ? { "--trait": colourOf(ps.start), "--trait-wash": tint(colourOf(ps.start)!, 0.22) } : {}) } as React.CSSProperties}
                              onMouseEnter={() => setHover(ps.id)} onMouseLeave={() => setHover(null)} onClick={() => pick(ps)} />
                      )))}
                    </div>
                  </figure>
                  {sel && sel.page === page && (
                    <div className="picked">
                      {(onPassage.get(sel.start) ?? []).map((m) => <MomentLine key={m.key} m={m} traits={p.traits} image={p.image} />)}
                      <p>{sel.text}</p>
                      <div className="picked-actions">
                        <BookmarkButton bkey={passageMark(sel).key} make={() => passageMark(sel)} what={passageWhat(sel)}
                                        className="line-add" />
                        {p.hasText && <button type="button" className="btn-text" onClick={() => show("text")}>Read on in the text</button>}
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="reader-pane">
                <TextView doc={doc} state={state} sel={sel} reveal={reveal} page={page} mark={pageMark} image={p.image}
                          canSee={p.pages > 0} onPick={pick} onSee={(ps) => { pick(ps); setView("page"); }}
                          colourOf={colourOf} found={onPassage} traits={p.traits} hits={hitsOn}
                          mark2={(ps) => <BookmarkButton bkey={passageMark(ps).key} make={() => passageMark(ps)}
                                                         what={passageWhat(ps)} className="line-add" />} />
              </div>
            )}
          </section>

          {(p.traits.length > 0 || p.unread) && (
            <Findings status={p.answer?.status ?? null} total={all.length} visible={shown} traits={lanes} declared
                      trait={trait} selRef={selRef} hiddenCount={all.length - kept.length} copied={copied}
                      bookmarkOf={findingMark} placeOf={placeOf} atOf={placeOf} signals={false}
                      processHref={`/media/${encodeURIComponent(p.externalId)}`} unread={p.unread ?? (doc && !doc.passages.length ? `There is no text in this ${p.image ? "picture" : "document"} to look for findings in.` : null)} className="doc-moments"
                      onTrait={setTrait} onPick={pickMoment} onCopy={copyLink}
                      onHide={(m) => { hide(m.key); if (m.key === picked) setPicked(null); }} onUnhide={unhide} />
          )}
        </div>
      )}
    </main>
    </SliceScope.Provider>
  );
}

/* one row per trait, one cell per page (or per part of a text file), as hot as the
   hottest moment there: where in the document each trait is */
/* `n` cells: the pages, or for a text with no pages its parts; `here` is the one read now */
function PageLanes({ lanes, moments, n, length, here, label, onPick }: {
  lanes: Trait[]; moments: Moment[]; n: number; length: number; here: number; label: (i: number) => string; onPick: (i: number) => void;
}) {
  const cells = laneCells(moments, lanes.map((t) => t.slug), n, length);
  return (
    <div className="doc-lanes" role="group" aria-label="Findings along the document">
      {lanes.map((t) => (
        <div key={t.slug} className="doc-lane">
          <span className="doc-lane-name" style={{ color: t.color }}>{t.short}</span>
          <span className="doc-lane-cells" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
            {cells[t.slug].map((heat, i) => (
              <button key={i} type="button" className={`doc-cell${i === here ? " here" : ""}`}
                      aria-label={[t.name, label(i), heat ? `heat ${heat}` : ""].filter(Boolean).join(", ")}
                      style={heat ? { background: tint(t.color, 0.25 + heat * 0.15) } : undefined}
                      onClick={() => onPick(i)} />
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

function MomentLine({ m, traits, image }: { m: Moment; traits: Trait[]; image?: boolean }) {
  const t = traitFor(traits, m.trait);
  const where = image ? "" : m.cite || cite(m.page ?? null);
  return (
    <span className="doc-moment-line">
      <span className="doc-chip" style={{ background: tint(t.color, 0.22), color: t.color }}>{t.short}</span>
      <span className="mono">heat {m.heat}</span>
      {where && <span className="mono">{where}</span>}
      <span className="doc-why">{m.why}</span>
    </span>
  );
}

function TextView({ doc, state, sel, reveal, page, mark, canSee, onPick, onSee, colourOf, found, traits, hits, mark2, image }: {
  doc: DocText | null; state: TextState; sel: Passage | null; reveal: { n: number; to: "passage" | "page" }; page: number;
  mark: (n: number | null) => string; canSee: boolean; onPick: (p: Passage) => void; onSee: (p: Passage) => void;
  colourOf: (start: number) => string | null; found: Map<number, Moment[]>; traits: Trait[];
  hits: Map<number, (Hit & { now: boolean })[]>; mark2: (p: Passage) => React.ReactNode; image?: boolean;
}) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const root = box.current;
    if (!root || !doc) return;
    const target = reveal.to === "passage" && sel
      ? root.querySelector<HTMLElement>(`[data-start="${sel.start}"]`)
      : document.getElementById(mark(page));
    target?.scrollIntoView({ block: reveal.to === "passage" ? "center" : "start" });
  }, [reveal.n, doc]);

  if (state === "loading") return <p className="note">Reading the text…</p>;
  if (state === "failed" || !doc) return <p className="empty">The text could not be read. Reload the page to try again.</p>;
  if (!doc.passages.length) return <p className="empty">{image ? "No text was found in this picture." : "This document has no text that could be read."}</p>;
  /* a text file has no pages: its passages are numbered, which is how its findings cite them */
  const numbered = !doc.passages.some((ps) => ps.page);
  return (
    <article className="doc-text" ref={box}>
      {byPage(doc).map((g, i) => (
        <section key={`${g.page ?? "all"}-${i}`} aria-label={g.page ? `Page ${g.page}` : undefined}>
          {g.page && !image && <h2 className="page-mark" id={mark(g.page)}>{cite(g.page)}</h2>}
          {g.passages.map((ps) => (
            <div key={ps.id} className={`dpass${sel?.id === ps.id ? " on" : ""}${ps.page ? "" : " plain"}${colourOf(ps.start) ? " carries" : ""}`}
                 data-start={ps.start} style={colourOf(ps.start) ? { "--trait": colourOf(ps.start) } as React.CSSProperties : undefined}>
              {numbered && <span className="pass-no mono" aria-hidden="true">{`\u00b6 ${doc.passages.indexOf(ps) + 1}`}</span>}
              <p tabIndex={0} onClick={() => onPick(ps)} onKeyDown={(e) => { if (e.key === "Enter") onPick(ps); }}>
                {quoteParts<Moment | (Hit & { now: boolean })>(ps, marksIn(hits.get(ps.start) ?? [], found.get(ps.start) ?? [])).map(([text, m], i) => !m
                  ? <span key={i}>{text}</span>
                  : "trait" in m
                    ? <mark key={i} style={{ background: tint(traitFor(traits, m.trait).color, 0.3) }}>{text}</mark>
                    : <mark key={i} className={`hit${m.now ? " now" : ""}`}>{text}</mark>)}
              </p>
              {sel?.id === ps.id && (
                <div className="picked-actions">
                  {mark2(ps)}
                  {canSee && ps.page && <button type="button" className="btn-text" onClick={() => onSee(ps)}>{image ? "See it on the picture" : `See it on ${cite(ps.page)}`}</button>}
                </div>
              )}
            </div>
          ))}
        </section>
      ))}
    </article>
  );
}

/* the words being found, and the quotes that do not cross them: a word a reader
   asked for is never hidden under a quote */
const marksIn = <H extends { start: number; end: number }, M extends { start: number; end: number }>(hs: H[], fs: M[]) =>
  [...hs, ...fs.filter((f) => !hs.some((h) => h.start < f.end && f.start < h.end))];

const pct = (v: number) => `${(v * 100).toFixed(3)}%`;
const sized = (size: [number, number] | undefined) => (size && size[0] > 0 && size[1] > 0 ? size : LETTER);
const ratio = (size: [number, number] | undefined) => `${sized(size)[0]} / ${sized(size)[1]}`;
const aspect = (size: [number, number] | undefined) => sized(size)[0] / sized(size)[1];
