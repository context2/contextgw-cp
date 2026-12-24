// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Group, Text, Tooltip } from '@mantine/core';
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

// What a token may do; none chosen means search, read and write, and cx:* means everything
export const PERMISSIONS = [
  { value: 'cx:search', label: 'Search' }, { value: 'cx:read', label: 'Read' }, { value: 'cx:write', label: 'Write' },
  { value: 'cx:spaces', label: 'Create spaces' }, { value: 'cx:*', label: 'All (*)' },
];
const LABELS: Record<string, string> = { ...Object.fromEntries(PERMISSIONS.map((p) => [p.value, p.label])), 'cx:admin': 'Admin' };
const DEFAULT_PERMISSIONS = ['cx:search', 'cx:read', 'cx:write'];

export function Permissions({ value, unknown = 'Unknown' }: { value: string[] | null | undefined; unknown?: string }) {
  if (!value) return <Text size="sm" c="dimmed" component="span">{unknown}</Text>;
  const shown = value.length ? value : DEFAULT_PERMISSIONS;
  return <Group gap={4} component="span" wrap="wrap">{shown.map((p) => <Badge key={p} color="gray" variant="light">{LABELS[p] ?? p}</Badge>)}</Group>;
}
