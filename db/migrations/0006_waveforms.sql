-- A recording's waveform, made here: the player draws the sound, so the
-- app makes and keeps what it draws. One byte of loudness each 1/per_s s,
-- about 36 KB an hour.
CREATE TABLE waveform (
  workspace   TEXT NOT NULL,
  external_id TEXT NOT NULL,
  per_s       INTEGER NOT NULL,
  peaks       BYTEA NOT NULL,
  made_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace, external_id)
);
