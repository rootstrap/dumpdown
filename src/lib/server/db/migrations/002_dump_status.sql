-- Lifecycle of a dump: fresh in the inbox, turned into tasks, or put away.
ALTER TABLE dumps ADD COLUMN status TEXT NOT NULL DEFAULT 'new'
	CHECK (status IN ('new', 'triaged', 'archived'));

UPDATE dumps SET status = 'triaged' WHERE processed_at IS NOT NULL;

CREATE INDEX dumps_created_idx ON dumps (created_at);
