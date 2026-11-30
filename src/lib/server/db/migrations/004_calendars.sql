-- ICS URL subscriptions (e.g. Nextcloud or Google secret addresses), synced into time_entries.
CREATE TABLE calendars (
	id INTEGER PRIMARY KEY,
	name TEXT NOT NULL,
	url TEXT NOT NULL,
	-- When the last sync was attempted, and why it failed (NULL if it succeeded).
	synced_at TEXT,
	last_error TEXT,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- The subscription a calendar entry came from; NULL for uploaded ICS files.
ALTER TABLE time_entries ADD COLUMN calendar_id INTEGER REFERENCES calendars (id) ON DELETE CASCADE;

CREATE INDEX time_entries_calendar_idx ON time_entries (calendar_id, start_at);
