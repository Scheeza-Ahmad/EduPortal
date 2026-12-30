import { createElement, ReactNode } from 'react';

/**
 * Chart colours and shared props. The colours are the tokens in globals.css,
 * so charts follow dark mode and the school's own colour. The series order
 * was checked for colour-blind readers (light and dark): use it as it is.
 */
export const CHART = {
  /** The only series of a chart: the school's colour. */
  main: 'var(--primary-ink)',
  series: ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-5)'],
  good: 'var(--chart-3)',
  due: 'var(--chart-2)',
  bad: 'var(--chart-4)',
  info: 'var(--chart-1)',
  other: 'var(--chart-5)',
  neutral: 'var(--input)',
} as const;

const tick = { fill: 'var(--muted-foreground)', fontSize: 12 };

export const chartGrid = { stroke: 'var(--border)', vertical: false };
export const chartAxis = { tick, tickLine: false, axisLine: { stroke: 'var(--input)' } };
export const chartValueAxis = { tick, tickLine: false, axisLine: false, width: 44 };
export const chartTooltip = {
  cursor: { fill: 'var(--muted)', stroke: 'var(--border)' },
  contentStyle: {
    background: 'var(--popover)',
    border: '1px solid var(--border)',
    borderRadius: 8,
    color: 'var(--popover-foreground)',
    fontSize: 12,
  },
  itemStyle: { color: 'var(--popover-foreground)' },
};
export const chartLegend = {
  iconSize: 10,
  // Names in text colour; the coloured mark beside them says which is which.
  formatter: (name: ReactNode) =>
    createElement('span', { style: { color: 'var(--muted-foreground)', fontSize: 12 } }, name),
};
