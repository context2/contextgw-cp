// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Group, Select, Text } from '@mantine/core';
import { useState } from 'react';
import { useApi } from '../api';
import { type Column, DataTable, EmptyBlock, ErrorBlock, ListShell, Page, Summary, TimeAgo, useGo, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { Orb } from '../ui/Orb';
import { StatusBadge } from '../ui/status';

interface Account {
  id: string; name: string; email: string | null; username: string | null; type: string | null; ou: string | null; org: string | null;
  tenant: string | null; status: string; reason: string | null; last_login: string | null; read_only: boolean;
}
interface Data { configured: boolean; users: Account[] }

const REASONS: Record<string, string> = {
  FAILED_ATTEMPTS: 'Too many failed sign-ins', SUSPENSION_RELEASE_LOCK: 'Locked after a suspension', ADMINISTRATIVE_SUSPENSION: 'Suspended by an administrator',
};
const tone = (s: string) => (s === 'ACTIVE' ? 'success' : s === 'LOCKED' ? 'warning' : 'danger');
const STATUSES = [{ value: 'all', label: 'All statuses' }, { value: 'ACTIVE', label: 'Active' }, { value: 'LOCKED', label: 'Locked' }, { value: 'SUSPENDED', label: 'Suspended' }];

// The accounts in the identity provider, each tied to the tenant and organization whose handle is its unit
export function Accounts({ tenant }: { tenant?: string }) {
  const go = useGo();
  const view = useApi<Data>(tenant ? `/users?tenant=${encodeURIComponent(tenant)}` : '/users');
  const [status, setStatus] = useState('all');
  const [owner, setOwner] = useState('all');
  const rows = (view.data?.users ?? []).filter((u) => (status === 'all' || u.status === status) && (owner === 'all' || u.tenant === owner));
  const list = useListing(rows, {
    search: (u) => [u.name, u.email, u.username, u.tenant, u.org], sorts: { name: (u) => u.name.toLowerCase(), last: (u) => u.last_login ?? '' },
    sort: ['name', 'asc'], pageSize: 25,
  });
  const tenants = [...new Set((view.data?.users ?? []).map((u) => u.tenant).filter((t): t is string => !!t))].sort();
  const columns: Column<Account>[] = [
    { key: 'name', title: 'Account', sortable: true, render: (u) => (
      <Group gap={10} wrap="nowrap"><Orb name={u.name} size={26} /><div><Text size="sm" fw={500}>{u.name}</Text>
        <Text size="xs" c="dimmed">{u.email ?? u.username ?? u.id}</Text></div></Group>) },
    { key: 'tenant', title: 'Tenant', render: (u) => (u.tenant
      ? <a href={`/tenant/${u.tenant}`} onClick={(e) => { e.preventDefault(); go('tenant', u.tenant!); }}>{u.tenant}</a>
      : <Text size="sm" c="dimmed">Not in a tenant</Text>) },
    { key: 'org', title: 'Organization', render: (u) => (u.org ? <span className="mono">{u.org}</span> : <span className="mono" style={{ opacity: 0.6 }}>{u.ou ?? '—'}</span>) },
    { key: 'type', title: 'Type', render: (u) => u.type ?? '—' },
    { key: 'status', title: 'Status', render: (u) => (
      <span title={u.reason ? REASONS[u.reason] ?? u.reason : undefined}><StatusBadge upper tone={tone(u.status)}>{u.status}</StatusBadge></span>) },
    { key: 'last', title: 'Last sign-in', sortable: true, render: (u) => <TimeAgo iso={u.last_login} /> },
  ];
  if (view.error) return <ErrorBlock error={view.error} />;
  if (!view.data) return <Loading compact />;
  if (!view.data.configured) {
    return <EmptyBlock art="users" title="No identity provider is connected"
      description="Set CP_IDP_URL, CP_IDP_CLIENT_ID and CP_IDP_CLIENT_SECRET to list the accounts in ThunderID." />;
  }
  return (
    <>
      {!tenant && (
        <Summary perRow={3} items={[
          { label: 'Accounts', info: 'Every account in the identity provider.', value: view.data.users.length },
          { label: 'In a tenant', info: 'Accounts whose organization unit is a tenant or organization here.', value: view.data.users.filter((u) => u.tenant).length },
          { label: 'Locked or suspended', info: 'Accounts that cannot sign in.', value: view.data.users.filter((u) => u.status !== 'ACTIVE').length },
        ]} />
      )}
      <ListShell state={{ loading: false, count: view.data.users.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
        placeholder="Search accounts" empty={{ art: 'users', title: 'No accounts yet', description: 'Accounts appear once people are added in the identity provider.' }}
        toolbar={(
          <>
            {!tenant && <Select aria-label="Tenant" w={190} value={owner} onChange={(v) => v && setOwner(v)}
              data={[{ value: 'all', label: 'All tenants' }, ...tenants.map((t) => ({ value: t, label: t }))]} />}
            <Select aria-label="Status" w={170} value={status} onChange={(v) => v && setStatus(v)} data={STATUSES} />
          </>
        )}>
        <DataTable label="Accounts" columns={columns} rows={rows} listing={list} rowKey={(u) => u.id} />
      </ListShell>
    </>
  );
}

export default function Users() {
  return (
    <Page title="Users" description="The accounts of every tenant, from the identity provider. An account belongs to the tenant or organization whose handle is its unit.">
      <Accounts />
    </Page>
  );
}
