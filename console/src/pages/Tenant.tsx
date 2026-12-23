// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Anchor, Button, Group, Text, Tooltip } from '@mantine/core';
import { type Agents as AgentData, type OrgDetail, type TenantRow, useApi } from '../api';
import { Plus } from '../icons';
import { type Column, DataTable, ErrorBlock, Page, Section, Summary, useGo, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { AgentList } from './Agents';
import { Gauge, money, num, statusOf } from './shared';
import { Accounts } from './Users';

interface Bill {
  tenant_id: string; plan: string; total: number; lines: { description: string; amount: number }[];
  invoice: { id: string; status: string; url: string | null } | null;
}

const key = (o: { gateway: string; org_id: string }) => `${o.gateway}:${o.org_id}`;

export default function Tenant({ id }: { id?: string }) {
  const go = useGo();
  const orgs = useApi<{ orgs: OrgDetail[] }>(id ? `/orgs?tenant=${encodeURIComponent(id)}&detail=true` : null);
  const tenants = useApi<{ tenants: TenantRow[] }>('/tenants');
  const billing = useApi<{ month: string; invoices: Bill[] }>('/billing');
  const agents = useApi<AgentData>(id ? `/agents?tenant=${encodeURIComponent(id)}` : null);
  const rows = orgs.data?.orgs ?? [];
  const tenant = tenants.data?.tenants.find((t) => t.tenant_id === id);
  const bill = billing.data?.invoices.find((b) => b.tenant_id === id);
  const agentCount = agents.data ? agents.data.agents.length : '—';
  const top = rows.find((o) => !o.parent);
  const depth = (o: OrgDetail): number => (o.parent && rows.some((x) => x.org_id === o.parent) ? 1 + depth(rows.find((x) => x.org_id === o.parent) as OrgDetail) : 0);
  const list = useListing(rows, { search: (o) => [o.name, o.org_id], sorts: { name: (o) => o.name.toLowerCase() }, sort: ['name', 'asc'], pageSize: 25 });

  const usage = (o: OrgDetail) => {
    const g = o.live.gauges ?? {};
    const l = o.plan.limits;
    const of = (used: number | undefined, cap: number | undefined, what: string) => `${num(used)}${cap !== undefined ? `/${num(cap)}` : ''} ${what}`;
    return o.live.error ? 'Usage unavailable' : [of(g.spaces, l.spaces, 'spaces'), of(g.documents, l.documents, 'docs'), `${num(o.live.today?.searches)} searches today`].join(' · ');
  };
  const columns: Column<OrgDetail>[] = [
    { key: 'name', title: 'Organization', sortable: true, render: (o) => (
      <div style={{ paddingLeft: depth(o) * 16 }}><Text size="sm" fw={600}>{o.name}</Text><Text size="xs" c="dimmed" className="mono">{o.org_id}</Text></div>) },
    { key: 'plan', title: 'Plan', render: (o) => o.plan_name },
    { key: 'status', title: 'Status', render: (o) => (
      <Group gap={6} wrap="nowrap">{statusOf(o.status)}{!o.synced && (
        <Tooltip label={o.error ? `Not synced: ${o.error}` : 'Not synced'}><span className="dot tone-danger" role="img" aria-label="Not synced" /></Tooltip>)}</Group>) },
    { key: 'usage', title: 'Usage', render: (o) => <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>{usage(o)}</Text> },
  ];

  return (
    <Page title={top?.name ?? ''} crumbs={[{ label: 'Tenants', to: ['tenants'] }, { label: top?.name ?? '' }]}
      description={top ? `On ${top.gateway}. Organizations, usage and access.` : undefined}
      actions={<Button leftSection={<Plus size={14} />} onClick={() => go('organization', `${id}/new`)}>Add organization</Button>}>
      {orgs.error ? <ErrorBlock error={orgs.error} /> : !orgs.data ? <Loading compact /> : (
        <>
          <Summary items={[
            { label: 'Plans', info: 'Each organization has its own plan.', value: tenant?.plans || '—' },
            { label: 'Status', info: 'A suspended organization refuses every call.', value: top ? statusOf(top.status) : '—' },
            { label: 'Organizations', info: 'The tenant’s organizations, including itself, against its plan’s limit.',
              value: <Gauge used={rows.length} cap={tenant?.orgs_cap} of /> },
            { label: 'This month', info: 'Searches this month, its organizations included.', value: num(tenant?.usage_month.searches) },
            { label: 'Monthly price', info: 'What the plan adds to the month’s invoice.', value: !bill ? '—' : bill.total ? money(bill.total) : 'Free' },
            { label: 'Agents', info: 'Agents tied to this tenant, from both sources.', value: agentCount },
          ]} perRow={3} />
          <Section title="Organizations"><DataTable label="Organizations" columns={columns} rows={rows} listing={list} rowKey={(o) => key(o)} onRowClick={(o) => go('organization', `${id}/${o.org_id}`)} /></Section>
          <Section title="Agents" description="Agents this tenant owns, from both sources."><AgentList tenant={id} view={agents} /></Section>
          <Section title="Accounts" description="People who belong to this tenant."><Accounts tenant={id} /></Section>
          <Section title="Billing" description={billing.data ? `The manual invoice preview for ${billing.data.month}.` : undefined}>
            {billing.error ? <ErrorBlock error={billing.error} /> : !bill ? <Loading compact /> : (
              <>
                <DataTable label="Invoice lines" rows={bill.lines} rowKey={(l) => l.description} columns={[
                  { key: 'description', title: 'Line', render: (l) => l.description },
                  { key: 'amount', title: 'Amount', align: 'right', render: (l) => <span className="tabular">{money(l.amount)}</span> },
                ]} />
                <Text size="sm" mt="sm" c="dimmed">
                  {bill.invoice ? (bill.invoice.url ? <Anchor href={bill.invoice.url} target="_blank" rel="noreferrer">Open the invoice</Anchor> : bill.invoice.id)
                    : bill.total ? 'Not invoiced yet.' : 'Free: nothing to invoice.'}
                </Text>
              </>
            )}
          </Section>
        </>
      )}
    </Page>
  );
}
