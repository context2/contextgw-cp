// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Figures as plain text: shortened the one way, a count against its limit inline; never a bar.
import { Badge } from './kit';

// 950, 1.2k, 3.4M, 5.6B: one way to shorten a big figure everywhere
export function compact(n: number): string {
  const units: [number, string][] = [[1e9, 'B'], [1e6, 'M'], [1e3, 'k']];
  for (const [size, unit] of units) {
    if (Math.abs(n) >= size) return `${(n / size).toFixed(1).replace(/\.0$/, '')}${unit}`;
  }
  return n.toLocaleString();
}

// How full a count is, as a neutral word: Near limit from 80 percent, Limit reached at 100; below that nothing
function fill(used: number | null | undefined, cap: number | null | undefined): string {
  if (used === null || used === undefined || !cap) return '';
  const pct = (used * 100) / cap;
  return pct >= 100 ? 'Limit reached' : pct >= 80 ? 'Near limit' : '';
}

// A figure shortened the one way, its exact value in the title
function Count({ n }: { n: number | null | undefined }) {
  if (n === null || n === undefined) return <>—</>;
  return <span title={n.toLocaleString()}>{compact(n)}</span>;
}

// A count against its limit, inline: '3 of 10', the limit muted; no limit reads 'Unlimited'
export function Amount({ used, cap, unlimited = 'Unlimited' }: {
  used?: number | null; cap?: number | null; unlimited?: string | null;
}) {
  const note = fill(used, cap);
  return (
    <span className="amount">
      <b><Count n={used} /></b>
      {cap ? <small>of <Count n={cap} /></small> : unlimited && <small>{unlimited}</small>}
      {note && <Badge variant="outline">{note}</Badge>}
    </span>
  );
}
