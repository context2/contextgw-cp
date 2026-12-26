// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { type TenantRow, useApi } from '../api';
import { type Column, DataTable, ErrorBlock, ListShell, Page, Summary, useGo, useListing } from '../ui';
import { Button, Group, Text } from '../ui/kit';
import { SummarySkeleton, TableSkeleton, useSettled } from '../ui/Loading';
import { Warn } from '../ui/status';
import { Amount } from '../ui/Stat';
import { NOT_SYNCED } from '../errors';
import { statusOf } from './shared';

export default function Tenants() {
  const go = useGo();
  const view = useApi<{ tenants: TenantRow[]; incomplete: number }>('/tenants');
  const rows = view.data?.tenants ?? [];
  const ready = useSettled(!!(view.data || view.error));
  const list = useListing(rows, {
    search: (t) => [t.name, t.tenant_id, t.gateway, t.email, t.plans],
    sorts: { name: (t) => t.name.toLowerCase(), orgs: (t) => t.orgs, status: (t) => t.status }, sort: ['name', 'asc'],
  });
  const columns: Column<TenantRow>[] = [
    { key: 'name', title: 'Tenant', sortable: true, render: (t) => (<div><Text size="sm" fw={500}>{t.name}</Text><Text size="xs" c="dimmed" className="mono">{t.tenant_id}</Text></div>) },
    { key: 'owner', title: 'Owner', value: (t) => t.email, render: (t) => t.email ?? <Text size="sm" c="dimmed" component="span">No contact</Text> },
    { key: 'orgs', title: 'Organizations', sortable: true, render: (t) => <Amount used={t.orgs} cap={t.orgs_cap} /> },
    { key: 'status', title: 'Status', sortable: true, render: (t) => (
      <Group gap={6} wrap="nowrap">
        {statusOf(t.status)}{!t.synced && <Warn label={`Not synced. ${NOT_SYNCED}`} />}
      </Group>) },
  ];
  return (
    <Page title="Tenants" description="Customers and the organizations they own.">
      {view.error ? <ErrorBlock error={view.error} onRetry={view.reload} /> : !ready || !view.data ? <><SummarySkeleton /><TableSkeleton columns={['two', 'text', 'num', 'badge']} /></> : (
        <>
          {rows.length > 0 && (
            <Summary icon="tenants" items={[
              { label: 'Tenants', info: 'Every customer account.', value: rows.length },
              { label: 'Organizations', info: 'Organizations across every tenant.', value: rows.reduce((n, t) => n + t.orgs, 0) },
              { label: 'Suspended', info: 'Tenants whose organizations refuse calls.', value: rows.filter((t) => t.status !== 'active').length },
              { label: 'Out of sync', info: 'Tenants whose last push to a gateway failed.', value: rows.filter((t) => !t.synced).length },
            ]} />
          )}
          <ListShell state={{ loading: false, count: rows.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
            placeholder="Search tenants" empty={{ art: 'tenants', title: 'No tenants yet', description: 'They appear when people sign up.',
              action: <Button variant="default" component="a" href="/signup" target="_blank">Open sign-up page</Button> }}>
            <DataTable label="Tenants" columns={columns} rows={rows} listing={list} rowKey={(t) => t.tenant_id} onRowClick={(t) => go('tenant', t.tenant_id)} />
          </ListShell>
        </>
      )}
    </Page>
  );
}
