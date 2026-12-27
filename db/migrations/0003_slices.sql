-- Pages read slices, never the whole workspace: the newest bookmarks,
-- the most recently changed dockets, and the dockets one bookmark is in.
CREATE INDEX bookmark_newest ON bookmark (workspace, created_at DESC, id DESC);
CREATE INDEX docket_recent ON docket (workspace, updated_at DESC, id DESC);
CREATE INDEX docket_entry_bookmark ON docket_entry (bookmark_id);
