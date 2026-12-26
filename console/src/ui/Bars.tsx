// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Stacked bars, one per day, one colour per series: Kumo's TimeseriesChart with its own palette and tooltip.
import { ChartPalette, TimeseriesChart } from '@cloudflare/kumo';
import * as echarts from 'echarts';
import { useEffect, useState } from 'react';

export interface Stack { label: string; parts: Record<string, number> }

const dark = () => document.documentElement.getAttribute('data-mode') === 'dark';

export function StackedBars({ stacks, series, height = 220, unit = '' }: {
  stacks: Stack[]; series: string[]; height?: number; unit?: string;
}) {
  const [isDark, setDark] = useState(dark);
  useEffect(() => {
    const sync = () => setDark(dark());
    const watch = new MutationObserver(sync);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] });
    return () => watch.disconnect();
  }, []);
  const data = series.map((name, i) => ({
    name, color: ChartPalette.categorical(i, isDark),
    data: stacks.map((s) => [Date.parse(`${s.label}T00:00:00Z`), s.parts[name] ?? 0] as [number, number]),
  }));
  return (
    <TimeseriesChart echarts={echarts} type="bar" isDarkMode={isDark} data={data} height={height} yAxisName={unit.trim()}
      tooltipValueFormat={(v) => `${v.toLocaleString()}${unit}`} ariaDescription={`Stacked bars of ${series.join(', ')}`} />
  );
}
