"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { laneOrder, traitFor, tint, type Trait } from "@/lib/traits";
import { analysedTraits, follow, momentAt, neighbour, sortMoments, visibleMoments,
         type Moment, type MomentTraits } from "@/lib/moments";
import { BUFFERING, ENDED, JUMP, PAUSED, PLAYING, publish, rateLabel, SKIM_DEFAULT, SKIM_RATES, skimMode, skimPlayback, type Report } from "@/lib/player";
import { skimAt, SKIM_RATES_OWN, storedFrom, typing } from "@/lib/playback";
import { browserStorage, parseJson, readRaw, writeRaw } from "@/lib/store";
import { strip, voices as topVoices, type Heard } from "@/lib/presence";
import { bookmarkUrl, linkAt, saved, type Bookmark } from "@/lib/bookmarks";
import { clock, parseClock, span } from "@/lib/time";
import { act, SliceScope, useSaveError, useSetAside, useSlice } from "../stores";
import { MomentsIcon, Play, Scissors, TimelineIcon, TranscriptIcon } from "../Icons";
import { Screen, type RateCmd, type Seek } from "./Screen";
import { Player } from "./Player";
import { useFollow } from "./Follow";
import { SideDivider, TimelineHandle, TxDivider, useArrangement, usePanels, useSizes, VideoHandle } from "./Sizers";
import { LayoutMenu } from "./LayoutMenu";
import { beside, COLUMN_GAP, fitVideo, TL, VIDEO_FLOOR } from "@/lib/layout";
import { Timeline } from "./Timeline";
import { Transcript, type Pick, type Win } from "./Transcript";
import { Findings } from "../Findings";

export type ReviewProps = {
  externalId: string;
  title: string;
  meta: string[];
  runtime: string;
  total: number;
  href: string;
  provider: string | null;
  youtube: string | null;
  /* the picture the source gave it, and how far apart its keyframes are */
  cover: string | null;
  frameStep: number;
  linkAt: string | null;
  /* sound alone: its waveform across the top, the transcript as the main thing to read */
  sound: { perS: number } | null;
  answer: MomentTraits | null;
  traits: Trait[];
  /* what could not be loaded for the findings, as a person reads it */
  unread?: string | null;
  heard: Heard[];
  start: { t: number; ref: string | null };
  first: Win | null;
  /* a signed link to the workspace's own recording; null plays the YouTube embed */
  recording: string | null;
};

const SKIM_RATE_KEY = "skimrate.v1";
const LANES_KEY = "lanes.order.v1";
const HIDDEN_LANES_KEY = "lanes.hidden.v1";

export function Review(p: ReviewProps) {
  /* a workspace that declares no traits proposes nothing, whatever the answer carries */
  const all = useMemo(() => (p.traits.length ? p.answer?.moments ?? [] : []), [p.answer, p.traits]);
  const [trait, setTrait] = useState("all");
  /* the lanes in this browser's order: by name until dragged, never written back */
  const [dragged, setDragged] = useState<string[] | null>(null);
  useEffect(() => {
    const raw = parseJson(readRaw(browserStorage(), LANES_KEY));
    if (Array.isArray(raw)) setDragged(raw.filter((s): s is string => typeof s === "string"));
  }, []);
  /* only the traits this media was analysed for: one added since was never asked of it */
  const lanes = useMemo(() => {
    const asked = analysedTraits(p.answer);
    return laneOrder(p.traits.filter((t) => asked.has(t.slug)), dragged);
  }, [p.traits, p.answer, dragged]);
  const reorder = useCallback((slugs: string[]) => { setDragged(slugs); writeRaw(browserStorage(), LANES_KEY, JSON.stringify(slugs)); }, []);
  /* lanes this browser hides; the trait stays, and its moments stay in the list */
  const [hiddenLanes, setHiddenLanes] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const raw = parseJson(readRaw(browserStorage(), HIDDEN_LANES_KEY));
    if (Array.isArray(raw)) setHiddenLanes(new Set(raw.filter((s): s is string => typeof s === "string")));
  }, []);
  const keepHidden = useCallback((next: ReadonlySet<string>) => {
    setHiddenLanes(next);
    writeRaw(browserStorage(), HIDDEN_LANES_KEY, JSON.stringify([...next]));
  }, []);
  const { hidden, hide, unhide } = useSetAside(p.externalId);
  const shown = useMemo(() => visibleMoments(all, "all", hidden), [all, hidden]);
  const visible = useMemo(() => sortMoments(visibleMoments(all, trait, hidden), "time"), [all, trait, hidden]);

  /* a moment's key names a place AND a trait (lib/moments) */
  const [selRef, setSelRef] = useState<string | null>(p.start.ref);
  const [time, setTime] = useState(p.start.t);
  const sel = all.find((m) => m.key === selRef) ?? null;
  const selTrait = sel ? traitFor(p.traits, sel.trait) : null;

  const [started, setStarted] = useState(false);
  const [seek, setSeek] = useState<Seek | null>(null);
  const [state, setState] = useState<number | null>(null);
  const playing = state === PLAYING || state === BUFFERING;
  const [skimRate, setSkimRate] = useState(1.5);
  const reported = useRef<number | null>(null);
  const [skimming, setSkimming] = useState(false);
  const [rateCmd, setRateCmd] = useState<RateCmd | null>(null);
  const restore = useRef<number | null>(null);
  const rates = useRef(0);
  const setPlayerRate = (rate: number) => { rates.current += 1; setRateCmd({ rate, n: rates.current }); };
  /* per moment key: the In and Out the researcher adjusted */
  const [bounds, setBoundsFor] = useState<Record<string, { start: number; end: number }>>({});
  const [adjusting, setAdjusting] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const seeks = useRef(0);

  /* bumping `jump` brings both panels back to the time */
  const tx = useFollow(), mo = useFollow();
  const [jump, setJump] = useState(0);
  const relockAll = () => { tx.lock(); mo.lock(); setJump((n) => n + 1); };

  const { sizes, set: setSize } = useSizes();
  const { arrangement, choose: arrange } = useArrangement();
  const { panels, toggle: togglePanel } = usePanels();
  const body = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);

  const scope = useMemo(() => ({ recording: p.externalId }), [p.externalId]);
  const saves = useSlice(scope);
  const saveError = useSaveError();
  const isSaved = useCallback((key: string) => !!saves && saved(saves, key), [saves]);

  /* the embed stops at 2x, our own player at 4x */
  const skimRates = p.recording ? SKIM_RATES_OWN : SKIM_RATES;
  useEffect(() => { setSkimRate(storedFrom(readRaw(browserStorage(), SKIM_RATE_KEY), skimRates, SKIM_DEFAULT)); }, [skimRates]);

  const clipOf = (m: Moment) => bounds[m.key] ?? { start: m.start, end: m.end };
  const remember = (t: number) => {
    try { window.history.replaceState(null, "", `?t=${Math.floor(t)}`); } catch { /* the address is a convenience */ }
  };
  /* While a move is on its way, the player still reports the old place for a
     moment; those reports are not where the video is going. */
  const heading = useRef<{ t: number; until: number } | null>(null);
  /* `play` false moves to the time and shows it without starting */
  const goTo = (t: number, play = true) => {
    seeks.current += 1;
    setSeek({ t, n: seeks.current, play });
    heading.current = { t, until: Date.now() + 3000 };
    if (play && !started) setStarted(true);
  };
  /* A jump keeps the video playing or paused as it was; only a skim starts it.
     The embed, not yet started, keeps its poster and only learns the time. */
  const moveTo = (t: number, play: boolean) => {
    if (p.recording || started || play) goTo(t, play);
  };

  function choose(m: Moment, skim = skimming) {
    const c = clipOf(m);
    relockAll();
    setSelRef(m.key);
    setTime(c.start);
    remember(c.start);
    moveTo(c.start, skim || playing);
  }

  function seekTo(t: number) {
    relockAll();
    setSelRef(momentAt(visible, t)?.key ?? selRef);
    setTime(t);
    remember(t);
    moveTo(t, playing);
  }
  const [peek, setPeek] = useState<number | null>(null);

  function pickTime(t: number) {
    relockAll();
    stopSkim();
    setSelRef(momentAt(visible, t)?.key ?? null);
    setTime(t);
    remember(t);
    moveTo(t, playing);
  }

  /* A skim never jumps: gaps between the shown moments run at the skim speed,
     the moments at the playing speed. Our own player paces itself per frame;
     the embed is paced here, on each report, through speed requests. */
  const spans = visible.map(clipOf);
  const embedPrev = useRef<number | null>(null);
  const embedSent = useRef<number | null>(null);
  const embedRate = (rate: number) => {
    if (embedSent.current === rate) return;
    embedSent.current = rate;
    setPlayerRate(rate);
  };
  function skim() {
    if (skimming) { stopSkim(); return; }
    setSaid("");
    setSkimming(true);
    relockAll();
    if (!p.recording) {
      const plan = skimPlayback(skimMode(skimRate), reported.current);
      restore.current = plan.restore;
      embedPrev.current = null;
      embedSent.current = null;
      embedRate(skimAt(spans, null, time).inside ? plan.restore : plan.set);
    }
    if (!playing) goTo(time);
  }

  /* Read through a ref, so the listener the player holds always sees this
     render's selection and lists. */
  const last = useRef<{ t: number; at: number } | null>(null);
  const onReport = useRef<(r: Report) => void>(() => {});
  onReport.current = (r: Report) => {
    if (r.state !== undefined) setState(r.state);
    /* our own player can be started from its own button */
    if (r.state === PLAYING && !started) setStarted(true);
    if (r.rate !== undefined && !skimming) reported.current = r.rate;
    if (r.state === ENDED && skimming) stopSkim();
    if (r.time === undefined) return;
    const t = r.time, now = Date.now();
    const h = heading.current;
    if (h) {
      if (now < h.until && Math.abs(t - h.t) > JUMP) return;
      heading.current = null;
    }
    if (skimming && !p.recording) {
      const d = skimAt(spans, embedPrev.current, t);
      embedPrev.current = d.back ?? t;
      if (d.back !== null && t - d.back > 0.5) goTo(d.back);
      embedRate(d.inside ? restore.current ?? 1 : skimRate);
    }
    if (!publish(last.current, t, now)) return;
    last.current = { t, at: now };
    setTime(t);
    /* not while the reader has the moments panel: they may be reading a card */
    if (mo.f.locked && (r.state ?? state) !== PAUSED) {
      const k = follow(visible, t, selRef);
      if (k) setSelRef(k);
    }
  };
  const report = useCallback((r: Report) => onReport.current(r), []);

  useEffect(() => {
    if (!mo.f.locked || !playing) return;
    const k = follow(visible, time, selRef);
    if (k) setSelRef(k);
  }, [mo.f.locked]);

  function stopSkim() {
    if (!skimming) return;
    setSkimming(false);
    if (!p.recording && restore.current !== null) setPlayerRate(restore.current);
    restore.current = null;
  }

  function changeSkimRate(v: number) {
    setSkimRate(v);
    writeRaw(browserStorage(), SKIM_RATE_KEY, String(v));
    if (skimming && !p.recording && embedSent.current !== (restore.current ?? 1)) embedRate(v);
  }

  /* the media's own address at that second, as the service patterns it */
  const linkFor = (t: number, own?: string): string | null =>
    own ?? (p.linkAt ? linkAt(p.linkAt, t) : p.href || null);
  const toClip = (m: Moment): Bookmark => {
    const L = traitFor(p.traits, m.trait), c = clipOf(m);
    return {
      key: m.key, external_id: p.externalId, title: p.title, start: c.start, end: c.end, kind: "moment",
      quote: m.quote, who: m.who, note: "", trait: { short: L.short, color: L.color }, href: linkFor(c.start),
    };
  };
  const lineClip = (l: Pick): Bookmark => ({
    key: l.id, external_id: p.externalId, title: p.title, start: l.t, end: l.end, kind: "line", quote: l.text,
    who: l.who, note: "", trait: null, href: linkFor(l.t, l.href),
  });




  async function copyLink(m: Moment) {
    try {
      await navigator.clipboard.writeText(bookmarkUrl(toClip(m)));
      setCopied(m.key);
      setTimeout(() => setCopied((c) => (c === m.key ? null : c)), 2000);
    } catch {
      setSaid(`This browser would not copy. The link is ${bookmarkUrl(toClip(m))}`);
    }
  }

  const voices = useMemo(() => topVoices(p.heard), [p.heard]);
  const talk = useMemo(() => strip(p.heard, p.total), [p.heard, p.total]);
  const others = p.heard.length > voices.length;
  const prev = neighbour(visible, selRef, -1);
  const next = neighbour(visible, selRef, 1);

  const screenKeys = useRef<(e: KeyboardEvent) => void>(() => {});
  screenKeys.current = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const el = e.target as HTMLElement | null;
    if (typing({ tag: el?.tagName ?? "body", type: (el as HTMLInputElement | null)?.type, editable: !!el?.isContentEditable })) return;
    if (e.key === "/") {
      e.preventDefault();
      if (!panels.transcript) togglePanel("transcript", true);
      window.setTimeout(() => document.getElementById("find-q")?.focus(), 0);
    } else if (e.key === "[" && prev) { e.preventDefault(); choose(prev); }
    else if (e.key === "]" && next) { e.preventDefault(); choose(next); }
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => screenKeys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
  const room = () => (body.current ? body.current.clientWidth - 48 - 16 : 0);
  const columnWidth = () => column.current?.clientWidth ?? 0;
  /* The video gets only the height left once the controls, the handle and the
     WHOLE timeline have theirs, so none is pushed out of view. Wide screens
     only: there the column has a height of its own. */
  const [colW, setColW] = useState(0);
  const [videoPx, setVideoPx] = useState<number | null>(null);
  const [tlCap, setTlCap] = useState(Number.POSITIVE_INFINITY);
  /* with the transcript under the video, the most the timeline may take before it scrolls inside itself */
  const [tlMax, setTlMax] = useState<number | null>(null);
  const side = !p.sound && panels.transcript && colW > 0 && beside(colW, sizes.tx);
  const fill = side || !panels.transcript;
  const block = fill && panels.timeline;
  const now = useRef({ pct: sizes.video, tx: sizes.tx, side, fill, block, tl: sizes.tl });
  now.current = { pct: sizes.video, tx: sizes.tx, side, fill, block, tl: sizes.tl };
  const measure = useRef(() => {});
  measure.current = () => {
    const el = column.current;
    if (!el) return;
    setColW(el.clientWidth);
    if (!window.matchMedia("(min-width: 900px)").matches) { setVideoPx(null); return; }
    const n = now.current;
    const controls = [".controls", ".pbar", ".adjust", ".vhandle"].reduce((h, q) => h + (el.querySelector<HTMLElement>(q)?.offsetHeight ?? 0), 0);
    /* the player's own frame: two pixels the video never had, which overflowed the column by two */
    const frame = el.querySelector<HTMLElement>(":scope > .player");
    const framed = frame ? (frame.offsetHeight - frame.clientHeight) : 0;
    const lanes = el.querySelector<HTMLElement>("section[aria-labelledby=heat-h]");
    /* never so tall that the smallest video (VIDEO_FLOOR wide) and its bar no longer fit */
    const cap = Math.max(TL.min, Math.floor(el.clientHeight - controls - (VIDEO_FLOOR * 9) / 16 - 4));
    setTlCap(cap);
    const gap = parseFloat(getComputedStyle(lanes ?? el).marginTop) || 0;
    /* a transcript under the video keeps its least height: the video had all of it, and the column overflowed */
    const tx = n.fill ? null : el.querySelector<HTMLElement>(":scope > .transcript");
    const under = tx ? (parseFloat(getComputedStyle(tx).minHeight) || 0) + (parseFloat(getComputedStyle(tx).marginTop) || 0) : 0;
    /* there, the timeline gives way before the column would overflow, down to its least height */
    const most = n.block ? null : Math.max(TL.min, Math.floor(el.clientHeight - controls - framed - (VIDEO_FLOOR * 9) / 16 - under - gap - 4));
    setTlMax(most);
    const lanesH = n.block ? Math.min(n.tl, cap) : lanes ? Math.min(lanes.scrollHeight, most ?? Infinity) : 0;
    const room = el.clientHeight - controls - framed - lanesH - gap - under - 2;
    const width = n.side ? el.clientWidth - n.tx - COLUMN_GAP : el.clientWidth;
    setVideoPx(fitVideo(n.fill ? 100 : n.pct, width, room));
  };
  useEffect(() => {
    const el = column.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure.current());
    ro.observe(el);
    for (const part of el.querySelectorAll(".controls, .pbar, .adjust, section[aria-labelledby=heat-h]")) ro.observe(part);
    return () => ro.disconnect();
  }, [started, adjusting]);
  useEffect(() => { measure.current(); }, [sizes.video, sizes.tx, sizes.tl, colW, side, fill, block]);

  return (
    <SliceScope.Provider value={scope}>
    <main>
      <div className="head slim">
        <div className="head-text">
          <nav aria-label="Breadcrumb" className="crumbs">
            <Link href="/">Library</Link>
          </nav>
          <h1 className="title" data-tip={p.title}>{p.title}</h1>
          <div className="meta">
            {p.meta.map((m, i) => <span key={i}>{m}</span>)}
            <span className="mono">{p.runtime}</span>
          </div>
        </div>
        <div className="actions">
          <button type="button" className={`btn-primary skim${skimming ? " on" : ""}`} onClick={skim}
                  disabled={!visible.length || !(p.youtube || p.recording)} aria-pressed={skimming}>
            {skimming ? <span className="live" aria-hidden="true" /> : <Play fill="#111214" />}
            {skimming ? "Skimming · Stop"
              : visible.length ? `Skim ${visible.length} ${visible.length === 1 ? "moment" : "moments"}`
              : "No moments to skim yet"}
          </button>
          {(p.recording || p.youtube) && visible.length > 0 && (
            <label className="speed">
              Skim speed
              <select value={String(skimRate)} onChange={(e) => changeSkimRate(Number(e.target.value))}
>
                {skimRates.map((r) => <option key={r} value={String(r)}>{rateLabel(r)}</option>)}
              </select>
            </label>
          )}
          <div className="toggles" role="group" aria-label="Panels">
            <button type="button" className="icon-toggle" aria-pressed={panels.transcript} aria-label="Transcript"
                    data-tip={panels.transcript ? "Hide the transcript" : "Show the transcript"} onClick={() => togglePanel("transcript")}>
              <TranscriptIcon />
            </button>
            <button type="button" className="icon-toggle" aria-pressed={panels.moments} aria-label="Findings"
                    data-tip={panels.moments ? "Hide the findings" : "Show the findings"} onClick={() => togglePanel("moments")}>
              <MomentsIcon />
            </button>
            <button type="button" className="icon-toggle" aria-pressed={panels.timeline} aria-label="Timeline"
                    data-tip={panels.timeline ? "Hide the timeline" : "Show the timeline"} onClick={() => togglePanel("timeline")}>
              <TimelineIcon />
            </button>
            <LayoutMenu arrangement={arrangement} onChoose={arrange} />
          </div>
        </div>
      </div>

      <div className={`body split${arrangement.momentsFirst ? " moments-first" : ""}${panels.moments ? "" : " no-moments"}`} ref={body}
           style={{ "--side": `${sizes.side}px`, "--tx": `${sizes.tx}px`,
                    "--video": p.sound ? "100%" : videoPx === null ? `${sizes.video}%` : `${videoPx}px` } as React.CSSProperties}>
        <div className={`review-main${side ? " beside" : ""}${side && arrangement.txFirst ? " tx-first" : ""}${fill ? " fill" : ""}${block ? " block" : ""}`}
             ref={column} style={{ "--tl": `${Math.min(sizes.tl, tlCap)}px`, "--tl-max": tlMax === null ? "none" : `${tlMax}px` } as React.CSSProperties}>
          <section aria-label="Player" className="player">
            {p.recording ? (
              <Player externalId={p.externalId} src={p.recording} start={p.start.t} total={p.total} cover={p.cover} frameStep={p.frameStep}
                      sound={p.sound} talk={talk}
                      markers={visible.map((m) => {
                        const L = traitFor(p.traits, m.trait), c = clipOf(m);
                        return { key: m.key, t: c.start, end: c.end, color: L.color, label: L.name, why: m.why };
                      })} spans={spans}
                      seek={seek} skimming={skimming} skimRate={skimRate} onReport={report} peek={peek}
                      onPrev={prev ? () => choose(prev) : null} onNext={next ? () => choose(next) : null}
                      tools={<>
                        {p.linkAt && (
                          <a className="ylink" href={linkAt(p.linkAt, time)} target="_blank" rel="noopener">
                            Open on {p.provider ?? "its own site"} at {clock(time)}
                          </a>
                        )}
                        <button type="button" className="pbtn labelled" disabled={!sel} aria-expanded={adjusting}
                                aria-label="Adjust the clip" data-tip="Adjust the clip's In and Out" onClick={() => setAdjusting(!adjusting)}>
                          <Scissors /><span className="pbtn-word">Clip</span>
                        </button>
                      </>} />
            ) : <Screen youtube={p.youtube} cover={p.cover} href={p.href} provider={p.provider} started={started} seek={seek} rateCmd={rateCmd}
                    onStart={() => { relockAll(); goTo(sel ? clipOf(sel).start : time); }} onReport={report}
                    poster={{
                      color: selTrait?.color ?? null, traitName: selTrait?.name ?? null,
                      timeLabel: sel ? span(clipOf(sel).start, clipOf(sel).end) : clock(time),
                      who: sel?.who ?? null, quote: sel?.quote || null,
                      playLabel: sel ? "Play this moment" : `Play from ${clock(time)}`,
                    }} />}
            {/* the embed has its own bar: the app's controls go in a row under it */}
            {!p.recording && (
              <div className="controls">
                <button type="button" className="btn-small" disabled={!prev} onClick={() => prev && choose(prev)}>Previous moment</button>
                <button type="button" className="btn-small" disabled={!next} onClick={() => next && choose(next)}>Next moment</button>
                <span className="time">{clock(time)} / {p.runtime}</span>
                <div className="spacer" />
                <button type="button" className="btn-small" disabled={!sel} aria-expanded={adjusting}
                        onClick={() => setAdjusting(!adjusting)}>
                  <Scissors />
                  Adjust the clip
                </button>
              </div>
            )}
            {adjusting && sel && (
              <Adjust key={`${sel.key}:${clipOf(sel).start}:${clipOf(sel).end}`} start={clipOf(sel).start} end={clipOf(sel).end}
                      onApply={(s, e) => {
                        setBoundsFor((b) => ({ ...b, [sel.key]: { start: s, end: e } }));
                        setTime(s);
                        if (isSaved(sel.key)) act({ op: "span", key: sel.key, start: s, end: e });
                      }}
                      onReset={() => {
                        setBoundsFor(({ [sel.key]: _gone, ...rest }) => rest);
                        setTime(sel.start);
                        if (isSaved(sel.key)) act({ op: "span", key: sel.key, start: sel.start, end: sel.end });
                      }} />
            )}
          </section>
          {!fill && !p.sound && <VideoHandle video={sizes.video} column={columnWidth} onChange={(v) => setSize({ video: v })} />}

          {block && <TimelineHandle tl={Math.min(sizes.tl, tlCap)} onChange={(v) => setSize({ tl: Math.min(v, tlCap) })} />}
          {panels.timeline && (
            <Timeline traits={lanes} onReorder={reorder} hidden={hiddenLanes}
                      onHide={(slug) => keepHidden(new Set([...hiddenLanes, slug]))} onShowAll={() => keepHidden(new Set())} moments={shown} trait={trait} selRef={selRef} total={p.total} time={time} playing={playing}
                      talk={talk} voices={voices} others={others} hasMoments={all.length > 0} spanOf={clipOf}
                      onPick={(m) => choose(m)} onSeek={seekTo} onHover={setPeek} onClose={() => { setPeek(null); togglePanel("timeline", false); }} />
          )}

          {side && <TxDivider tx={sizes.tx} column={columnWidth} left={arrangement.txFirst} onChange={(v) => setSize({ tx: v })} />}
          {panels.transcript && (
            <Transcript externalId={p.externalId} total={p.total} first={p.first} time={time}
                        follow={tx.f} playing={playing} jump={jump} onTouch={tx.touch}
                        layout={side ? "beside" : "under"}
                        onBack={() => { tx.lock(); setJump((n) => n + 1); }} onClose={() => togglePanel("transcript", false)}
                        wash={selTrait ? tint(selTrait.color) : "rgba(237,238,240,0.06)"} voices={voices}
                        bookmarkOf={lineClip} onPlay={pickTime} />
          )}
          <p className="alert" role="status">{saveError || said}</p>
        </div>

        {panels.moments && <SideDivider side={sizes.side} room={room} left={arrangement.momentsFirst} onChange={(v) => setSize({ side: v })} />}

        {panels.moments && <Findings status={p.answer?.status ?? null} total={all.length} visible={visible} traits={lanes} declared={p.traits.length > 0}
                 trait={trait} selRef={selRef} hiddenCount={all.length - shown.length}
                 copied={copied} bookmarkOf={toClip} placeOf={(m) => span(m.start, m.end)} atOf={(m) => clock(clipOf(m).start)}
                 following={{ follow: mo.f, jump, nowLabel: `Back to ${clock(time)}`, onTouch: mo.touch,
                              onBack: () => { mo.lock(); setJump((n) => n + 1); } }}
                 processHref={`/media/${encodeURIComponent(p.externalId)}`} unread={p.unread}
                 onTrait={setTrait} onPick={(m) => choose(m)}
                 onCopy={copyLink} onHide={(m) => { hide(m.key); if (m.key === selRef) setSelRef(null); }} onUnhide={unhide}
                 onClose={() => togglePanel("moments", false)} />}
      </div>
    </main>
    </SliceScope.Provider>
  );
}

function Adjust({ start, end, onApply, onReset }: {
  start: number; end: number; onApply: (s: number, e: number) => void; onReset: () => void;
}) {
  const [from, setFrom] = useState(clock(start));
  const [to, setTo] = useState(clock(end));
  const [bad, setBad] = useState(false);
  function apply() {
    const s = parseClock(from), e = parseClock(to);
    if (s === null || e === null || e <= s) { setBad(true); return; }
    setBad(false);
    if (s !== Math.floor(start) || e !== Math.floor(end)) onApply(s, e);
  }
  const key = (e: React.KeyboardEvent) => { if (e.key === "Enter") apply(); };
  return (
    <div className="adjust">
      <label>In <input className="tc" value={from} aria-invalid={bad} onChange={(e) => setFrom(e.target.value)} onBlur={apply} onKeyDown={key} /></label>
      <label>Out <input className="tc" value={to} aria-invalid={bad} onChange={(e) => setTo(e.target.value)} onBlur={apply} onKeyDown={key} /></label>
      <button type="button" className="btn-text" onClick={() => { onReset(); setBad(false); }}>Back to the proposed In and Out</button>
      <span role="status">{bad ? "Use m:ss or h:mm:ss, with Out after In." : ""}</span>
    </div>
  );
}
