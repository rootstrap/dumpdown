-- Free-text project on tasks, as proposed by triage or typed by the user.
ALTER TABLE tasks ADD COLUMN project TEXT;

-- When the LLM last proposed tasks for a dump. A `new` dump with this set waits for review.
ALTER TABLE dumps ADD COLUMN proposed_at TEXT;

-- Tasks suggested by the LLM. Nothing becomes a task until a human accepts it.
CREATE TABLE proposals (
	id INTEGER PRIMARY KEY,
	dump_id INTEGER NOT NULL REFERENCES dumps (id) ON DELETE CASCADE,
	title TEXT NOT NULL,
	notes TEXT,
	project TEXT,
	due_date TEXT,
	status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
	task_id INTEGER REFERENCES tasks (id) ON DELETE SET NULL,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX proposals_dump_idx ON proposals (dump_id, status);
