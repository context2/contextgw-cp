// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import type { ReactNode } from 'react';

// 950, 1.2k, 3.4M, 5.6B: one way to shorten a big figure everywhere
export function compact(n: number): string {
  const units: [number, string][] = [[1e9, 'B'], [1e6, 'M'], [1e3, 'k']];
  for (const [size, unit] of units) {
    if (Math.abs(n) >= size) return `${(n / size).toFixed(1).replace(/\.0$/, '')}${unit}`;
  }
  return n.toLocaleString();
}

// How full a count is: warning from 80 percent, danger at 100; below that it says nothing
function fill(used: number | null | undefined, cap: number | null | undefined) {
  if (used === null || used === undefined || !cap) return { tone: undefined, note: '' };
  const pct = Math.floor((used * 100) / cap);
  if (pct >= 100) return { tone: 'danger', note: `${Math.min(pct, 999)}% used` };
  if (pct >= 80) return { tone: 'warning', note: `${pct}% used` };
  return { tone: undefined, note: '' };
}

// A figure shortened the one way, its exact value in the title
export function Count({ n }: { n: number | null | undefined }) {
  if (n === null || n === undefined) return <>—</>;
  return <span title={n.toLocaleString()}>{compact(n)}</span>;
}

// A count against its limit, inline: '3 of 10', the limit muted; no limit reads 'Unlimited'
export function Amount({ used, cap, unlimited = 'Unlimited' }: {
  used?: number | null; cap?: number | null; unlimited?: string | null;
}) {
  const { tone, note } = fill(used, cap);
  return (
    <span className="amount" data-tone={tone}>
      <b><Count n={used} /></b>
      {cap ? <small>of <Count n={cap} /></small> : unlimited && <small>{unlimited}</small>}
      {note && <small className="amount-note">{note}</small>}
    </span>
  );
}

// One figure with its label above, for a StatGrid
export function Stat({ label, used, cap, value, hint }: {
  label: string; used?: number | null; cap?: number | null; value?: ReactNode; hint?: ReactNode;
}) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value ?? <Amount used={used} cap={cap} />}</span>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

// Stats in a grid of two to four equal columns, hairlines between them
export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="stat-grid">{children}</div>;
}

