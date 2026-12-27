-- Bookmarks and dockets replace the rundown. A bookmark is a range on
-- one content; a docket points at bookmarks through its entries.
CREATE TABLE bookmark (
  id          BIGSERIAL PRIMARY KEY,
  workspace   TEXT NOT NULL,
  -- what it points at; saving the same thing twice finds this row
  key         TEXT NOT NULL,
  external_id TEXT NOT NULL,
  title       TEXT NOT NULL DEFAULT '',
  kind        TEXT NOT NULL CHECK (kind IN ('moment', 'line', 'custom')),
  -- where, in the content's own terms: seconds for audio and video
  span        JSONB NOT NULL,
  trait       JSONB,
  quote       TEXT NOT NULL DEFAULT '',
  who         TEXT,
  note        TEXT NOT NULL DEFAULT '',
  href        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (workspace, key)
);
CREATE INDEX bookmark_content ON bookmark (workspace, external_id);

CREATE TABLE docket (
  id         BIGSERIAL PRIMARY KEY,
  workspace  TEXT NOT NULL,
  key        TEXT NOT NULL,
  title      TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (workspace, key)
);

CREATE TABLE docket_entry (
  docket_id   BIGINT NOT NULL REFERENCES docket (id) ON DELETE CASCADE,
  bookmark_id BIGINT NOT NULL REFERENCES bookmark (id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  -- this show's own trim; null keeps the bookmark's
  span        JSONB,
  added_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (docket_id, bookmark_id)
);

-- One moment saved twice under an older key (no `#trait`) becomes one
-- bookmark, the newer key kept and the notes joined.
INSERT INTO bookmark (workspace, key, external_id, title, kind, span, trait, quote, who, note, href, created_at)
SELECT workspace, ref, external_id, title,
       CASE WHEN trait IS NOT NULL THEN 'moment' ELSE 'line' END,
       jsonb_build_object('start', start_s, 'end', end_s), trait, quote, who, notes, href, added_at
FROM (
  SELECT r.workspace, c.*,
         ROW_NUMBER() OVER w AS rank,
         COALESCE(string_agg(NULLIF(c.note, ''), ' / ') OVER (PARTITION BY c.rundown_id, c.external_id, c.start_s, c.end_s, c.trait::text), '') AS notes
  FROM clip c JOIN rundown r ON r.id = c.rundown_id
  WINDOW w AS (PARTITION BY c.rundown_id, c.external_id, c.start_s, c.end_s, c.trait::text
               ORDER BY (position('#' IN c.ref) > 0) DESC, c.added_at DESC)
) ranked
WHERE rank = 1
ON CONFLICT (workspace, key) DO NOTHING;

DROP TABLE clip;
DROP TABLE rundown;
