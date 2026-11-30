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
	});
});
