"use client";

import { useCallback, useRef, useState } from "react";
import { docketsOf, newKey, saved, type Bookmark } from "@/lib/bookmarks";
import { DocketPicker, placeBy, type Place } from "./DocketPicker";
import { act, useSaved } from "./stores";

/* One click files it: the + bookmarks and opens the picker of dockets at
   once; a click anywhere else leaves it a plain bookmark. The ✓ opens the same
   picker again, with Remove at the bottom. */
export function BookmarkButton({ bkey, make, what, className }: {
  bkey: string; make: () => Bookmark; what: string; className: string;
}) {
  const state = useSaved();
  const [place, setPlace] = useState<Place | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setPlace(null), []);
  if (!state) return <button type="button" className={className} disabled aria-label={`Bookmark: ${what}`}><span aria-hidden="true">+</span></button>;
  const kept = saved(state, bkey);
  const holding = docketsOf(state, bkey).map((d) => ({ key: d.key, title: d.title }));
  const names = holding.map((d) => d.title || "an untitled docket");
  const tip = !kept ? "Bookmark this, and pick a docket if you like"
    : holding.length ? `Bookmarked, in ${names.join(", ")}. Click to change` : "Bookmarked. Click to put it in a docket, or remove it";

  function click() {
    if (place) return close();
    if (!kept) act({ op: "save", bookmark: make() });
    setPlace(placeBy(button.current));
  }

  return (
    <>
      <button ref={button} type="button" className={className} data-on={kept} data-tip={tip}
              aria-haspopup="dialog" aria-expanded={!!place}
              aria-label={kept ? `Bookmarked: ${what}. Open its dockets` : `Bookmark: ${what}`}
              onClick={click}>
        <span aria-hidden="true">{kept ? "✓" : "+"}</span>
      </button>
      {place && kept && (
        <DocketPicker label={`Dockets for ${what}`} place={place} anchor={button} onClose={close} holding={holding}
                      head={<><span className="bm-ok" aria-hidden="true">✓</span> Bookmarked. Add it to a docket?</>}
                      onToggle={(d, on) => act(on ? { op: "docket.add", docket: d.key, title: d.title, bookmark: make() }
                                                   : { op: "docket.remove", docket: d.key, key: bkey })}
                      onCreate={(title) => {
                        const key = newKey("docket");
                        act([{ op: "docket.create", key, title }, { op: "docket.add", docket: key, title, bookmark: make() }]);
                      }}>
          <div className="menu-sep" />
          <button type="button" className="bm-item danger" onClick={() => { act({ op: "unsave", key: bkey }); close(); }}>
            Remove bookmark{names.length === 1 ? ` (and from ${names[0]})` : names.length > 1 ? ` (and from ${names.length} dockets)` : ""}
          </button>
        </DocketPicker>
      )}
    </>
  );
}
