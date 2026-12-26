// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, Select, Text } from '../ui/kit';
import { useState } from 'react';
import { useApi } from '../api';
import {
  type Column, DataTable, EmptyBlock, ErrorBlock, ListShell, Page, Summary, useGo, useListing,
} from '../ui';
import { SummarySkeleton, TableSkeleton, useSettled } from '../ui/Loading';
import { NameAvatar } from '../ui/NameAvatar';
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
    search: (u) => [u.name, u.email, u.username, u.tenant, u.org], sorts: { name: (u) => u.name.toLowerCase() },
    sort: ['name', 'asc'], pageSize: 25,
  });
  const ready = useSettled(!!(view.data || view.error));
  const tenants = [...new Set((view.data?.users ?? []).map((u) => u.tenant).filter((t): t is string => !!t))].sort();
  // The organization sits under the tenant, so the table needs no column of its own for it
  const columns: Column<Account>[] = [
    { key: 'name', title: 'User', sortable: true, render: (u) => (
      <Group gap={12} wrap="nowrap"><NameAvatar name={u.email ?? u.name} size={32} /><div><Text size="sm" fw={500}>{u.name}</Text>
        <Text size="xs" c="dimmed">{u.email ?? u.username ?? u.id}</Text></div></Group>) },
    { key: 'tenant', title: 'Tenant', render: (u) => (u.tenant
      ? <div><a href={`/tenant/${u.tenant}`} onClick={(e) => { e.preventDefault(); go('tenant', u.tenant!); }}>{u.tenant}</a>
        {u.owner && <Text size="xs" c="dimmed">Owner</Text>}</div>
      : <Text size="sm" c="dimmed">Not in a tenant</Text>) },
    { key: 'org', title: 'Organization', render: (u) => (u.org || u.ou
      ? <Text size="sm" className="mono" style={{ opacity: u.org ? 1 : 0.6 }}>{u.org ?? u.ou}</Text> : <Text size="sm" c="dimmed">None</Text>) },
    { key: 'type', title: 'Type', value: (u) => u.type, render: (u) => u.type },
    { key: 'status', title: 'Status', render: (u) => (
      <span title={u.reason ? REASONS[u.reason] ?? u.reason : undefined}>
        <StatusBadge tone={tone(u.status)}>{u.status}</StatusBadge>
      </span>) },
  ];
  if (view.error) return <ErrorBlock error={view.error} onRetry={view.reload} />;
  if (!ready || !view.data) {
    return <>{!tenant && <SummarySkeleton count={3} />}<TableSkeleton columns={['avatar', 'text', 'text', 'text', 'badge']} filters={tenant ? 1 : 2} /></>;
  }
  if (!view.data.configured) {
    return <EmptyBlock art="users" title="Identity not connected" description="Set the identity client first."
      action={<Button variant="default" component="a" href="https://github.com/context2/contextgw-cp#identity" target="_blank" rel="noreferrer">Read setup guide</Button>} />;
  }
  return (
    <>
      {!tenant && (
        <Summary icon="users" items={[
          { label: 'Users', info: 'Every user in the identity directory.', value: view.data.users.length },
          { label: 'In a tenant', info: 'Users who own a tenant, or belong to one of its organizations.', value: view.data.users.filter((u) => u.tenant).length },
          { label: 'Locked or suspended', info: 'Users who cannot sign in.', value: view.data.users.filter((u) => u.status !== 'ACTIVE').length },
        ]} />
      )}
      <ListShell state={{ loading: false, count: view.data.users.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
        placeholder="Search users" empty={{ art: 'users', title: 'No users yet', description: 'Users appear after sign-up.',
          action: <Button variant="default" component="a" href="/signup" target="_blank">Open sign-up page</Button> }}
        toolbar={(
          <>
            {!tenant && <Select aria-label="Tenant" w={190} value={owner} onChange={(v) => v && setOwner(v)}
              data={[{ value: 'all', label: 'All tenants' }, ...tenants.map((t) => ({ value: t, label: t }))]} />}
            <Select aria-label="Status" w={170} value={status} onChange={(v) => v && setStatus(v)} data={STATUSES} />
          </>
        )}>
        <DataTable label="Users" columns={columns} rows={rows} listing={list} rowKey={(u) => u.id} />
      </ListShell>
    </>
  );
}

export default function Users() {
  return (
    <Page title="Users" description="People of every tenant, from the identity directory.">
      <Accounts />
    </Page>
  );
}
