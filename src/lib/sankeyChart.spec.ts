import * as echarts from 'echarts/core';
import { describe, expect, it } from 'vitest';
import { buildReport, type ReportEntry } from './report';
import { sankeyOption } from './sankeyChart';

const entries: ReportEntry[] = [
	{
		id: 1,
		source: 'calendar',
		start_at: '2026-11-02T09:00:00.000Z',
		end_at: '2026-11-02T10:30:00.000Z',
		title: 'Standup',
		project: null
	},
	{
		id: 2,
		source: 'timer',
		start_at: '2026-11-02T11:00:00.000Z',
		end_at: '2026-11-02T13:00:00.000Z',
		title: 'Build <b>it</b>',
		project: 'Meetings'
	}
];

function render(list: ReportEntry[]): string {
	const { sankey } = buildReport(
		list,
		[{ id: 1, name: 'Meetings', color: '#2a78d6' }],
		[{ id: 1, category_id: 1, field: 'source', mode: 'keyword', pattern: 'calendar' }]
	);
	const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 800, height: 300 });
	chart.setOption(sankeyOption(sankey.nodes, sankey.links, { text: '#111', muted: '#666' }));
	const svg = chart.renderToSVGString();
	chart.dispose();
	return svg;
}

/** Texts of the SVG's text elements. */
const texts = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);

const blip: ReportEntry = {
	id: 3,
	source: 'timer',
	start_at: '2026-11-02T14:00:00.000Z',
	end_at: '2026-11-02T14:00:05.000Z',
	title: 'Switched',
	project: null
};

describe('sankeyOption', () => {
	it('renders with ECharts, showing labels and hours rather than node ids', () => {
		const { sankey } = buildReport(
			entries,
			[{ id: 1, name: 'Meetings', color: '#2a78d6' }],
			[{ id: 1, category_id: 1, field: 'source', mode: 'keyword', pattern: 'calendar' }]
		);
		const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 800, height: 300 });
		chart.setOption(sankeyOption(sankey.nodes, sankey.links, { text: '#111', muted: '#666' }));
		const svg = chart.renderToSVGString();
		chart.dispose();

		expect(svg).toContain('<svg');
		expect(svg).toContain('Calendar  1.5 h');
		expect(svg).toContain('Meetings  1.5 h');
		expect(svg).toContain('Meetings  2 h');
		expect(svg).toContain('Uncategorized  2 h');
		expect(svg).not.toContain('c:1');
		expect(svg).not.toContain('<b>');
		expect(texts(svg)).toEqual(expect.arrayContaining(['1.5 h', '2 h']));
	});

	it('renders links of a few seconds, which round to 0 h', () => {
		for (const list of [[blip], [...entries, blip]]) {
			const svg = render(list);
			expect(svg).toContain('<svg');
			expect(svg).not.toContain('NaN');
			expect(texts(svg)).not.toContain('Switched  0 h');
		}
	});
});
