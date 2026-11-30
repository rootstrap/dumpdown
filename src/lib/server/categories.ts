import type Database from 'better-sqlite3';
import { z } from 'zod';
import {
	CATEGORY_COLORS,
	ruleError,
	type Category,
	type CategoryRule,
	type RuleField,
	type RuleMode
} from '../report';

export function listCategories(db: Database.Database): Category[] {
	return (
		db.prepare('SELECT id, name, color FROM categories ORDER BY name COLLATE NOCASE').all() as {
			id: number;
			name: string;
			color: string | null;
		}[]
	).map((c) => ({ ...c, color: c.color ?? CATEGORY_COLORS[(c.id - 1) % CATEGORY_COLORS.length] }));
}

/** The default color for the next category: the first palette color not in use yet. */
export function nextCategoryColor(db: Database.Database): string {
	const used = new Set(listCategories(db).map((c) => c.color.toLowerCase()));
	return (
		CATEGORY_COLORS.find((c) => !used.has(c)) ?? CATEGORY_COLORS[used.size % CATEGORY_COLORS.length]
	);
}

/** Rules in the order they are tried. */
export function listRules(db: Database.Database): CategoryRule[] {
	return db
		.prepare(
			`SELECT id, category_id, field, mode, pattern FROM category_rules ORDER BY priority, id`
		)
		.all() as CategoryRule[];
}

export const categorySchema = z.object({
	name: z.string().trim().min(1, 'Enter a name').max(100, 'Keep the name under 100 characters'),
	color: z
		.string()
		.regex(/^#[0-9a-f]{6}$/i, 'Choose a color')
		.transform((c) => c.toLowerCase())
});

export type CategoryInput = z.infer<typeof categorySchema>;

/** Create a category; returns an error message if the name is taken. */
export function createCategory(
	db: Database.Database,
	input: CategoryInput
): Category | { error: string } {
	const row = db
		.prepare(
			`INSERT INTO categories (name, color) VALUES (@name, @color)
			ON CONFLICT (name) DO NOTHING RETURNING id, name, color`
		)
		.get(input) as Category | undefined;
	return row ?? { error: `There is already a category "${input.name}"` };
}

/** Rename or recolor a category; false if it does not exist, an error if the name is taken. */
export function updateCategory(
	db: Database.Database,
	id: number,
	input: CategoryInput
): boolean | { error: string } {
	const taken = db
		.prepare('SELECT 1 FROM categories WHERE name = ? AND id <> ?')
		.get(input.name, id);
	if (taken) return { error: `There is already a category "${input.name}"` };
	return (
		db
			.prepare('UPDATE categories SET name = @name, color = @color WHERE id = @id')
			.run({ ...input, id }).changes > 0
	);
}

/** Delete a category and its rules; its entries become Uncategorized. */
export function deleteCategory(db: Database.Database, id: number): boolean {
	return db.prepare('DELETE FROM categories WHERE id = ?').run(id).changes > 0;
}

export const ruleSchema = z
	.object({
		category_id: z.coerce.number().int().positive('Choose a category'),
		field: z.enum(['source', 'project', 'title'] satisfies RuleField[]),
		mode: z.enum(['keyword', 'regex'] satisfies RuleMode[]).default('keyword'),
		pattern: z.string().trim().max(500, 'Keep the pattern under 500 characters')
	})
	.superRefine((rule, ctx) => {
		const error = ruleError(rule.field, rule.mode, rule.pattern);
		if (error) ctx.addIssue({ code: 'custom', message: error, path: ['pattern'] });
	})
	.transform((rule) => (rule.field === 'source' ? { ...rule, mode: 'keyword' as const } : rule));

export type RuleInput = z.infer<typeof ruleSchema>;

/** Add a rule after every existing one; returns null if the category does not exist. */
export function addRule(db: Database.Database, input: RuleInput): CategoryRule | null {
	if (!db.prepare('SELECT 1 FROM categories WHERE id = ?').get(input.category_id)) return null;
	return db
		.prepare(
			`INSERT INTO category_rules (category_id, field, mode, pattern, priority)
			VALUES (@category_id, @field, @mode, @pattern,
				(SELECT COALESCE(MAX(priority), 0) + 1 FROM category_rules))
			RETURNING id, category_id, field, mode, pattern`
		)
		.get(input) as CategoryRule;
}

export function deleteRule(db: Database.Database, id: number): boolean {
	return db.prepare('DELETE FROM category_rules WHERE id = ?').run(id).changes > 0;
}

/**
 * Move a rule one place earlier (`-1`) or later (`1`) in the order. Returns false if there is
 * no such rule; moving past either end leaves the order unchanged.
 */
export function moveRule(db: Database.Database, id: number, by: -1 | 1): boolean {
	return db.transaction(() => {
		const ids = listRules(db).map((r) => r.id);
		const from = ids.indexOf(id);
		if (from < 0) return false;
		const to = from + by;
		if (to < 0 || to >= ids.length) return true;
		[ids[from], ids[to]] = [ids[to], ids[from]];
		const set = db.prepare('UPDATE category_rules SET priority = ? WHERE id = ?');
		ids.forEach((ruleId, i) => set.run(i + 1, ruleId));
		return true;
	})();
}
