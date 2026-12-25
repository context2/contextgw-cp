// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { useState } from 'react';
import { type Catalog, type Overview, type TenantRow, api, useApi } from '../api';
import { Plus } from '../icons';
import { type Column, DataTable, ErrorBlock, ListShell, Page, Section, Summary, useGo, useListing, useSaving } from '../ui';
import { Row, Rows } from '../ui/FormRows';
import { Button, Group, Select, Text, TextInput } from '../ui/kit';
import { TableLoading } from '../ui/Loading';
import { Warn } from '../ui/status';
import { Amount } from '../ui/Stat';
import { HANDLE, statusOf } from './shared';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function Create() {
  const go = useGo();
  const gateways = useApi<Overview>('/overview');
  const catalog = useApi<Catalog>('/catalog');
  const [draft, setDraft] = useState({ tenant_id: '', name: '', email: '', gateway: null as string | null, plan_id: 'basic' });
  const [saving, save] = useSaving();
  const gatewayIds = (gateways.data?.gateways ?? []).map((g) => ({ value: g.gateway_id, label: g.name }));
  const plans = Object.entries(catalog.data?.plans ?? {}).map(([value, p]) => ({ value, label: p.name }));
  const gateway = draft.gateway ?? gatewayIds[0]?.value ?? null;
  const ready = HANDLE.test(draft.tenant_id) && !!draft.name.trim() && !!gateway && (!draft.email || EMAIL.test(draft.email));
  const create = async () => {
    const done = await save(() => api('/tenants', 'POST', { ...draft, gateway, email: draft.email.trim() || undefined }), `Created ${draft.name}`);
    if (done) go('tenant', draft.tenant_id);
  };
  return (
    <Page title="New tenant" crumbs={[{ label: 'Tenants', to: ['tenants'] }, { label: 'New tenant' }]}
      description="A customer with its own organizations." create saveLabel="Create tenant" onSave={create}
      onDiscard={() => go('tenants')} saving={saving} saveReady={ready}>
      <Section title="Tenant" description="Who the customer is.">
        <Rows>
          <Row label="Handle" description="Lowercase letters, digits and hyphens." htmlFor="t-handle" required>
            <TextInput id="t-handle" aria-label="Handle" value={draft.tenant_id} autoFocus
              error={draft.tenant_id && !HANDLE.test(draft.tenant_id) ? 'Not a valid handle' : undefined}
              onChange={(e) => setDraft({ ...draft, tenant_id: e.currentTarget.value })} />
          </Row>
          <Row label="Name" htmlFor="t-name" required>
            <TextInput id="t-name" aria-label="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })} />
          </Row>
          <Row label="Contact email" description="Invoices and account notices go here." htmlFor="t-email">
            <TextInput id="t-email" aria-label="Contact email" value={draft.email} placeholder="Optional"
              error={draft.email && !EMAIL.test(draft.email) ? 'Not an email address' : undefined}
              onChange={(e) => setDraft({ ...draft, email: e.currentTarget.value })} />
          </Row>
        </Rows>
      </Section>
      <Section title="Placement and plan" description="Its gateway and its first organization’s plan.">
        <Rows>
          <Row label="Gateway" description="Where its organizations live.">
            <Select aria-label="Gateway" data={gatewayIds} value={gateway} onChange={(v) => setDraft({ ...draft, gateway: v })} />
          </Row>
          <Row label="First organization plan" description="Each organization has its own plan.">
            <Select aria-label="First organization plan" data={plans} value={draft.plan_id} onChange={(v) => v && setDraft({ ...draft, plan_id: v })} />
          </Row>
        </Rows>
      </Section>
    </Page>
  );
}

export default function Tenants({ id }: { id?: string }) {
  const go = useGo();
  const view = useApi<{ tenants: TenantRow[]; incomplete: number }>('/tenants');
  const rows = view.data?.tenants ?? [];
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
        {statusOf(t.status)}{!t.synced && <Warn label="Not synced: the last push to its gateway failed." />}
      </Group>) },
  ];
  if (id === 'new') return <Create />;
  const add = <Button leftSection={<Plus size={16} />} onClick={() => go('tenants', 'new')}>New tenant</Button>;
  return (
    <Page title="Tenants" description="Customers and the organizations they own." actions={rows.length > 0 && add}>
      {view.error ? <ErrorBlock error={view.error} /> : !view.data ? <TableLoading /> : (
        <>
          {rows.length > 0 && (
            <Summary items={[
              { label: 'Tenants', info: 'Every customer account.', value: rows.length },
              { label: 'Organizations', info: 'Organizations across every tenant.', value: rows.reduce((n, t) => n + t.orgs, 0) },
              { label: 'Suspended', info: 'Tenants whose organizations refuse calls.', value: rows.filter((t) => t.status !== 'active').length },
              { label: 'Out of sync', info: 'Tenants whose last push to a gateway failed.', value: rows.filter((t) => !t.synced).length },
            ]} />
          )}
          <ListShell state={{ loading: false, count: rows.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
            placeholder="Search tenants" empty={{ art: 'tenants', title: 'No tenants yet', description: 'They appear when people sign up.', action: add }}>
            <DataTable label="Tenants" columns={columns} rows={rows} listing={list} rowKey={(t) => t.tenant_id} onRowClick={(t) => go('tenant', t.tenant_id)} />
          </ListShell>
        </>
      )}
    </Page>
  );
}
