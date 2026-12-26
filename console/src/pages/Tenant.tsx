// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { type Agents as AgentData, type OrgDetail, type TenantRow, useApi } from '../api';
import { ExternalLink, Plus } from '../icons';
import { type Column, DataTable, ErrorBlock, Facts, Page, Section, useGo, useListing } from '../ui';
import { Anchor, Button, Group, Text } from '../ui/kit';
import { SectionSkeleton, TableSkeleton, useSettled } from '../ui/Loading';
import { PageTabs, TabPanel, useTab } from '../ui/Tabs';
import { Warn } from '../ui/status';
import { AgentList } from './Agents';
import { Amount, compact } from '../ui/Stat';
import { NOT_SYNCED } from '../errors';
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
  const ready = useSettled(!!((orgs.data && tenants.data) || orgs.error));
  const billed = useSettled(!!(billing.data || billing.error));
  const rows = orgs.data?.orgs ?? [];
  const tenant = tenants.data?.tenants.find((t) => t.tenant_id === id);
  const bills = billing.data?.invoices.filter((b) => b.tenant_id === id) ?? [];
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
      <div style={{ paddingLeft: depth(o) * 16 }}><Text size="sm" fw={500}>{o.name}</Text><Text size="xs" c="dimmed" className="mono">{o.org_id}</Text></div>) },
    { key: 'plan', title: 'Plan', render: (o) => o.plan_name },
    { key: 'status', title: 'Status', render: (o) => (
      <Group gap={6} wrap="nowrap">{statusOf(o.status)}{!o.synced && <Warn label={`Not synced. ${o.error ?? NOT_SYNCED}`} />}</Group>) },
    { key: 'usage', title: 'Usage', render: (o) => <Text size="xs" c="dimmed">{usage(o)}</Text> },
  ];

  const invoice = billing.error ? <ErrorBlock error={billing.error} onRetry={billing.reload} /> : !billed || !billing.data ? <TableSkeleton toolbar={false} rows={3} columns={['text', 'num']} /> : !bills.length
    ? <Text size="sm" c="dimmed">Nothing to invoice for {billing.data.month}.</Text> : bills.map((bill) => (
      <div key={bill.org_key}>
        {bills.length > 1 && <Text size="sm" fw={600} mb={8}>{bill.org_name}</Text>}
        <DataTable label={`Invoice lines of ${bill.org_name}`} rows={bill.lines} rowKey={(l) => l.description} columns={[
          { key: 'description', title: 'Line', render: (l) => l.description },
          { key: 'amount', title: 'Amount', render: (l) => <span className="tabular">{money(l.amount)}</span> },
        ]} />
        <Text size="sm" mt="sm" c="dimmed">
          {bill.invoice
            ? (bill.invoice.url ? <Anchor href={bill.invoice.url} target="_blank" rel="noreferrer">Open the invoice <ExternalLink size={14} /></Anchor> : bill.invoice.id)
            : bill.total ? 'Not invoiced yet.' : 'Nothing to invoice.'}
        </Text>
      </div>
    ));
  return (
    <Page title={tenant?.name ?? ''} crumbs={[{ label: 'Tenants', to: ['tenants'] }, { label: tenant?.name ?? '' }]}
      description="Its organizations, members, agents and billing."
      actions={<Button leftSection={<Plus size={16} />} onClick={() => go('organization', `${id}/new`)}>Add organization</Button>}
      lead={!ready ? !orgs.error && <SectionSkeleton rows={8} cols /> : tenant && (
        <Section title="Details">
          <Facts cols items={[
            ['Handle', <span key="h" className="mono">{tenant.tenant_id}</span>],
            ['Status', <Group key="s" gap={6} wrap="nowrap" component="span">{statusOf(tenant.status)}
              {!tenant.synced && <Warn label={`Not synced. ${NOT_SYNCED}`} />}</Group>],
            ['Gateway', tenant.gateway],
            ['Origin', tenant.origin === 'gateway' ? 'Signed up on its gateway' : 'Created here'],
            ['Contact', tenant.email ?? 'No contact'],
            ['Organizations', <Amount key="o" used={rows.length} cap={tenant.orgs_cap} />],
            ['Plans', tenant.plans || '—'],
            ['Invoiced this month', bills.length ? money(bills.reduce((n, b) => n + b.total, 0)) : '—'],
          ]} />
        </Section>
      )}
      tabs={<PageTabs id="tenant" tabs={TENANT_TABS} value={tab} onChange={setTab} />}>
      {orgs.error ? <ErrorBlock error={orgs.error} onRetry={orgs.reload} /> : !ready ? <TableSkeleton toolbar={false} columns={['two', 'text', 'badge', 'text']} /> : (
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
            <Section title="Billing" description={billing.data ? `The manual invoice preview for ${billing.data.month}.` : undefined}>
              {invoice}
            </Section>
          )}
        </TabPanel>
      )}
    </Page>
  );
}
