// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, Select, Text } from '@mantine/core';
import { useState } from 'react';
import { useApi } from '../api';
import {
  type Column, DataTable, EmptyBlock, ErrorBlock, ListShell, Page, Stamp, Summary, useGo, useListing,
} from '../ui';
import { TableLoading } from '../ui/Loading';
import { Orb } from '../ui/Orb';
import { StatusBadge } from '../ui/status';

interface Account {
  id: string; name: string; email: string | null; username: string | null; type: string | null; ou: string | null; org: string | null;
  tenant: string | null; status: string; reason: string | null; last_login: string | null; read_only: boolean; owner?: boolean;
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
  // The organization sits under the tenant, so the table needs no column of its own for it
  const org = (u: Account) => (u.org || u.ou
    ? <Text size="xs" c="dimmed" className="mono" style={{ opacity: u.org ? 1 : 0.6 }}>{u.org ?? u.ou}</Text> : null);
  const columns: Column<Account>[] = [
    { key: 'name', title: 'Account', sortable: true, render: (u) => (
      <Group gap={10} wrap="nowrap"><Orb name={u.name} size={26} /><div><Text size="sm" fw={500}>{u.name}</Text>
        <Text size="xs" c="dimmed">{u.email ?? u.username ?? u.id}</Text></div></Group>) },
    { key: 'tenant', title: 'Tenant', render: (u) => (u.tenant
      ? <><a href={`/tenant/${u.tenant}`} onClick={(e) => { e.preventDefault(); go('tenant', u.tenant!); }}>{u.tenant}</a>
        {u.owner && <Text size="xs" c="dimmed">Owner</Text>}{org(u)}</>
      : <><Text size="sm" c="dimmed">Not in a tenant</Text>{org(u)}</>) },
    { key: 'type', title: 'Type', render: (u) => u.type ?? '—' },
    { key: 'status', title: 'Status', render: (u) => (
      <span title={u.reason ? REASONS[u.reason] ?? u.reason : undefined}>
        <StatusBadge tone={tone(u.status)}>{u.status}</StatusBadge>
      </span>) },
    { key: 'last', title: 'Last sign-in', sortable: true, render: (u) => <Stamp iso={u.last_login} /> },
  ];
  if (view.error) return <ErrorBlock error={view.error} />;
  if (!view.data) return <TableLoading />;
  if (!view.data.configured) {
    return <EmptyBlock art="users" title="Identity not connected" description="Set the ThunderID client first."
      action={<Button variant="default" component="a" href="https://github.com/context2/contextgw-cp#identity" target="_blank" rel="noreferrer">Read setup guide</Button>} />;
  }
  return (
    <>
      {!tenant && (
        <Summary perRow={3} items={[
          { label: 'Accounts', info: 'Every account in the identity provider.', value: view.data.users.length },
          { label: 'In a tenant', info: 'Accounts that own a tenant, or whose unit is one of its organizations.', value: view.data.users.filter((u) => u.tenant).length },
          { label: 'Locked or suspended', info: 'Accounts that cannot sign in.', value: view.data.users.filter((u) => u.status !== 'ACTIVE').length },
        ]} />
      )}
      <ListShell state={{ loading: false, count: view.data.users.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
        placeholder="Search accounts" empty={{ art: 'users', title: 'No accounts yet', description: 'Accounts appear after sign-up.',
          action: <Button variant="default" component="a" href="/signup" target="_blank">Open sign-up page</Button> }}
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
    <Page title="Users" description="Accounts of every tenant.">
      <Accounts />
    </Page>
  );
}
