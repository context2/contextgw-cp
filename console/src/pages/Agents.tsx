// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Badge, Button, Group, Stack, Text, Tooltip } from '../ui/kit';
import { useState } from 'react';
import { type Agent, type Agents as Data, type Gateway, useApi } from '../api';
import { ExternalLink, GatewayMark, IdentityMark } from '../icons';
import { type Column, DataTable, ErrorBlock, ListShell, Page, Stamp, Summary, useGo, useListing } from '../ui';
import { Filter } from '../ui/Filter';
import { SummarySkeleton, TableSkeleton, useSettled } from '../ui/Loading';
import { NameAvatar } from '../ui/NameAvatar';
import { StatusBadge, type Tone } from '../ui/status';

const tone = (s: string): Tone => (s === 'active' ? 'success' : s === 'idle' ? 'neutral' : s === 'locked' || s === 'expired' ? 'warning' : 'danger');
const SOURCES = [{ value: 'identity', label: 'Identity' }, { value: 'gateway', label: 'Gateway' }];
const STATUSES = ['active', 'idle', 'revoked', 'expired', 'locked', 'suspended'].map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }));

// A source that failed, said above the table; the rows of the other source stay listed
function SourceNotices({ data }: { data: Data }) {
  const identity = data.sources.identity;
  const notes: string[] = [];
  if (identity.configured && !identity.allowed) notes.push('The identity provider does not allow listing agents. Give the control client agent access.');
  else if (identity.error) notes.push(`The identity provider could not be read: ${identity.error}`);
  Object.entries(data.sources.gateways).forEach(([gid, g]) => { if (!g.ok) notes.push(`Gateway ${gid} could not be read: ${g.error ?? 'no answer'}`); });
  if (!notes.length) return null;
  return <Stack gap={8}>{notes.map((n) => <Alert key={n} color="yellow" variant="light">{n}</Alert>)}</Stack>;
}

// Agents from the identity provider and from the gateways, one row each, tied to a tenant and organization
export function AgentList({ tenant, view }: { tenant?: string; view: ReturnType<typeof useApi<Data>> }) {
  const go = useGo();
  const gateways = useApi<{ gateways: Gateway[] }>('/gateways');
  const [sources, setSources] = useState<string[]>([]);
  const [tenants, setTenants] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  const all = view.data?.agents ?? [];
  const rows = all.filter((a) => (!sources.length || a.sources.some((s) => sources.includes(s)))
    && (!tenants.length || tenants.includes(a.tenant ?? '')) && (!statuses.length || statuses.includes(a.status)));
  const list = useListing(rows, {
    search: (a) => [a.name, a.id, a.tenant, a.org, a.owner],
    sorts: { name: (a) => a.name.toLowerCase(), last: (a) => a.last_active ?? '' }, sort: ['name', 'asc'], pageSize: 25,
  });
  const ready = useSettled(!!(view.data || view.error));
  const known = [...new Set(all.map((a) => a.tenant).filter((t): t is string => !!t))].sort();
  const console = gateways.data?.gateways[0]?.url;
  const columns: Column<Agent>[] = [
    { key: 'name', title: 'Agent', sortable: true, render: (a) => (
      <Group gap={12} wrap="nowrap"><NameAvatar name={a.name} kind="agent" size={32} /><div style={{ minWidth: 0 }}>
        <Group gap={6} wrap="nowrap"><Text size="sm" fw={500} truncate>{a.name}</Text>
          {a.sources.map((s) => (
            <Tooltip key={s} label={s === 'identity' ? `Identity${a.identity_id ? ` ${a.identity_id}` : ''}` : 'Gateway'}>
              <span className="source-mark" role="img" aria-label={s === 'identity' ? 'Identity' : 'Gateway'}>
                {s === 'identity' ? <IdentityMark size={16} /> : <GatewayMark size={16} />}
              </span>
            </Tooltip>))}
        </Group>
        <Text size="xs" c="dimmed" className="mono" truncate title={a.id}>{a.id}</Text></div></Group>) },
    { key: 'tenant', title: 'Tenant', render: (a) => (a.tenant
      ? <a href={`/tenant/${a.tenant}`} onClick={(e) => { e.preventDefault(); go('tenant', a.tenant!); }}>{a.tenant}</a>
      : <Text size="sm" c="dimmed">Not in a tenant</Text>) },
    { key: 'org', title: 'Organization', render: (a) => (a.org
      ? (a.tenant
        ? <a className="mono" href={`/organization/${a.tenant}/${a.org}`} onClick={(e) => { e.preventDefault(); go('organization', `${a.tenant}/${a.org}`); }}>{a.org}</a>
        : <Text size="sm" className="mono">{a.org}</Text>)
      : <Text size="sm" c="dimmed">None</Text>) },
    { key: 'status', title: 'Status', render: (a) => <StatusBadge tone={tone(a.status)}>{a.status}</StatusBadge> },
    { key: 'last', title: 'Last active', sortable: true, render: (a) => <Stamp iso={a.last_active} /> },
    { key: 'tokens', title: 'Active tokens', value: (a) => a.tokens_active, render: (a) => <span className="tabular">{a.tokens_active ?? '—'}</span> },
  ];
  if (view.error) return <ErrorBlock error={view.error} />;
  if (!ready || !view.data) return <TableSkeleton columns={['avatar', 'text', 'text', 'badge', 'text', 'num']} filters={tenant ? 2 : 3} />;
  return (
    <Stack gap={12}>
      <SourceNotices data={view.data} />
      <ListShell state={{ loading: false, count: all.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
        placeholder="Search agents" onClear={() => { setSources([]); setTenants([]); setStatuses([]); }}
        empty={{ art: 'agents', title: 'No agents yet', description: 'Agents appear once they register.',
          action: console ? <Button variant="default" component="a" href={console} target="_blank" rel="noreferrer" rightSection={<ExternalLink size={14} />}>Open console</Button> : undefined }}
        toolbar={(
          <>
            <Filter label="Source" all="All sources" options={SOURCES} value={sources} onChange={setSources} />
            {!tenant && <Filter label="Tenant" all="All tenants" options={known} value={tenants} onChange={setTenants} />}
            <Filter label="Status" all="All statuses" options={STATUSES} value={statuses} onChange={setStatuses} />
          </>
        )}>
        <DataTable label="Agents" columns={columns} rows={rows} listing={list} rowKey={(a) => a.key} />
      </ListShell>
    </Stack>
  );
}

// One line on how gateway agents reach the identity directory
function identityLine(data?: Data) {
  const ident = data?.sources.identity;
  if (!ident?.configured || ident.sync === 'off' || !ident.message) return null;
  const color = ident.sync === 'synced' ? 'teal' : ident.sync === 'pending' ? 'gray' : ident.sync === 'read-only' ? 'yellow' : 'red';
  return (
    <Group gap={8} align="center" className="identity-line">
      <Badge variant="light" className="badge-status" color={color}>Identity</Badge>
      <Text size="sm" c="dimmed" component="span" lh="20px">{ident.message}</Text>
    </Group>
  );
}

export default function Agents() {
  const view = useApi<Data>('/agents');
  const agents = view.data?.agents ?? [];
  const ready = useSettled(!!(view.data || view.error));
  return (
    <Page title="Agents" description="Agents from identity and every gateway." actions={identityLine(view.data)}>
      {!ready ? <SummarySkeleton count={3} /> : agents.length > 0 && (
        <Summary icon="agents" items={[
          { label: 'Agents', info: 'Every agent, from the identity provider and the gateways.', value: agents.length },
          { label: 'In a tenant', info: 'Agents tied to a tenant by owner, unit or token.', value: agents.filter((a) => a.tenant).length },
          { label: 'Active', info: 'Agents with a token in use or a recent call.', value: agents.filter((a) => a.status === 'active').length },
        ]} />
      )}
      <AgentList view={view} />
    </Page>
  );
}
