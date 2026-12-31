'use client';

import { ReactNode, useEffect, useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { prefersReducedMotion } from '@/lib/useListMotion';

type RechartsModule = typeof import('recharts');

let loaded: RechartsModule | null = null;

/** Charts draw themselves in 1.5s by default, and ignore "reduce motion". */
function quickenCharts(charts: RechartsModule): void {
  const animation = { isAnimationActive: !prefersReducedMotion(), animationDuration: 240 };
  for (const piece of [charts.Bar, charts.Line, charts.Area, charts.Tooltip]) {
    Object.assign(piece.defaultProps, animation);
  }
}

interface RechartsProps {
  /** Height of the chart, so the page doesn't jump when it appears. */
  height?: number | string;
  children: (charts: RechartsModule) => ReactNode;
}

/**
 * Loads recharts only on pages that draw a chart, and hands the whole library
 * to the chart:
 *
 *   <Recharts>{({ ResponsiveContainer, BarChart, Bar }) => ( ... )}</Recharts>
 *
 * The pieces must be recharts' own components. A chart finds its axes and
 * bars by comparing component types, so wrapping each piece separately (with
 * next/dynamic, for example) draws an empty chart and no error.
 */
export function Recharts({ height = '100%', children }: RechartsProps) {
  const [charts, setCharts] = useState<RechartsModule | null>(loaded);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (charts) return;
    let cancelled = false;
    import('recharts')
      .then((module) => {
        quickenCharts(module);
        loaded = module;
        if (!cancelled) setCharts(module);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [charts]);

  if (charts) return <>{children(charts)}</>;
  if (failed) {
    return (
      <p className="text-sm text-muted-foreground" style={{ height }}>
        The chart couldn&apos;t be loaded. Reload the page to try again.
      </p>
    );
  }
  return <Skeleton className="w-full" style={{ height }} />;
}
