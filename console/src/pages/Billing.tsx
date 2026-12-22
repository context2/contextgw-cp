// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Anchor, Button, Text } from '@mantine/core';
import { api, useApi } from '../api';
import { type Column, DataTable, ErrorBlock, Page, Section, Summary, notify } from '../ui';
import { Loading } from '../ui/Loading';
import { StatusBadge } from '../ui/status';
import { money, num, statusOf } from './shared';

interface Row {
  tenant_id: string; name: string; plan: string; status: string; base: number; usage: Record<string, number>; total: number;
  invoice: { id: string; status: string; url: string | null } | null;
}
interface Data { month: string; invoices: Row[]; stripe: boolean; total: number }

export default function Billing() {
  const view = useApi<Data>('/billing');
  const d = view.data;
  const create = async (r: Row) => {
    await notify(api(`/billing/${r.tenant_id}/invoice`, 'POST'), `Invoice created for ${r.name}`);
    view.reload();
  };
  const columns: Column<Row>[] = [
    { key: 'name', title: 'Tenant', render: (r) => <Text size="sm" fw={500}>{r.name}</Text> },
    { key: 'plan', title: 'Plan', render: (r) => r.plan },
    { key: 'status', title: 'Status', render: (r) => statusOf(r.status) },
    { key: 'base', title: 'Plan price', align: 'right', render: (r) => <span className="tabular">{money(r.base)}</span> },
    { key: 'requests', title: 'Requests', align: 'right', render: (r) => <span className="tabular">{num(r.usage.requests)}</span> },
    { key: 'searches', title: 'Searches', align: 'right', render: (r) => <span className="tabular">{num(r.usage.searches)}</span> },
    { key: 'errors', title: 'Errors', align: 'right', render: (r) => <span className="tabular">{num(r.usage.errors)}</span> },
    { key: 'total', title: 'Total', align: 'right', render: (r) => <b className="tabular">{money(r.total)}</b> },
    { key: 'invoice', title: 'Invoice', align: 'right', render: (r) => (r.invoice
      ? (<><StatusBadge tone="success">{r.invoice.status}</StatusBadge>{r.invoice.url && <> <Anchor href={r.invoice.url} target="_blank" rel="noreferrer" size="sm">Open</Anchor></>}</>)
      : <Button size="xs" variant="default" disabled={!d?.stripe} onClick={() => create(r)}>Create invoice</Button>) },
  ];
  return (
    <Page title="Billing" description={d ? `The invoice preview for ${d.month}: plan price plus priced usage. ${d.stripe ? 'Invoices are created in Stripe.' : 'Stripe is not configured, so invoices cannot be created.'}` : undefined}>
      {view.error ? <ErrorBlock error={view.error} /> : !d ? <Loading compact /> : (
        <>
          <Summary items={[
            { label: 'Expected this month', info: 'Plan prices and priced usage of every active tenant.', value: money(d.total) },
            { label: 'Tenants', info: 'Tenants that can be invoiced.', value: d.invoices.length },
            { label: 'Invoiced', info: 'Tenants with an invoice for this month.', value: d.invoices.filter((r) => r.invoice).length },
          ]} />
          <Section title="Tenants"><DataTable label="Invoices" columns={columns} rows={d.invoices} rowKey={(r) => r.tenant_id} /></Section>
        </>
      )}
    </Page>
  );
}
