// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Group, Select, Text } from '@mantine/core';
import { useState } from 'react';
import { type Agent, type Agents as Data, useApi } from '../api';
import { type Column, DataTable, EmptyBlock, ErrorBlock, ListShell, Page, Summary, TimeAgo, useGo, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { Orb } from '../ui/Orb';
import { StatusBadge } from '../ui/status';

const tone = (s: string) => (s === 'ACTIVE' ? 'success' : s === 'LOCKED' || s === 'EXPIRED' ? 'warning' : 'danger');
const STATUSES = [{ value: 'all', label: 'All statuses' }, { value: 'ACTIVE', label: 'Active' }, { value: 'LOCKED', label: 'Locked' },
  { value: 'SUSPENDED', label: 'Suspended' }, { value: 'EXPIRED', label: 'Expired' }];

// The agents in ThunderID, each tied to its tenant by owner or unit, and where a gateway last saw it
export function AgentList({ tenant, view }: { tenant?: string; view: ReturnType<typeof useApi<Data>> }) {
  const go = useGo();
  const [status, setStatus] = useState('all');
  const [owner, setOwner] = useState('all');
  const all = view.data?.agents ?? [];
  const rows = all.filter((a) => (status === 'all' || a.status === status) && (owner === 'all' || a.tenant === owner));
  const list = useListing(rows, {
    search: (a) => [a.name, a.id, a.client_id, a.type, a.kind, a.tenant, a.org],
    sorts: { name: (a) => a.name.toLowerCase(), last: (a) => a.last_login ?? '' }, sort: ['name', 'asc'], pageSize: 25,
  });
  const tenants = [...new Set(all.map((a) => a.tenant).filter((t): t is string => !!t))].sort();
  const columns: Column<Agent>[] = [
    { key: 'name', title: 'Agent', sortable: true, render: (a) => (
      <Group gap={10} wrap="nowrap"><Orb name={a.name} size={26} /><div><Text size="sm" fw={500}>{a.name}</Text>
        <Text size="xs" c="dimmed" className="mono">{a.client_id ?? a.id}</Text></div></Group>) },
    { key: 'type', title: 'Type', render: (a) => a.type ?? '—' },
    { key: 'kind', title: 'Kind', render: (a) => a.kind ?? '—' },
    { key: 'tenant', title: 'Tenant', render: (a) => (a.tenant
      ? <a href={`/tenant/${a.tenant}`} onClick={(e) => { e.preventDefault(); go('tenant', a.tenant!); }}>{a.tenant}</a>
      : <Text size="sm" c="dimmed">Not in a tenant</Text>) },
    { key: 'org', title: 'Organization', render: (a) => (a.org ? <span className="mono">{a.org}</span> : <span className="mono" style={{ opacity: 0.6 }}>{a.ou ?? '—'}</span>) },
    { key: 'gateway', title: 'Gateway', render: (a) => a.gateway ?? '—' },
    { key: 'status', title: 'Status', render: (a) => <StatusBadge upper tone={tone(a.status)}>{a.status}</StatusBadge> },
    { key: 'last', title: 'Last sign-in', sortable: true, render: (a) => <TimeAgo iso={a.last_login} /> },
    { key: 'seen', title: 'Seen on gateway', render: (a) => (a.seen
      ? <TimeAgo iso={a.seen.last_seen} /> : <Text size="sm" c="dimmed">Not seen</Text>) },
  ];
  if (view.error) return <ErrorBlock error={view.error} />;
  if (!view.data) return <Loading compact />;
  if (!view.data.configured) return <EmptyBlock art="agents" title="No identity provider is connected" description="Connect ThunderID to list agents." />;
  if (!view.data.allowed) return <EmptyBlock art="agents" title="ThunderID did not allow listing agents" description="Give the control client agent access." />;
  return (
    <ListShell state={{ loading: false, count: all.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
      placeholder="Search agents" empty={{ art: 'agents', title: 'No agents yet', description: 'Agents appear once made in ThunderID.' }}
      toolbar={(
        <>
          {!tenant && <Select aria-label="Tenant" w={190} value={owner} onChange={(v) => v && setOwner(v)}
            data={[{ value: 'all', label: 'All tenants' }, ...tenants.map((t) => ({ value: t, label: t }))]} />}
          <Select aria-label="Status" w={170} value={status} onChange={(v) => v && setStatus(v)} data={STATUSES} />
        </>
      )}>
      <DataTable label="Agents" columns={columns} rows={rows} listing={list} rowKey={(a) => a.id} />
    </ListShell>
  );
}

export default function Agents() {
  const view = useApi<Data>('/agents');
  const d = view.data;
  const agents = d?.agents ?? [];
  return (
    <Page title="Agents" description="Agents of every tenant.">
      {d?.configured && d.allowed && agents.length > 0 && (
        <Summary perRow={3} items={[
          { label: 'Agents', info: 'Every agent in ThunderID.', value: agents.length },
          { label: 'In a tenant', info: 'Agents a tenant owns, or whose unit is one of its organizations.', value: agents.filter((a) => a.tenant).length },
          { label: 'Seen on a gateway', info: 'Agents a gateway has had calls from.', value: agents.filter((a) => a.seen).length },
        ]} />
      )}
      <AgentList view={view} />
    </Page>
  );
}
