"use client";

import { useEffect, useRef, useState } from "react";
import { parseReport, type Report } from "@/lib/player";
import { Play } from "../Icons";

const ORIGIN = "https://www.youtube-nocookie.com";

/* `n` makes asking twice for one time two asks */
export type Seek = { t: number; n: number; play?: boolean };
/* sent only for a skim; otherwise YouTube's own menu is the speed */
export type RateCmd = { rate: number; n: number };

export type Poster = {
  color: string | null;
  traitName: string | null;
  timeLabel: string;
  who: string | null;
  quote: string | null;
  playLabel: string;
};

/* YouTube's frame is not loaded until someone plays. Once started there is
   ONE frame for the page, driven through the embed's own message channel
   (`enablejsapi=1`) with no YouTube script loaded. If the player never
   answers the handshake, a move falls back to reloading the frame at the new
   second. */
export function Screen({ youtube, cover, href, provider, started, seek, rateCmd, poster, onStart, onReport }: {
  youtube: string | null;
  cover: string | null;
  href: string;
  provider: string | null;
  started: boolean;
  seek: Seek | null;
  rateCmd: RateCmd | null;
  poster: Poster;
  onStart: () => void;
  onReport: (r: Report) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const alive = useRef(false);
  /* the seek the frame's address already covers, or the last one sent */
  const done = useRef<number>(seek?.n ?? -1);
  const [from, setFrom] = useState<{ t: number; k: number } | null>(null);
  const report = useRef(onReport);
  useEffect(() => { report.current = onReport; });
  const rateSent = useRef(-1);
  const rateWanted = useRef<RateCmd | null>(rateCmd);
  rateWanted.current = rateCmd;
  const sendRate = () => {
    const r = rateWanted.current;
    if (!r || r.n === rateSent.current || !alive.current) return;
    rateSent.current = r.n;
    command("setPlaybackRate", [r.rate]);
  };

  const post = (msg: object) => frame.current?.contentWindow?.postMessage(
    JSON.stringify({ ...msg, id: 1, channel: "widget" }), ORIGIN);
  const command = (func: string, args: unknown[] = []) => post({ event: "command", func, args });

  useEffect(() => {
    if (started && !from) {
      setFrom({ t: seek?.t ?? 0, k: 0 });
      done.current = seek?.n ?? -1;
    }
  }, [started]);

  useEffect(() => {
    if (!started || !seek || seek.n === done.current || !from) return;
    done.current = seek.n;
    if (alive.current) {
      command("seekTo", [seek.t, true]);
      if (seek.play !== false) command("playVideo");
    } else {
      alive.current = false;
      setFrom({ t: seek.t, k: from.k + 1 });
      /* a new frame plays at normal speed: a skim's speed must be sent again */
      rateSent.current = -1;
    }
  }, [seek, started, from]);

  useEffect(() => { sendRate(); }, [rateCmd]);

  useEffect(() => {
    if (!from) return;
    function onMessage(e: MessageEvent) {
      if (e.origin !== ORIGIN || e.source !== frame.current?.contentWindow) return;
      const r = parseReport(e.data);
      if (!r) return;
      if (!alive.current || r.ready) {
        alive.current = true;
        command("addEventListener", ["onStateChange"]);
        command("addEventListener", ["onPlaybackRateChange"]);
        sendRate();
      }
      report.current(r);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [from]);

  /* repeated: the player may not be ready when the frame loads */
  function opened() {
    let tries = 0;
    const hello = () => {
      if (alive.current || tries >= 10) return;
      tries += 1;
      post({ event: "listening" });
      window.setTimeout(hello, 1000);
    };
    hello();
  }

  if (!youtube) {
    return (
      <div className="screen">
        <div className="elsewhere">
          <span>This plays on {provider ?? "its own site"}, not here.</span>
          <a className="btn-big" href={href} target="_blank" rel="noopener">
            Watch on {provider ?? "the source"} <span aria-hidden="true">↗</span>
          </a>
        </div>
      </div>
    );
  }

  if (started && from) {
    const src = `${ORIGIN}/embed/${youtube}?start=${Math.floor(from.t)}`
      + `&autoplay=1&rel=0&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`;
    return (
      <div className="screen">
        <iframe key={from.k} ref={frame} src={src} title="Video player"
                allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen onLoad={opened} />
      </div>
    );
  }

  return (
    <div className="stage">
      <div className="screen">
        {cover && <img className="poster" src={cover} alt="" />}
        <div className="tag">
          {poster.color && <span className="dot" style={{ background: poster.color }} />}
          {poster.traitName && <span style={{ fontWeight: 700 }}>{poster.traitName}</span>}
          <span className="mono">{poster.timeLabel}</span>
        </div>
        <button type="button" className="play-big" aria-label={poster.playLabel} onClick={onStart}>
          <Play size={28} fill="#EDEEF0" />
        </button>
      </div>
      {poster.quote && (
        <div className="caption">
          {poster.who && <span className="caption-who">{poster.who}</span>}
          <span className="caption-quote">“{poster.quote}”</span>
        </div>
      )}
    </div>
  );
}
