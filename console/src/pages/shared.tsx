// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Text } from '@mantine/core';
import type { Audit, Org } from '../api';
import { type Column, DataTable, Stamp, useListing } from '../ui';
import { StatusBadge } from '../ui/status';

export const num = (n?: number | null) => (n ?? 0).toLocaleString();
export const money = (n: number) => `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
export const short = (model?: string) => (model ?? '').split('/').pop() ?? '';
export const label = (key: string) => key.replaceAll('_', ' ');
export const HANDLE = /^[a-z0-9][a-z0-9-]{0,39}$/;
// Organizations to pick from, named 'Name (handle)' and grouped under the tenant that owns them; never a tenant
export const orgOptions = (orgs: Org[]) => {
  const owner = (o: Org) => o.tenant_name ?? o.tenant;
  const groups = new Map<string, { value: string; label: string }[]>();
  orgs.forEach((o) => {
    const item = { value: `${o.gateway}:${o.org_id}`, label: `${o.name} (${o.org_id})` };
    groups.set(owner(o), [...(groups.get(owner(o)) ?? []), item]);
  });
  return [...groups].map(([group, items]) => ({ group, items }));
};

export const statusOf = (status: string) => (
  <StatusBadge tone={status === 'active' ? 'success' : 'warning'}>{status}</StatusBadge>
);

// A subscription's state as Stripe names it: live ones green, a failed payment amber, the rest red
export const billingStatus = (s: string) => {
  const tone = s === 'active' || s === 'trialing' ? 'success' : s === 'past_due' ? 'warning' : 'danger';
  return <StatusBadge tone={tone}>{s.replaceAll('_', ' ')}</StatusBadge>;
};

// A count against its limit as a bar and a figure; no limit shows the figure alone
export function Gauge({ used, cap, of }: { used?: number; cap?: number | null; of?: boolean }) {
  if (cap === undefined || cap === null) return <span className="tabular">{num(used)}</span>;
  const full = (used ?? 0) >= cap;
  return (
    <span className="gauge">
      <span className="bar"><i style={{ width: `${Math.min(100, cap ? ((used ?? 0) * 100) / cap : 100)}%` }} data-full={full || undefined} /></span>
      <span className="tabular"><Text size="xs" component="span">{num(used)}{of ? ' of ' : ' / '}{num(cap)}</Text></span>
    </span>
  );
}

// Older identity records hold a bare ThunderID id as their detail: name it, so it never reads as a stray UUID
const bareId = (a: Audit) => a.action.startsWith('agent.identity.') && !!a.detail && !a.detail.startsWith('identity ');
export const auditDetail = (a: Audit) => (bareId(a) ? `identity ${a.detail}` : a.detail);

export function AuditTable({ rows, searchable }: { rows: Audit[]; searchable?: boolean }) {
  const list = useListing(rows, {
    search: (a) => [a.actor, a.action, a.subject, a.detail], sorts: { at: (a) => a.at }, sort: ['at', 'desc'], pageSize: 10,
  });
  const columns: Column<Audit>[] = [
    { key: 'at', title: 'When', sortable: true, render: (a) => <Stamp iso={a.at} /> },
    { key: 'actor', title: 'Who', render: (a) => <span className="mono">{a.actor}</span> },
    { key: 'action', title: 'Action', render: (a) => <span className="mono">{a.action}</span> },
    { key: 'detail', title: 'Detail', render: (a) => (
      <><span className="mono">{a.subject}</span>
        {auditDetail(a) && <Text size="xs" c="dimmed">{auditDetail(a)}</Text>}</>) },
  ];
  void searchable;
  return <DataTable label="Audit log" columns={columns} rows={rows} listing={list} rowKey={(a) => a.at + a.action + a.subject + a.detail} />;
}
