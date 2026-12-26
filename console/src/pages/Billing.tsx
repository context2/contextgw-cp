// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Anchor, Button, Group, Text } from '../ui/kit';
import { useApi } from '../api';
import { type Column, DataTable, ErrorBlock, Facts, ListShell, Page, Section, Summary, useGo, useListing } from '../ui';
import { SectionSkeleton, SummarySkeleton, TableSkeleton, useSettled } from '../ui/Loading';
import { PageTabs, TabPanel, useTab } from '../ui/Tabs';
import { StatusBadge } from '../ui/status';
import { billingStatus, money, num, statusOf } from './shared';

interface Row {
  tenant_id: string; name: string; org_key: string; org_name: string; status: string; usage: Record<string, number>; total: number;
  email: string | null; origin: string; orgs: number;
  invoice: { id: string; status: string; url: string | null } | null; lines: { description: string; amount: number }[];
}
interface Data { month: string; invoices: Row[]; stripe: boolean; total: number }

const invoiced = (r: Row) => (r.invoice ? <StatusBadge tone="success">Invoiced</StatusBadge> : <StatusBadge tone="neutral">Not invoiced</StatusBadge>);

const BILL_TABS = [
  { id: 'lines', label: 'Invoice Lines' }, { id: 'usage', label: 'Usage' }, { id: 'invoice', label: 'Invoice' },
];
const LIST_TABS = [{ id: 'subscriptions', label: 'Subscriptions' }, { id: 'invoices', label: 'Invoice Previews' }];

function Preview({ id }: { id: string }) {
  const view = useApi<Data>('/billing');
  const [tab, setTab] = useTab(BILL_TABS);
  const ready = useSettled(!!(view.data || view.error));
  const d = ready ? view.data : undefined;
  const row = d?.invoices.find((r) => r.org_key === id);
  const usage: [string, string][] = [['requests', 'Requests'], ['searches', 'Searches'], ['reads', 'Reads'], ['writes', 'Writes'], ['errors', 'Errors']];
  const lines: Column<Row['lines'][number]>[] = [
    { key: 'description', title: 'Line', render: (l) => l.description },
    { key: 'amount', title: 'Amount', render: (l) => <span className="tabular">{money(l.amount)}</span> },
  ];
  const counts: Column<{ key: string; label: string; n: number }>[] = [
    { key: 'label', title: 'Counted this month', render: (u) => u.label },
    { key: 'n', title: 'Total', render: (u) => <span className="tabular">{num(u.n)}</span> },
  ];
  return (
    <Page title={row?.org_name ?? ''} crumbs={[{ label: 'Billing', to: ['billing'] }, { label: row?.org_name ?? '' }]}
      description={d ? `The invoice preview for ${d.month}.` : undefined}
      lead={row && (
        <Section title="Details">
          <Facts cols items={[
            ['Tenant', row.name],
            ['Status', statusOf(row.status)],
            ['Organizations', <span key="o" className="tabular">{row.orgs}</span>],
            ['Contact', row.email ?? 'No billing contact'],
            ['Total', <span key="t" className="tabular">{money(row.total)}</span>],
            ['Invoice', invoiced(row)],
          ]} />
        </Section>
      )}
      tabs={row && <PageTabs id="bill" tabs={BILL_TABS} value={tab} onChange={setTab} />}>
      {view.error ? <ErrorBlock error={view.error} onRetry={view.reload} /> : !d ? <SectionSkeleton rows={6} /> : !row ? <ErrorBlock title="Preview not found" error={`There is no invoice preview for ${id} this month. Go back to Billing to pick another one.`} /> : (
        <TabPanel id="bill" value={tab}>
          {tab === 'lines' && (
            <Section title="Invoice lines">
              <DataTable label="Invoice lines" columns={lines} rows={row.lines} rowKey={(l) => l.description} />
            </Section>
          )}
          {tab === 'usage' && (
            <Section title="Usage">
              <DataTable label="Usage" columns={counts} rowKey={(u) => u.key}
                rows={usage.map(([key, label]) => ({ key, label, n: row.usage[key] ?? 0 }))} />
            </Section>
          )}
          {tab === 'invoice' && (
            <Section title="Invoice">
              {row.invoice ? (
                <Group gap={12}>
                  {invoiced(row)}
                  {row.invoice.url
                    ? <Anchor href={row.invoice.url} target="_blank" rel="noreferrer">Open the invoice</Anchor>
                    : <span className="mono">{row.invoice.id}</span>}
                </Group>
              ) : <Text size="sm" c="dimmed">No invoice has been created for {d.month}.</Text>}
            </Section>
          )}
        </TabPanel>
      )}
    </Page>
  );
}

interface OrgRow {
  key: string; org_id: string; name: string; tenant: string; tenant_name: string; top: boolean; plan_id: string; plan: string; price: number;
  status: string; billing: { status: string | null; renews_at: string | null; cancel_at: string | null };
  subscription: { id: string; status: string | null } | null; manual_invoice: Row['invoice'];
}

const subscription = (o: OrgRow) => {
  const s = o.billing.status ?? 'none';
  if (s === 'none') return o.manual_invoice ? <StatusBadge tone="neutral">Manual</StatusBadge> : <Text size="sm" c="dimmed">None</Text>;
  return billingStatus(s);
};

export default function Billing({ id }: { id?: string }) {
  return id ? <Preview id={id} /> : <Overview />;
}

const LIST = {
  search: (r: OrgRow) => [r.name, r.org_id, r.tenant, r.tenant_name, r.plan],
  sorts: { name: (r: OrgRow) => r.name.toLowerCase(), price: (r: OrgRow) => r.price },
  sort: ['name', 'asc'] as [string, 'asc'],
};
const PREVIEWS = {
  search: (r: Row) => [r.name, r.org_name, r.tenant_id],
  sorts: { name: (r: Row) => r.name.toLowerCase(), total: (r: Row) => r.total },
  sort: ['total', 'desc'] as [string, 'desc'],
};

function Overview() {
  const go = useGo();
  const view = useApi<Data & { orgs: OrgRow[] }>('/billing');
  const [tab, setTab] = useTab(LIST_TABS);
  const ready = useSettled(!!(view.data || view.error));
  const d = ready ? view.data : undefined;
  const rows = (d?.orgs ?? []).filter((o) => o.price > 0 || (o.billing.status ?? 'none') !== 'none' || o.manual_invoice);
  const list = useListing(rows, LIST);
  const previews = d?.invoices ?? [];
  const shown = useListing(previews, PREVIEWS);
  const previewColumns: Column<Row>[] = [
    { key: 'name', title: 'Tenant', sortable: true, render: (r) => (
      <><Text size="sm" fw={600}>{r.name}</Text><Text size="xs" c="dimmed">{r.org_name}</Text></>) },
    { key: 'orgs', title: 'Organizations', render: (r) => <span className="tabular">{r.orgs}</span> },
    { key: 'total', title: 'Total', sortable: true,
      render: (r) => <span className="tabular">{money(r.total)}</span> },
    { key: 'invoice', title: 'Invoice', render: invoiced },
  ];
  const columns: Column<OrgRow>[] = [
    { key: 'name', title: 'Organization', sortable: true, render: (r) => (<><Text size="sm" fw={600}>{r.name}</Text><Text size="xs" c="dimmed" className="mono">{r.org_id}</Text></>) },
    { key: 'plan', title: 'Plan', render: (r) => r.plan },
    { key: 'subscription', title: 'Subscription', render: subscription },
    { key: 'price', title: 'Price', sortable: true, render: (r) => <span className="tabular">{money(r.price)}</span> },
  ];
  const live = rows.filter((o) => ['active', 'past_due'].includes(o.billing.status ?? ''));
  return (
    <Page title="Billing" description="Subscriptions and invoices of every organization."
      lead={!d ? !view.error && <SummarySkeleton count={3} /> : (
          <Summary icon="billing" items={[
            { label: 'Subscribed', info: 'Organizations with a live subscription.', value: live.length },
            { label: 'Monthly', info: 'Plan prices of the live subscriptions.', value: money(live.reduce((n, o) => n + o.price, 0)) },
            { label: 'Past due', info: 'Subscriptions whose last payment failed.', value: rows.filter((o) => o.billing.status === 'past_due').length },
          ]} />
      )}
      tabs={<PageTabs id="billing" tabs={LIST_TABS} value={tab} onChange={setTab} />}>
      {view.error ? <ErrorBlock error={view.error} onRetry={view.reload} /> : !d ? <TableSkeleton columns={tab === 'invoices' ? ['two', 'num', 'num', 'badge'] : ['two', 'text', 'badge', 'num']} /> : (
        <>
          <TabPanel id="billing" value={tab}>
            {tab === 'subscriptions' && (
              <ListShell state={{ loading: false, count: rows.length, filtered: list.filtered.length }}
                search={list.search} onSearch={list.setSearch} placeholder="Search organizations"
                empty={{ art: 'billing', title: 'No billing yet', description: 'Paid organizations appear here.',
                  action: <Button variant="default" onClick={() => go('plans')}>Open plans</Button> }}>
                <DataTable label="Organizations" columns={columns} rows={rows} listing={list} rowKey={(r) => r.key}
                  onRowClick={(r) => (r.top && r.manual_invoice
                    ? go('billing', r.key) : go('organization', `${r.tenant}/${r.org_id}`))} />
              </ListShell>
            )}
            {tab === 'invoices' && (
              <ListShell state={{ loading: false, count: previews.length, filtered: shown.filtered.length }}
                search={shown.search} onSearch={shown.setSearch} placeholder="Search tenants"
                empty={{ art: 'invoices', title: 'No invoices yet', description: 'Previews appear once usage counts.',
                  action: <Button variant="default" onClick={() => go('tenants')}>Open tenants</Button> }}>
                <DataTable label="Invoice previews" columns={previewColumns} rows={previews} listing={shown}
                  rowKey={(r) => r.org_key} onRowClick={(r) => go('billing', r.org_key)} />
              </ListShell>
            )}
          </TabPanel>
        </>
      )}
    </Page>
  );
}
