-- Allow entries imported from CSV (Toggl, Clockify, ...). SQLite cannot change a CHECK in
-- place, so the table is rebuilt with the same columns, constraints and indexes.
CREATE TABLE time_entries_new (
	id INTEGER PRIMARY KEY,
	source TEXT NOT NULL CHECK (source IN ('calendar', 'timer', 'manual', 'import')),
	start_at TEXT NOT NULL,
	end_at TEXT,
	title TEXT NOT NULL DEFAULT '',
	project TEXT,
	external_id TEXT,
	category_id INTEGER REFERENCES categories (id) ON DELETE SET NULL,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	calendar_id INTEGER REFERENCES calendars (id) ON DELETE CASCADE,
	CHECK (end_at IS NULL OR end_at >= start_at),
	UNIQUE (source, external_id)
);

INSERT INTO time_entries_new
	(id, source, start_at, end_at, title, project, external_id, category_id, created_at, calendar_id)
SELECT id, source, start_at, end_at, title, project, external_id, category_id, created_at, calendar_id
FROM time_entries;

DROP TABLE time_entries;
ALTER TABLE time_entries_new RENAME TO time_entries;

CREATE INDEX time_entries_start_idx ON time_entries (start_at);
CREATE INDEX time_entries_calendar_idx ON time_entries (calendar_id, start_at);

-- At most one running timer.
CREATE UNIQUE INDEX time_entries_running_timer_idx ON time_entries (source)
	WHERE source = 'timer' AND end_at IS NULL;
