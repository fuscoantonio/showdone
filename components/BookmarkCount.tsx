"use client";

import { useBookmarkCounts, useSaved } from "./stores";

export function BookmarkCount({ externalId }: { externalId: string }) {
  const n = useBookmarkCounts()?.[externalId] ?? 0;
  return n ? <span> · {n} bookmarked</span> : null;
}

/* every bookmark in the workspace, not only this page's */
export function BookmarkBadge() {
  const n = useSaved()?.total;
  return n === undefined ? null : (
    <span className="badge">{n}<span className="sr"> {n === 1 ? "bookmark" : "bookmarks"}</span></span>
  );
}
