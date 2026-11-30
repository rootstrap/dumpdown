-- Raw brain dumps captured in the inbox.
CREATE TABLE dumps (
	id INTEGER PRIMARY KEY,
	content TEXT NOT NULL,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	processed_at TEXT
);

-- Buckets used to group tasks and time entries (e.g. in the monthly Sankey).
CREATE TABLE categories (
	id INTEGER PRIMARY KEY,
	name TEXT NOT NULL UNIQUE,
	color TEXT,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Rules that auto-assign a category to time entries by matching a field.
CREATE TABLE category_rules (
	id INTEGER PRIMARY KEY,
	category_id INTEGER NOT NULL REFERENCES categories (id) ON DELETE CASCADE,
	field TEXT NOT NULL DEFAULT 'title' CHECK (field IN ('title', 'project')),
	pattern TEXT NOT NULL,
	priority INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Actionable items, usually triaged out of a dump.
CREATE TABLE tasks (
	id INTEGER PRIMARY KEY,
	dump_id INTEGER REFERENCES dumps (id) ON DELETE SET NULL,
	category_id INTEGER REFERENCES categories (id) ON DELETE SET NULL,
	title TEXT NOT NULL,
	notes TEXT,
	status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done', 'dropped')),
	priority INTEGER,
	due_date TEXT,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX tasks_status_idx ON tasks (status);

-- Tracked time from calendars (ICS), the built-in timer, or manual entry.
-- Timestamps are ISO 8601 UTC strings. `start_at`/`end_at` avoid the SQL keyword END.
CREATE TABLE time_entries (
	id INTEGER PRIMARY KEY,
	source TEXT NOT NULL CHECK (source IN ('calendar', 'timer', 'manual')),
	start_at TEXT NOT NULL,
	end_at TEXT,
	title TEXT NOT NULL DEFAULT '',
	project TEXT,
	external_id TEXT,
	category_id INTEGER REFERENCES categories (id) ON DELETE SET NULL,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	CHECK (end_at IS NULL OR end_at >= start_at),
	UNIQUE (source, external_id)
);

CREATE INDEX time_entries_start_idx ON time_entries (start_at);

-- Key/value app settings; values are JSON-encoded.
CREATE TABLE settings (
	key TEXT PRIMARY KEY,
	value TEXT NOT NULL,
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
