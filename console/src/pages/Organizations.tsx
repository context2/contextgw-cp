// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { useState } from 'react';
import { type Org, useApi } from '../api';
import { type Column, DataTable, ErrorBlock, ListShell, Page, Summary, useGo, useListing } from '../ui';
import { Filter } from '../ui/Filter';
import { Button, Group, Text } from '../ui/kit';
import { SummarySkeleton, TableSkeleton, useSettled } from '../ui/Loading';
import { NameAvatar } from '../ui/NameAvatar';
import { Warn } from '../ui/status';
import { NOT_SYNCED } from '../errors';
import { statusOf } from './shared';

// Every organization on every gateway, each under the tenant that owns it
export default function Organizations() {
  const go = useGo();
  const view = useApi<{ orgs: Org[] }>('/orgs');
  const [plans, setPlans] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  const all = view.data?.orgs ?? [];
  const rows = all.filter((o) => (!plans.length || plans.includes(o.plan_name)) && (!statuses.length || statuses.includes(o.status)));
  const list = useListing(rows, {
    search: (o) => [o.name, o.org_id, o.tenant, o.tenant_name, o.gateway],
    sorts: { name: (o) => o.name.toLowerCase(), tenant: (o) => (o.tenant_name ?? o.tenant).toLowerCase(), plan: (o) => o.plan_name },
    sort: ['name', 'asc'], pageSize: 25,
  });
  const columns: Column<Org>[] = [
    { key: 'name', title: 'Organization', sortable: true, render: (o) => (
      <Group gap={12} wrap="nowrap"><NameAvatar name={o.org_id ?? o.name} kind="org" size={32} />
        <div><Text size="sm" fw={500}>{o.name}</Text><Text size="xs" c="dimmed" className="mono">{o.org_id}</Text></div></Group>) },
    { key: 'tenant', title: 'Tenant', sortable: true, render: (o) => o.tenant_name ?? o.tenant },
    { key: 'plan', title: 'Plan', sortable: true, render: (o) => o.plan_name },
    { key: 'gateway', title: 'Gateway', render: (o) => o.gateway },
    { key: 'status', title: 'Status', render: (o) => (
      <Group gap={6} wrap="nowrap">{statusOf(o.status)}{!o.synced && <Warn label={`Not synced. ${o.error ?? NOT_SYNCED}`} />}</Group>) },
  ];
  const ready = useSettled(!!(view.data || view.error));
  const planNames = [...new Set(all.map((o) => o.plan_name))].sort();
  return (
    <Page title="Organizations" description="Every organization on every gateway, by tenant.">
      {view.error ? <ErrorBlock error={view.error} onRetry={view.reload} /> : !ready || !view.data ? <><SummarySkeleton /><TableSkeleton columns={['avatar', 'text', 'text', 'text', 'badge']} filters={2} /></> : (
        <>
          {all.length > 0 && (
            <Summary icon="organizations" items={[
              { label: 'Organizations', info: 'Every organization on every gateway.', value: all.length },
              { label: 'Tenants', info: 'Tenants that own at least one organization.', value: new Set(all.map((o) => o.tenant)).size },
              { label: 'Suspended', info: 'Organizations that refuse every call.', value: all.filter((o) => o.status !== 'active').length },
              { label: 'Out of sync', info: 'Organizations whose last push to a gateway failed.', value: all.filter((o) => !o.synced).length },
            ]} />
          )}
          <ListShell state={{ loading: false, count: all.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
            placeholder="Search organizations" onClear={() => { setPlans([]); setStatuses([]); }}
            empty={{ art: 'orgs', title: 'No organizations yet', description: 'Each tenant brings its own.', action: <Button variant="default" onClick={() => go('tenants')}>Open tenants</Button> }}
            toolbar={(
              <>
                <Filter label="Plan" all="All plans" options={planNames} value={plans} onChange={setPlans} />
                <Filter label="Status" all="All statuses" options={[{ value: 'active', label: 'Active' }, { value: 'suspended', label: 'Suspended' }]} value={statuses} onChange={setStatuses} />
              </>
            )}>
            <DataTable label="Organizations" columns={columns} rows={rows} listing={list} rowKey={(o) => `${o.gateway}:${o.org_id}`}
              onRowClick={(o) => go('organization', `${o.tenant}/${o.org_id}`)} />
          </ListShell>
        </>
      )}
    </Page>
  );
}
