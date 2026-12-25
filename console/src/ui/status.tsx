// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import type { ReactNode } from 'react';
import { TriangleAlert } from '../icons';
import { Badge, Tooltip } from './kit';

export type Tone = 'success' | 'warning' | 'danger' | 'neutral';
// A neutral text-only badge in capitals (see .status in components.css): outlined for a state, filled for a plain one
export function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <Badge className="status" variant={tone === 'neutral' ? undefined : 'outline'}>{children}</Badge>;
}

// A small warning beside a status, its reason in the tooltip; shown only when something needs a look
export function Warn({ label }: { label: string }) {
  return (
    <Tooltip label={label} maw={280}>
      <button type="button" className="warn" aria-label={label} onClick={(e) => e.stopPropagation()}><TriangleAlert size={16} /></button>
    </Tooltip>
  );
}
