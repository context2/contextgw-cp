// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, Select, TextInput } from '@mantine/core';
import { useState } from 'react';
import { type Catalog, type Overview, type TenantRow, api, useApi } from '../api';
import { Plus } from '../icons';
import { type Column, DataTable, ErrorBlock, FormGrid, ListShell, Page, Section, notify, useGo, useListing } from '../ui';
import { TableLoading } from '../ui/Loading';
import { StatusBadge } from '../ui/status';
import { Gauge, HANDLE, num, statusOf } from './shared';

function Create() {
  const go = useGo();
  const gateways = useApi<Overview>('/overview');
  const catalog = useApi<Catalog>('/catalog');
  const [draft, setDraft] = useState({ tenant_id: '', name: '', email: '', gateway: null as string | null, plan_id: 'basic' });
  const [busy, setBusy] = useState(false);
  const gatewayIds = (gateways.data?.gateways ?? []).map((g) => ({ value: g.gateway_id, label: g.name }));
  const plans = Object.entries(catalog.data?.plans ?? {}).map(([value, p]) => ({ value, label: p.name }));
  const gateway = draft.gateway ?? gatewayIds[0]?.value ?? null;
  const create = async () => {
    setBusy(true);
    if (await notify(api('/tenants', 'POST', { ...draft, gateway, email: draft.email.trim() || undefined }), `Created ${draft.name}`)) go('tenant', draft.tenant_id);
    setBusy(false);
  };
  return (
    <Page title="New tenant" crumbs={[{ label: 'Tenants', to: ['tenants'] }, { label: 'New' }]}
      description="A customer with its own organizations.">
      <div className="split-form">
        <Section split title="Tenant" description="Who the customer is.">
          <FormGrid>
            <TextInput label="Handle" description="Lowercase letters, digits and hyphens." value={draft.tenant_id}
              error={draft.tenant_id && !HANDLE.test(draft.tenant_id) ? 'Not a valid handle' : undefined}
              onChange={(e) => setDraft({ ...draft, tenant_id: e.currentTarget.value })} data-autofocus />
            <TextInput label="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })} />
            <TextInput label="Contact email" description="Invoices and account notices go here. Optional." value={draft.email}
              error={draft.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(draft.email) ? 'Not an email address' : undefined}
              onChange={(e) => setDraft({ ...draft, email: e.currentTarget.value })} />
          </FormGrid>
        </Section>
        <Section split title="Placement and plan" description="Its gateway and its first organization’s plan.">
          <FormGrid>
            <Select label="Gateway" data={gatewayIds} value={gateway} onChange={(v) => setDraft({ ...draft, gateway: v })} />
            <Select label="First organization plan" data={plans} value={draft.plan_id} onChange={(v) => v && setDraft({ ...draft, plan_id: v })} />
          </FormGrid>
        </Section>
      </div>
      <Group justify="flex-end" gap={8}>
        <Button variant="default" onClick={() => go('tenants')}>Cancel</Button>
        <Button loading={busy} disabled={!HANDLE.test(draft.tenant_id) || !draft.name.trim() || !gateway} onClick={create}>Create tenant</Button>
      </Group>
    </Page>
  );
}

export default function Tenants({ id }: { id?: string }) {
  const go = useGo();
  const view = useApi<{ tenants: TenantRow[]; incomplete: number }>('/tenants');
  const rows = view.data?.tenants ?? [];
  const list = useListing(rows, {
    search: (t) => [t.name, t.tenant_id, t.gateway, t.email, t.plans],
    sorts: { name: (t) => t.name.toLowerCase(), orgs: (t) => t.orgs, month: (t) => t.usage_month.searches ?? 0 }, sort: ['name', 'asc'],
  });
  const columns: Column<TenantRow>[] = [
    { key: 'name', title: 'Tenant', sortable: true, render: (t) => (<><b>{t.name}</b><div className="mono" style={{ opacity: 0.7 }}>{t.tenant_id}</div></>) },
    { key: 'owner', title: 'Owner', render: (t) => t.email ?? <span style={{ opacity: 0.6 }}>No contact</span> },
    { key: 'source', title: 'Source', render: (t) => (t.origin === 'gateway' ? 'Signed up' : 'Created here') },
    { key: 'gateway', title: 'Gateway', render: (t) => t.gateway },
    { key: 'plans', title: 'Plans', render: (t) => <span style={{ whiteSpace: 'nowrap' }}>{t.plans || '—'}</span> },
    { key: 'orgs', title: 'Organizations', sortable: true, render: (t) => <Gauge used={t.orgs} cap={t.orgs_cap} of /> },
    { key: 'month', title: 'This month', sortable: true, align: 'right', render: (t) => <span className="tabular">{num(t.usage_month.searches)}</span> },
    { key: 'status', title: 'Status', render: (t) => statusOf(t.status) },
    { key: 'sync', title: 'Sync', render: (t) => <StatusBadge tone={t.synced ? 'success' : 'danger'}>{t.synced ? 'Synced' : 'Error'}</StatusBadge> },
  ];
  if (id === 'new') return <Create />;
  return (
    <Page title="Tenants" description="Customers and their organizations."
      actions={<Button leftSection={<Plus size={14} />} onClick={() => go('tenants', 'new')}>New tenant</Button>}>
      {view.error ? <ErrorBlock error={view.error} /> : !view.data ? <TableLoading /> : (
        <ListShell state={{ loading: false, count: rows.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
          placeholder="Search tenants" empty={{ art: 'users', title: 'No tenants yet', description: 'They appear when people sign up.',
            action: <Button leftSection={<Plus size={14} />} onClick={() => go('tenants', 'new')}>New tenant</Button> }}>
          <DataTable label="Tenants" columns={columns} rows={rows} listing={list} rowKey={(t) => t.tenant_id} onRowClick={(t) => go('tenant', t.tenant_id)} />
        </ListShell>
      )}
    </Page>
  );
}
