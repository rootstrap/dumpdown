-- Rules can now also match an entry's source, and match a keyword or a regular expression.
-- SQLite cannot change a CHECK in place, so the table is rebuilt with the same rows.
CREATE TABLE category_rules_new (
	id INTEGER PRIMARY KEY,
	category_id INTEGER NOT NULL REFERENCES categories (id) ON DELETE CASCADE,
	field TEXT NOT NULL DEFAULT 'title' CHECK (field IN ('source', 'project', 'title')),
	-- How `pattern` is matched: a case-insensitive substring or regular expression. Source rules
	-- compare the source name exactly.
	mode TEXT NOT NULL DEFAULT 'keyword' CHECK (mode IN ('keyword', 'regex')),
	pattern TEXT NOT NULL,
	-- Rules are tried in ascending priority, then id; the first match wins.
	priority INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO category_rules_new (id, category_id, field, pattern, priority, created_at)
SELECT id, category_id, field, pattern, priority, created_at FROM category_rules;

DROP TABLE category_rules;
ALTER TABLE category_rules_new RENAME TO category_rules;

CREATE INDEX category_rules_order_idx ON category_rules (priority, id);
