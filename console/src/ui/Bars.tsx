// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Stacked bars, one per day, one colour per series, with a legend under them.
import { Group, Text, Tooltip } from '@mantine/core';

export const SERIES = ['#3b6cf6', '#14b8a6', '#f59e0b', '#a855f7', '#ef4444', '#94a3b8'];

export interface Stack { label: string; parts: Record<string, number> }

export function StackedBars({ stacks, series, height = 160, unit = '' }: {
  stacks: Stack[]; series: string[]; height?: number; unit?: string;
}) {
  const top = Math.max(1, ...stacks.map((s) => Object.values(s.parts).reduce((a, b) => a + b, 0)));
  const color = (name: string) => SERIES[series.indexOf(name) % SERIES.length];
  return (
    <div>
      <div className="bars" style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height }} role="img" aria-label={`Stacked bars of ${series.join(', ')}`}>
        {stacks.map((s) => {
          const total = Object.values(s.parts).reduce((a, b) => a + b, 0);
          return (
            <Tooltip key={s.label} label={`${s.label}: ${total.toLocaleString()}${unit}`}>
              <div style={{ flex: 1, minWidth: 4, display: 'flex', flexDirection: 'column-reverse', height: `${(total * 100) / top}%` }}>
                {series.filter((n) => s.parts[n]).map((n) => (
                  <div key={n} style={{ background: color(n), height: `${(s.parts[n] * 100) / (total || 1)}%`, borderRadius: 2 }} />
                ))}
              </div>
            </Tooltip>
          );
        })}
      </div>
      <Group gap={14} mt={10}>
        {series.map((n) => (
          <Group key={n} gap={6} wrap="nowrap">
            <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 2, background: color(n), display: 'inline-block' }} />
            <Text size="xs" c="dimmed">{n}</Text>
          </Group>
        ))}
      </Group>
    </div>
  );
}
