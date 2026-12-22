// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, Select, TextInput } from '@mantine/core';
import { useState } from 'react';
import { type Catalog, type Overview, api, useApi } from '../api';
import { Plus } from '../icons';
import { type Column, DataTable, ErrorBlock, FormGrid, ListShell, Page, Section, notify, useGo, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { StatusBadge } from '../ui/status';
import { HANDLE, statusOf } from './shared';

interface TenantRow { tenant_id: string; name: string; gateway: string; orgs: number; status: string; plan_name: string; synced: boolean }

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
      description="A tenant is a customer. Creating one makes its top-level organization on the gateway you choose.">
      <div className="split-form">
        <Section split title="Tenant" description="Who the customer is.">
          <FormGrid>
            <TextInput label="Handle" description="Lower case letters, digits and hyphens. It names the tenant everywhere." value={draft.tenant_id}
              error={draft.tenant_id && !HANDLE.test(draft.tenant_id) ? 'Not a valid handle' : undefined}
              onChange={(e) => setDraft({ ...draft, tenant_id: e.currentTarget.value })} data-autofocus />
            <TextInput label="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })} />
            <TextInput label="Contact email" description="Invoices and account notices go here. Optional." value={draft.email}
              error={draft.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(draft.email) ? 'Not an email address' : undefined}
              onChange={(e) => setDraft({ ...draft, email: e.currentTarget.value })} />
          </FormGrid>
        </Section>
        <Section split title="Placement and plan" description="Where it runs and what it may use.">
          <FormGrid>
            <Select label="Gateway" data={gatewayIds} value={gateway} onChange={(v) => setDraft({ ...draft, gateway: v })} />
            <Select label="Plan" data={plans} value={draft.plan_id} onChange={(v) => v && setDraft({ ...draft, plan_id: v })} />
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
  const view = useApi<{ tenants: TenantRow[] }>('/tenants');
  const rows = view.data?.tenants ?? [];
  const list = useListing(rows, { search: (t) => [t.name, t.tenant_id, t.gateway], sorts: { name: (t) => t.name.toLowerCase(), orgs: (t) => t.orgs }, sort: ['name', 'asc'] });
  const columns: Column<TenantRow>[] = [
    { key: 'name', title: 'Tenant', sortable: true, render: (t) => (<><b>{t.name}</b><div className="mono" style={{ opacity: 0.7 }}>{t.tenant_id}</div></>) },
    { key: 'gateway', title: 'Gateway', render: (t) => t.gateway },
    { key: 'plan', title: 'Plan', render: (t) => t.plan_name },
    { key: 'orgs', title: 'Organizations', sortable: true, align: 'right', render: (t) => <span className="tabular">{t.orgs}</span> },
    { key: 'status', title: 'Status', render: (t) => statusOf(t.status) },
    { key: 'sync', title: 'Sync', render: (t) => <StatusBadge tone={t.synced ? 'success' : 'danger'}>{t.synced ? 'Synced' : 'Error'}</StatusBadge> },
  ];
  if (id === 'new') return <Create />;
  return (
    <Page title="Tenants" description="A tenant is a customer. Its organizations live under it on one gateway."
      actions={<Button leftSection={<Plus size={14} />} onClick={() => go('tenants', 'new')}>New tenant</Button>}>
      {view.error ? <ErrorBlock error={view.error} /> : view.loading && !view.data ? <Loading compact /> : (
        <ListShell state={{ loading: false, count: rows.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
          placeholder="Search tenants" empty={{ art: 'users', title: 'No tenants yet', description: 'Create the first customer.' }}>
          <DataTable label="Tenants" columns={columns} rows={rows} listing={list} rowKey={(t) => t.tenant_id} onRowClick={(t) => go('tenant', t.tenant_id)} />
        </ListShell>
      )}
    </Page>
  );
}
