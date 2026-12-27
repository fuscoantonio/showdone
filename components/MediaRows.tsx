import Link from "next/link";
import { WRITABLE, type MediaRow } from "@/lib/api";
import { STATE_LABEL } from "@/lib/adding";
import { kindName, lengthLabel, thumbOf } from "@/lib/library";
import { BookmarkCount } from "./BookmarkCount";
import { MediaMenu } from "./LibraryActions";

export function MediaRows({ media, found, collections }: {
  media: MediaRow[]; found: (number | null)[]; collections?: Map<number, string>;
}) {
  return (
    <ul className="media-list" aria-label="Media">
      {media.map((m, i) => <Row key={m.external_id} m={m} found={found[i]} collections={collections} />)}
    </ul>
  );
}

function Row({ m, found, collections }: { m: MediaRow; found: number | null; collections?: Map<number, string> }) {
  const reviewable = m.state === "processed" || m.state === "processing";
  const thumb = thumbOf(m);
  const name = m.title || m.external_id;
  const sub = [kindName(m.kind),
               lengthLabel(m.kind, m.extent), m.origin === "upload" ? "uploaded" : "from a link"].filter(Boolean);
  const filed = collections && m.collection_id != null ? collections.get(m.collection_id) : null;
  if (filed) sub.push(`in ${filed}`);
  return (
    <li className="media-row">
      <span className={`mthumb ${m.kind}`} aria-hidden="true" style={thumb ? { backgroundImage: `url(${thumb})` } : undefined} />
      <span className="mtext">
        {reviewable
          ? <Link href={`/v/${encodeURIComponent(m.external_id)}`} className="mtitle">{name}</Link>
          : <span className="mtitle">{name}</span>}
        <span className="msub">
          {sub.join(" · ")}
          {found !== null && ` · ${found ? `${found} ${found === 1 ? "moment" : "moments"}` : "no moments"}`}
          {m.failed.length > 0 && ` · ${m.failed.length} step${m.failed.length === 1 ? "" : "s"} failed`}
          <BookmarkCount externalId={m.external_id} />
        </span>
      </span>
      <span className={`chip-state ${m.state}`}>{STATE_LABEL[m.state]}</span>
      {WRITABLE && <span className="mactions"><MediaMenu externalId={m.external_id} title={name} reviewable={reviewable} /></span>}
    </li>
  );
}
