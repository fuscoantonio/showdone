-- The app's traits: the kinds of moment a team looks for, in its own
-- words. They were kept by the archive service at first; the
-- service now only judges the traits a request carries.
CREATE TABLE trait (
  id         BIGSERIAL PRIMARY KEY,
  workspace  TEXT NOT NULL,
  slug       TEXT NOT NULL,
  name       TEXT NOT NULL,
  short      TEXT NOT NULL,
  color      TEXT NOT NULL,
  definition TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (workspace, slug)
);

-- What was brought in once from elsewhere, so deleting it all later does not
-- bring it back.
CREATE TABLE imported (
  workspace TEXT NOT NULL,
  what      TEXT NOT NULL,
  at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace, what)
);
