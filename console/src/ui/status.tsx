// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import type { ReactNode } from 'react';
import { TriangleAlert } from '../icons';
import { Badge, Tooltip } from './kit';

export type Tone = 'success' | 'warning' | 'danger' | 'neutral';
const COLOR: Record<Tone, string> = { success: 'green', warning: 'yellow', danger: 'red', neutral: 'gray' };

// A text-only badge in its tone; the label reads in capitals, like every status in the console (see .status in components.css)
export function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <Badge className="status" color={COLOR[tone]}>{children}</Badge>;
}

// A small warning beside a status, its reason in the tooltip; shown only when something needs a look
export function Warn({ label }: { label: string }) {
  return (
    <Tooltip label={label} maw={280}>
      <button type="button" className="warn" aria-label={label} onClick={(e) => e.stopPropagation()}><TriangleAlert size={16} /></button>
    </Tooltip>
  );
}
