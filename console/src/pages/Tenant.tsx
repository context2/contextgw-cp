// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Anchor, Button, Group, Text } from '@mantine/core';
import { type Agents as AgentData, type OrgDetail, type TenantRow, useApi } from '../api';
import { Plus } from '../icons';
import { type Column, DataTable, ErrorBlock, Page, Section, Summary, useGo, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { PageTabs, TabPanel, useTab } from '../ui/Tabs';
import { Warn } from '../ui/status';
import { AgentList } from './Agents';
import { Amount, Count, compact } from '../ui/Stat';
import { money, statusOf } from './shared';
import { Accounts } from './Users';

interface Bill {
  tenant_id: string; org_key: string; org_name: string; total: number; lines: { description: string; amount: number }[];
  invoice: { id: string; status: string; url: string | null } | null;
}

const key = (o: { gateway: string; org_id: string }) => `${o.gateway}:${o.org_id}`;
const TENANT_TABS = [
  { id: 'orgs', label: 'Organizations' }, { id: 'agents', label: 'Agents' }, { id: 'members', label: 'Members' },
  { id: 'billing', label: 'Billing' },
];

export default function Tenant({ id }: { id?: string }) {
  const go = useGo();
  const orgs = useApi<{ orgs: OrgDetail[] }>(id ? `/orgs?tenant=${encodeURIComponent(id)}&detail=true` : null);
  const tenants = useApi<{ tenants: TenantRow[] }>('/tenants');
  const billing = useApi<{ month: string; invoices: Bill[] }>('/billing');
  const agents = useApi<AgentData>(id ? `/agents?tenant=${encodeURIComponent(id)}` : null);
  const rows = orgs.data?.orgs ?? [];
  const tenant = tenants.data?.tenants.find((t) => t.tenant_id === id);
  const bills = billing.data?.invoices.filter((b) => b.tenant_id === id) ?? [];
  const agentCount = agents.data ? agents.data.agents.length : '—';
  const depth = (o: OrgDetail): number => (o.parent && rows.some((x) => x.org_id === o.parent) ? 1 + depth(rows.find((x) => x.org_id === o.parent) as OrgDetail) : 0);
  const [tab, setTab] = useTab(TENANT_TABS);
  const list = useListing(rows, { search: (o) => [o.name, o.org_id], sorts: { name: (o) => o.name.toLowerCase() }, sort: ['name', 'asc'], pageSize: 25 });

  const usage = (o: OrgDetail) => {
    const g = o.live.gauges ?? {};
    const l = o.plan.limits;
    const of = (used: number | undefined, cap: number | undefined, what: string) => (
      `${compact(used ?? 0)}${cap !== undefined ? ` of ${compact(cap)}` : ''} ${what}`);
    const searches = `${compact(o.live.today?.searches ?? 0)} searches today`;
    return o.live.error ? 'Usage unavailable'
      : [of(g.spaces, l.spaces, 'spaces'), of(g.documents, l.documents, 'docs'), searches].join(', ');
  };
  const columns: Column<OrgDetail>[] = [
    { key: 'name', title: 'Organization', sortable: true, render: (o) => (
      <div style={{ paddingLeft: depth(o) * 16 }}><Text size="sm" fw={600}>{o.name}</Text><Text size="xs" c="dimmed" className="mono">{o.org_id}</Text></div>) },
    { key: 'plan', title: 'Plan', render: (o) => o.plan_name },
    { key: 'status', title: 'Status', render: (o) => (
      <Group gap={6} wrap="nowrap">{statusOf(o.status)}{!o.synced && (
        <Warn label={o.error ? `Not synced: ${o.error}` : 'Not synced'} />)}</Group>) },
    { key: 'usage', title: 'Usage', render: (o) => <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>{usage(o)}</Text> },
  ];

  const invoice = billing.error ? <ErrorBlock error={billing.error} /> : !billing.data ? <Loading /> : !bills.length
    ? <Text size="sm" c="dimmed">Nothing to invoice for {billing.data.month}.</Text> : bills.map((bill) => (
      <div key={bill.org_key} style={{ marginBottom: 16 }}>
        {bills.length > 1 && <Text size="sm" fw={600} mb={6}>{bill.org_name}</Text>}
        <DataTable label={`Invoice lines of ${bill.org_name}`} rows={bill.lines} rowKey={(l) => l.description} columns={[
          { key: 'description', title: 'Line', render: (l) => l.description },
          { key: 'amount', title: 'Amount', align: 'right',
            render: (l) => <span className="tabular">{money(l.amount)}</span> },
        ]} />
        <Text size="sm" mt="sm" c="dimmed">
          {bill.invoice
            ? (bill.invoice.url
              ? <Anchor href={bill.invoice.url} target="_blank" rel="noreferrer">Open the invoice</Anchor>
              : bill.invoice.id)
            : bill.total ? 'Not invoiced yet.' : 'Nothing to invoice.'}
        </Text>
      </div>
    ));
  return (
    <Page title={tenant?.name ?? ''} crumbs={[{ label: 'Tenants', to: ['tenants'] }, { label: tenant?.name ?? '' }]}
      description={tenant ? `On ${tenant.gateway}, ${tenant.origin === 'gateway' ? 'signed up there' : 'created here'}.`
        + ' Organizations, usage and access.' : undefined}
      actions={(
        <Button leftSection={<Plus size={14} />} onClick={() => go('organization', `${id}/new`)}>
          Add organization
        </Button>
      )}
      lead={orgs.data && (
        <Summary items={[
          { label: 'Plans', info: 'Each organization has its own plan.', value: tenant?.plans || '—' },
          { label: 'Status', info: 'A suspended organization refuses every call.',
            value: tenant ? (
              <Group gap={6} wrap="nowrap" component="span">
                {statusOf(tenant.status)}
                {!tenant.synced && <Warn label="Not synced: the last push to its gateway failed." />}
              </Group>) : '—' },
          { label: 'Organizations', info: 'Its organizations, against the tenant’s cap.',
            value: <Amount used={rows.length} cap={tenant?.orgs_cap} /> },
          { label: 'This month', info: 'Searches this month, its organizations included.',
            value: <Count n={tenant?.usage_month.searches} /> },
          { label: 'Monthly price', info: 'Its organizations’ invoices this month.',
            value: bills.length ? money(bills.reduce((n, b) => n + b.total, 0)) : '—' },
          { label: 'Agents', info: 'Agents tied to this tenant, from both sources.', value: agentCount },
        ]} perRow={3} />
      )}
      tabs={orgs.data && <PageTabs id="tenant" tabs={TENANT_TABS} value={tab} onChange={setTab} />}>
      {orgs.error ? <ErrorBlock error={orgs.error} /> : !orgs.data ? <Loading /> : (
        <TabPanel id="tenant" value={tab}>
          {tab === 'orgs' && (
            <Section title="Organizations">
              <DataTable label="Organizations" columns={columns} rows={rows} listing={list} rowKey={(o) => key(o)}
                onRowClick={(o) => go('organization', `${id}/${o.org_id}`)} />
            </Section>
          )}
          {tab === 'agents' && (
            <Section title="Agents" description="Agents this tenant owns, from both sources.">
              <AgentList tenant={id} view={agents} />
            </Section>
          )}
          {tab === 'members' && (
            <Section title="Members" description="People who belong to this tenant."><Accounts tenant={id} /></Section>
          )}
          {tab === 'billing' && (
            <Section title="Billing"
              description={billing.data ? `The manual invoice preview for ${billing.data.month}.` : undefined}>
              {invoice}
            </Section>
          )}
        </TabPanel>
      )}
    </Page>
  );
}
