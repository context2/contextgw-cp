// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Anchor, Button, Text } from '@mantine/core';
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

interface OrgRow {
  key: string; org_id: string; name: string; tenant: string; main: boolean; plan_id: string; plan: string; price: number;
  status: string; billing: { status: string | null; renews_at: string | null; cancel_at: string | null };
  subscription: { id: string; status: string | null } | null; manual_invoice: Row['invoice'];
}

const subscription = (o: OrgRow) => {
  const s = o.billing.status ?? 'none';
  if (s === 'none') return o.manual_invoice ? <StatusBadge tone="neutral">Manual</StatusBadge> : <Text size="sm" c="dimmed">None</Text>;
  return <StatusBadge tone={s === 'active' || s === 'trialing' ? 'success' : s === 'past_due' ? 'warning' : 'danger'} upper>{s.replace('_', ' ')}</StatusBadge>;
};

export default function Billing({ id }: { id?: string }) {
  const go = useGo();
  const view = useApi<Data & { orgs: OrgRow[] }>('/billing');
  const d = view.data;
  const rows = (d?.orgs ?? []).filter((o) => o.price > 0 || (o.billing.status ?? 'none') !== 'none' || o.manual_invoice);
  const list = useListing(rows, { search: (r) => [r.name, r.org_id, r.tenant, r.plan], sorts: { name: (r) => r.name.toLowerCase(), price: (r) => r.price }, sort: ['name', 'asc'] });
  if (id) return <Tenant id={id} />;
  const columns: Column<OrgRow>[] = [
    { key: 'name', title: 'Organization', sortable: true, render: (r) => (<><Text size="sm" fw={600}>{r.name}</Text><Text size="xs" c="dimmed" className="mono">{r.org_id}</Text></>) },
    { key: 'plan', title: 'Plan', render: (r) => r.plan },
    { key: 'subscription', title: 'Subscription', render: subscription },
    { key: 'price', title: 'Price', sortable: true, align: 'right', render: (r) => <span className="tabular">{money(r.price)}</span> },
  ];
  const live = rows.filter((o) => ['active', 'past_due'].includes(o.billing.status ?? ''));
  return (
    <Page title="Billing" description="Subscriptions and invoices of every organization.">
      {view.error ? <ErrorBlock error={view.error} /> : !d ? <Loading compact /> : (
        <>
          <Summary perRow={3} items={[
            { label: 'Subscribed', info: 'Organizations with a live subscription.', value: live.length },
            { label: 'Monthly', info: 'Plan prices of the live subscriptions.', value: money(live.reduce((n, o) => n + o.price, 0)) },
            { label: 'Past due', info: 'Subscriptions whose last payment failed.', value: rows.filter((o) => o.billing.status === 'past_due').length },
          ]} />
          <ListShell state={{ loading: false, count: rows.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
            placeholder="Search organizations" empty={{ art: 'users', title: 'No billing yet', description: 'Paid organizations appear here.',
              action: <Button variant="default" onClick={() => go('plans')}>Open plans</Button> }}>
            <DataTable label="Organizations" columns={columns} rows={rows} listing={list} rowKey={(r) => r.key}
              onRowClick={(r) => (r.main ? go('billing', r.tenant) : go('organization', `${r.tenant}/${r.org_id}`))} />
          </ListShell>
        </>
      )}
    </Page>
  );
}
