// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Anchor, Text } from '@mantine/core';
import { useApi } from '../api';
import { type Column, DataTable, ErrorBlock, ListShell, Page, Section, Summary, useGo, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { StatusBadge } from '../ui/status';
import { money, num, statusOf } from './shared';

interface Row {
  tenant_id: string; name: string; plan: string; status: string; base: number; usage: Record<string, number>; total: number;
  email: string | null; origin: string; orgs: number;
  invoice: { id: string; status: string; url: string | null } | null; lines: { description: string; amount: number }[];
}
interface Data { month: string; invoices: Row[]; stripe: boolean; total: number }

const invoiced = (r: Row) => (r.invoice ? <StatusBadge tone="success">Invoiced</StatusBadge> : <StatusBadge tone="neutral">Not invoiced</StatusBadge>);

function Tenant({ id }: { id: string }) {
  const view = useApi<Data>('/billing');
  const d = view.data;
  const row = d?.invoices.find((r) => r.tenant_id === id);
  const usage: [string, string][] = [['requests', 'Requests'], ['searches', 'Searches'], ['reads', 'Reads'], ['writes', 'Writes'], ['errors', 'Errors']];
  const lines: Column<Row['lines'][number]>[] = [
    { key: 'description', title: 'Line', render: (l) => l.description },
    { key: 'amount', title: 'Amount', align: 'right', render: (l) => <span className="tabular">{money(l.amount)}</span> },
  ];
  const counts: Column<{ key: string; label: string; n: number }>[] = [
    { key: 'label', title: 'Counted this month', render: (u) => u.label },
    { key: 'n', title: 'Total', align: 'right', render: (u) => <span className="tabular">{num(u.n)}</span> },
  ];
  return (
    <Page title={row?.name ?? ''} crumbs={[{ label: 'Billing', to: ['billing'] }, { label: row?.name ?? '' }]}
      description={d ? `Invoice preview for ${d.month}.` : undefined}>
      {view.error ? <ErrorBlock error={view.error} /> : !d ? <Loading compact /> : !row ? <ErrorBlock error={`There is no tenant called ${id}.`} /> : (
        <>
          <Summary perRow={3} items={[
            { label: 'Plan', info: 'The tenant’s plan.', value: row.plan },
            { label: 'Status', info: 'A suspended tenant is not invoiced.', value: statusOf(row.status) },
            { label: 'Organizations', info: 'Its organizations; their usage is billed here.', value: row.orgs },
            { label: 'Contact', info: 'Where the invoice goes.', value: row.email ?? 'No billing contact' },
            { label: 'Total', info: 'Plan price plus priced usage for the month.', value: row.total ? money(row.total) : `${money(0)}, Free` },
          ]} />
          <Section title="Invoice lines"><DataTable label="Invoice lines" columns={lines} rows={row.lines} rowKey={(l) => l.description} /></Section>
          <Section title="Usage"><DataTable label="Usage" columns={counts} rows={usage.map(([key, label]) => ({ key, label, n: row.usage[key] ?? 0 }))} rowKey={(u) => u.key} /></Section>
          <Section title="Invoice">
            {row.invoice ? (
              <Text size="sm">{invoiced(row)} {row.invoice.url ? <Anchor href={row.invoice.url} target="_blank" rel="noreferrer">Open the invoice</Anchor> : row.invoice.id}</Text>
            ) : <Text size="sm" c="dimmed">No invoice has been created for {d.month}.</Text>}
          </Section>
        </>
      )}
    </Page>
  );
}

export default function Billing({ id }: { id?: string }) {
  const go = useGo();
  const view = useApi<Data>('/billing');
  const d = view.data;
  const rows = d?.invoices ?? [];
  const list = useListing(rows, { search: (r) => [r.name, r.tenant_id, r.plan], sorts: { name: (r) => r.name.toLowerCase(), total: (r) => r.total }, sort: ['name', 'asc'] });
  if (id) return <Tenant id={id} />;
  const columns: Column<Row>[] = [
    { key: 'name', title: 'Tenant', sortable: true, render: (r) => (<><Text size="sm" fw={500}>{r.name}</Text><Text size="xs" c="dimmed" className="mono">{r.tenant_id}</Text></>) },
    { key: 'contact', title: 'Contact', render: (r) => r.email ?? <Text size="sm" c="dimmed">No billing contact</Text> },
    { key: 'plan', title: 'Plan', render: (r) => r.plan },
    { key: 'orgs', title: 'Organizations', align: 'right', render: (r) => <span className="tabular">{r.orgs}</span> },
    { key: 'status', title: 'Status', render: (r) => statusOf(r.status) },
    { key: 'base', title: 'Plan price', align: 'right', render: (r) => <span className="tabular">{money(r.base)}</span> },
    { key: 'searches', title: 'Searches', align: 'right', render: (r) => <span className="tabular">{num(r.usage.searches)}</span> },
    { key: 'total', title: 'Total', sortable: true, align: 'right', render: (r) => <b className="tabular">{r.total || r.base ? money(r.total) : 'Free'}</b> },
    { key: 'invoice', title: 'Invoice', render: invoiced },
  ];
  return (
    <Page title="Billing" description={d ? `Invoice preview for ${d.month}.` : undefined}>
      {view.error ? <ErrorBlock error={view.error} /> : !d ? <Loading compact /> : (
        <>
          <Summary perRow={3} items={[
            { label: 'Expected this month', info: 'Plan prices and priced usage of every active tenant.', value: money(d.total) },
            { label: 'Tenants', info: 'Tenants that can be invoiced.', value: d.invoices.length },
            { label: 'Invoiced', info: 'Tenants with an invoice for this month.', value: d.invoices.filter((r) => r.invoice).length },
          ]} />
          <ListShell state={{ loading: false, count: rows.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
            placeholder="Search tenants" empty={{ art: 'users', title: 'No tenants yet', description: 'Tenants appear here once they are created.' }}>
            <DataTable label="Tenants" columns={columns} rows={rows} listing={list} rowKey={(r) => r.tenant_id} onRowClick={(r) => go('billing', r.tenant_id)} />
          </ListShell>
        </>
      )}
    </Page>
  );
}
