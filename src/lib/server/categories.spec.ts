import { describe, expect, it } from 'vitest';
import {
	addRule,
	createCategory,
	deleteCategory,
	deleteRule,
	listCategories,
	listRules,
	moveRule,
	nextCategoryColor,
	ruleSchema,
	updateCategory
} from './categories';
import { CATEGORY_COLORS } from '../report';
import { createTestDb } from './testing/db';

describe('categories', () => {
	it('creates, renames, recolors and deletes categories with unique names', () => {
		const db = createTestDb();
		expect(nextCategoryColor(db)).toBe(CATEGORY_COLORS[0]);
		const work = createCategory(db, { name: 'Work', color: CATEGORY_COLORS[0] });
		expect(work).toEqual({ id: 1, name: 'Work', color: CATEGORY_COLORS[0] });
		expect(nextCategoryColor(db)).toBe(CATEGORY_COLORS[1]);
		expect(createCategory(db, { name: 'Work', color: '#000000' })).toEqual({
			error: 'There is already a category "Work"'
		});
		createCategory(db, { name: 'admin', color: '#000000' });
		expect(updateCategory(db, 1, { name: 'admin', color: '#000000' })).toMatchObject({
			error: expect.any(String) as string
		});
		expect(updateCategory(db, 1, { name: 'Client work', color: '#123456' })).toBe(true);
		expect(updateCategory(db, 42, { name: 'x', color: '#123456' })).toBe(false);
		expect(listCategories(db).map((c) => [c.name, c.color])).toEqual([
			['admin', '#000000'],
			['Client work', '#123456']
		]);
		expect(deleteCategory(db, 1)).toBe(true);
		expect(deleteCategory(db, 1)).toBe(false);
	});

	it('keeps rules in order, appends new ones and moves them', () => {
		const db = createTestDb();
		const { id } = createCategory(db, { name: 'Work', color: '#000000' }) as { id: number };
		const a = addRule(db, { category_id: id, field: 'title', mode: 'keyword', pattern: 'a' })!;
		const b = addRule(db, { category_id: id, field: 'source', mode: 'keyword', pattern: 'timer' })!;
		const c = addRule(db, { category_id: id, field: 'project', mode: 'regex', pattern: '^c' })!;
		expect(addRule(db, { category_id: 99, field: 'title', mode: 'keyword', pattern: 'x' })).toBe(
			null
		);
		const order = () => listRules(db).map((r) => r.id);
		expect(order()).toEqual([a.id, b.id, c.id]);

		expect(moveRule(db, c.id, -1)).toBe(true);
		expect(order()).toEqual([a.id, c.id, b.id]);
		expect(moveRule(db, a.id, -1)).toBe(true);
		expect(order()).toEqual([a.id, c.id, b.id]);
		expect(moveRule(db, a.id, 1)).toBe(true);
		expect(order()).toEqual([c.id, a.id, b.id]);
		expect(moveRule(db, 99, 1)).toBe(false);

		expect(deleteRule(db, a.id)).toBe(true);
		expect(deleteRule(db, a.id)).toBe(false);
		const d = addRule(db, { category_id: id, field: 'title', mode: 'keyword', pattern: 'd' })!;
		expect(order()).toEqual([c.id, b.id, d.id]);

		deleteCategory(db, id);
		expect(listRules(db)).toEqual([]);
	});

	it('validates rule forms', () => {
		const parse = (form: Record<string, string>) => ruleSchema.safeParse(form);
		expect(
			parse({ category_id: '1', field: 'title', mode: 'regex', pattern: ' ^stand ' }).data
		).toEqual({ category_id: 1, field: 'title', mode: 'regex', pattern: '^stand' });
		expect(
			parse({ category_id: '1', field: 'source', mode: 'regex', pattern: 'timer' }).data
		).toMatchObject({ mode: 'keyword' });
		const error = (form: Record<string, string>) => parse(form).error?.issues[0].message;
		expect(error({ category_id: '1', field: 'title', mode: 'regex', pattern: '[' })).toBe(
			'Enter a valid regular expression'
		);
		expect(error({ category_id: '1', field: 'source', pattern: 'email' })).toMatch(/Choose one/);
		expect(error({ category_id: '', field: 'title', pattern: 'x' })).toBe('Choose a category');
		expect(error({ category_id: '1', field: 'tags', pattern: 'x' })).toBeDefined();
	});
});
