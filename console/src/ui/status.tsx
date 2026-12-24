// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Tooltip } from '@mantine/core';
import type { ReactNode } from 'react';
import { TriangleAlert } from '../icons';

export type Tone = 'success' | 'warning' | 'danger' | 'neutral';

// A dot and a label; the label reads in capitals, like every status in the console
export function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className="status"><i className={`dot tone-${tone}`} aria-hidden="true" />{children}</span>;
}

// A small warning beside a status, its reason in the tooltip; shown only when something needs a look
export function Warn({ label }: { label: string }) {
  return (
    <Tooltip label={label} multiline maw={280}>
      <span className="warn" tabIndex={0} role="img" aria-label={label}><TriangleAlert size={14} /></span>
    </Tooltip>
  );
}
