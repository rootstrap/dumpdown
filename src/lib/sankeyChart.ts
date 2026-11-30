import { SankeyChart } from 'echarts/charts';
import { TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import type { SankeyLink, SankeyNode } from './report';

echarts.use([SankeyChart, TooltipComponent, SVGRenderer]);

export interface SankeyColors {
	text: string;
	muted: string;
}

const MAX_LABEL = 32;

function shorten(label: string): string {
	return label.length > MAX_LABEL ? `${label.slice(0, MAX_LABEL - 1)}…` : label;
}

const hours = (value: unknown) =>
	`${Number(value)
		.toFixed(2)
		.replace(/\.?0+$/, '')} h`;

/**
 * The ECharts option for a source → category → project Sankey. Nodes are keyed by their
 * unique `id` and shown by `label`, so a project may share a category's name.
 */
export function sankeyOption(
	nodes: SankeyNode[],
	links: SankeyLink[],
	colors: SankeyColors
): echarts.EChartsCoreOption {
	const labels = new Map(nodes.map((n) => [n.id, n.label]));
	const label = (id: unknown) => labels.get(String(id)) ?? String(id);
	return {
		animation: false,
		tooltip: {
			trigger: 'item',
			formatter: (params: unknown) => {
				const p = params as { dataType?: string; name: string; value: number; data: SankeyLink };
				const text =
					p.dataType === 'edge'
						? `${label(p.data.source)} → ${label(p.data.target)}: ${hours(p.value)}`
						: `${label(p.name)}: ${hours(p.value)}`;
				return echarts.format.encodeHTML(text);
			}
		},
		series: [
			{
				type: 'sankey',
				left: 8,
				right: 200,
				top: 8,
				bottom: 8,
				nodeGap: 10,
				draggable: false,
				emphasis: { focus: 'adjacency' },
				data: nodes.map((n) => ({ name: n.id, depth: n.depth, itemStyle: { color: n.color } })),
				links: links.map((l) => ({ source: l.source, target: l.target, value: l.hours })),
				lineStyle: { color: 'gradient', opacity: 0.35, curveness: 0.5 },
				label: {
					color: colors.text,
					formatter: (p: { name: string; value: unknown }) =>
						`${shorten(label(p.name))}  ${hours(p.value)}`
				},
				edgeLabel: {
					show: true,
					color: colors.muted,
					fontSize: 10,
					formatter: (p: { value: unknown }) => hours(p.value)
				}
			}
		]
	};
}

/** Draw the Sankey into `el`; returns a function that removes it. */
export function renderSankey(
	el: HTMLElement,
	nodes: SankeyNode[],
	links: SankeyLink[],
	colors: SankeyColors
): () => void {
	const chart = echarts.init(el, null, { renderer: 'svg' });
	chart.setOption(sankeyOption(nodes, links, colors));
	const observer = new ResizeObserver(() => chart.resize());
	observer.observe(el);
	return () => {
		observer.disconnect();
		chart.dispose();
	};
}
