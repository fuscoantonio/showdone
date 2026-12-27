-- Bookmarks of documents: a finding (with its trait) and a passage picked by
-- hand. Their span is in characters and carries where they are, `place`
-- ({cite, page}), beside start and end, so no column changes.
ALTER TABLE bookmark DROP CONSTRAINT IF EXISTS bookmark_kind_check;
ALTER TABLE bookmark ADD CONSTRAINT bookmark_kind_check
  CHECK (kind IN ('moment', 'line', 'custom', 'finding', 'passage'));
