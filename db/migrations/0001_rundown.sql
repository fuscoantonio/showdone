-- The rundown a team builds in a workspace, and the moments it set aside.
CREATE TABLE rundown (
  id         BIGSERIAL PRIMARY KEY,
  workspace  TEXT NOT NULL,
  title      TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX rundown_workspace ON rundown (workspace, id);

CREATE TABLE clip (
  rundown_id  BIGINT NOT NULL REFERENCES rundown (id) ON DELETE CASCADE,
  -- the moment's ref, or `<external_id>@<t>` for a transcript line
  ref         TEXT NOT NULL,
  external_id TEXT NOT NULL,
  title       TEXT NOT NULL,
  start_s     DOUBLE PRECISION NOT NULL,
  end_s       DOUBLE PRECISION NOT NULL,
  quote       TEXT NOT NULL DEFAULT '',
  who         TEXT,
  note        TEXT NOT NULL DEFAULT '',
  href        TEXT,
  trait       JSONB,
  position    INTEGER NOT NULL,
  added_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (rundown_id, ref),
  CHECK (start_s >= 0 AND end_s > start_s)
);

CREATE TABLE set_aside (
  workspace   TEXT NOT NULL,
  external_id TEXT NOT NULL,
  ref         TEXT NOT NULL,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace, external_id, ref)
);
