// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import type { ReactNode } from 'react';
import { TriangleAlert } from '../icons';
import { Badge, Tooltip } from './kit';

export type Tone = 'success' | 'warning' | 'danger' | 'neutral';
// A status as Kumo's Badge in its semantic variant: success, warning, error, or secondary for a plain one
const COLOR = { success: 'green', warning: 'yellow', danger: 'red', neutral: 'gray' } as const;
/** A status word in capitals per word: "active" and "ACTIVE" read Active, "past due" reads Past Due. */
export const capitalize = (text: string) => text.toLowerCase().replace(/(^|[\s_-])([a-z])/g, (_, gap: string, c: string) => `${gap}${c.toUpperCase()}`);

export function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <Badge color={COLOR[tone]}>{typeof children === 'string' ? capitalize(children) : children}</Badge>;
}

// A small warning beside a status, its reason in the tooltip; shown only when something needs a look
export function Warn({ label }: { label: string }) {
  return (
    <Tooltip label={label} maw={280}>
      <button type="button" className="warn" aria-label={label} onClick={(e) => e.stopPropagation()}><TriangleAlert size={16} /></button>
    </Tooltip>
  );
}
