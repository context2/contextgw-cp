// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { type Agents, type Gateway, type Overview as Data, useApi } from '../api';
import { type Column, DataTable, EmptyBlock, ErrorBlock, Facts, Page, Section, Summary, useGo } from '../ui';
import { Badge, Button, Text } from '../ui/kit';
import { SectionSkeleton, SummarySkeleton, TableSkeleton, useSettled } from '../ui/Loading';
import { StatusBadge } from '../ui/status';
import { money, num } from './shared';

export function GatewayTable({ rows }: { rows: Gateway[] }) {
  const go = useGo();
  const columns: Column<Gateway>[] = [
    { key: 'name', title: 'Gateway', render: (g) => (<div><Text size="sm" fw={500}>{g.name}</Text><Text size="xs" c="dimmed" className="mono">{g.gateway_id}</Text></div>) },
    { key: 'region', title: 'Region', value: (g) => g.region, render: (g) => g.region },
    { key: 'state', title: 'Status', render: (g) => <StatusBadge tone={g.up ? 'success' : 'neutral'}>{g.up ? 'Up' : 'Down'}</StatusBadge> },
    { key: 'version', title: 'Version', value: (g) => g.version, render: (g) => <span className="tabular">{g.version}</span> },
    { key: 'orgs', title: 'Organizations', render: (g) => <span className="tabular">{g.orgs}</span> },
  ];
  return <DataTable label="Gateways" columns={columns} rows={rows} rowKey={(g) => g.gateway_id} onRowClick={(g) => go('gateways', g.gateway_id)} />;
}

type Mix = Data['plans_mix'][number] & { total?: boolean };
type Busy = Data['today']['busiest'][number];

// The plans table: organizations, their share and the MRR each plan brings, with a total row under them
function PlanTable({ rows }: { rows: Data['plans_mix'] }) {
  const go = useGo();
  const orgs = rows.reduce((n, p) => n + p.orgs, 0);
  const total: Mix = { plan_id: 'total', name: 'Total', price: 0, orgs, share: orgs ? 100 : 0, mrr: rows.reduce((n, p) => n + p.mrr, 0), total: true };
  const strong = (p: Mix, text: string) => <Text size="sm" fw={p.total ? 600 : 400} className="tabular">{text}</Text>;
  const columns: Column<Mix>[] = [
    { key: 'name', title: 'Plan', render: (p) => strong(p, p.name) },
    { key: 'orgs', title: 'Organizations', render: (p) => strong(p, num(p.orgs)) },
    { key: 'share', title: 'Share of organizations', render: (p) => strong(p, `${p.share.toLocaleString()}%`) },
    { key: 'price', title: 'Monthly price', render: (p) => (p.total ? '' : strong(p, p.price ? money(p.price) : 'No charge')) },
    { key: 'mrr', title: 'MRR', render: (p) => strong(p, money(p.mrr)) },
  ];
  return <DataTable label="Plans" columns={columns} rows={[...rows, total] as Mix[]} rowKey={(p) => p.plan_id}
    onRowClick={(p: Mix) => (p.total ? go('plans') : go('plans', p.plan_id))} />;
}

// The busiest organizations today, each row opening the organization
function BusyTable({ rows }: { rows: Busy[] }) {
  const go = useGo();
  const columns: Column<Busy>[] = [
    { key: 'name', title: 'Organization', render: (o) => (<div><Text size="sm" fw={500}>{o.name}</Text><Text size="xs" c="dimmed" className="mono">{o.org_id}</Text></div>) },
    { key: 'plan', title: 'Plan', render: (o) => o.plan_name },
    { key: 'searches', title: 'Searches today', render: (o) => <span className="tabular">{num(o.searches)}</span> },
    { key: 'tokens', title: 'Tokens today', render: (o) => <span className="tabular">{num(o.tokens)}</span> },
  ];
  return <DataTable label="Busiest Organizations" columns={columns} rows={rows} rowKey={(o) => o.key} onRowClick={(o) => go('organization', `${o.tenant}/${o.org_id}`)} />;
}

// This month against the last, as plain words: +3 vs last month
const versus = (now: number, before: number) => {
  const diff = now - before;
  return `${diff > 0 ? '+' : ''}${diff === 0 ? 'Same as' : `${diff.toLocaleString()} vs`} last month`;
};

function OverviewLoading() {
  return (
    <>
      <SummarySkeleton />
      <SectionSkeleton rows={4} />
      <div className="overview-pair"><SectionSkeleton rows={4} /><SectionSkeleton rows={4} /></div>
      <section className="boxed skeleton"><div className="section-body"><TableSkeleton toolbar={false} rows={4} columns={['text', 'num', 'num', 'num', 'num']} /></div></section>
    </>
  );
}

export default function Overview() {
  const go = useGo();
  const view = useApi<Data>('/overview');
  const agents = useApi<Agents>('/agents');
  const ready = useSettled(!!(view.data || view.error));
  const d = ready ? view.data : undefined;
  return (
    <Page title="Overview" description="Every gateway, tenant and organization at once.">
      {view.error ? <ErrorBlock error={view.error} onRetry={view.reload} /> : !d ? <OverviewLoading /> : (
        <>
          <Summary items={[
            { label: 'Gateways', info: 'Deployments this control plane signs calls to.', value: d.gateways.length, onClick: () => go('gateways') },
            { label: 'Tenants', info: 'Customers, each with organizations under it.', value: d.tenants, onClick: () => go('tenants') },
            { label: 'Organizations', info: 'Every organization on every gateway.', value: d.orgs, onClick: () => go('organizations') },
            { label: 'MRR', info: 'Plan prices of organizations with a live subscription, plus this month’s manual invoices.', value: money(d.mrr), onClick: () => go('billing') },
          ]} />
          <Section title="Health" description="What needs a look across the fleet.">
            <Facts items={[
              ['Suspended organizations', d.suspended],
              ['Out of sync', d.unsynced],
              ['Signed up on a gateway', d.adopted],
              ['Agents', agents.data ? agents.data.agents.length : '—'],
            ]} />
          </Section>
          <div className="overview-pair">
            <Section title="Growth" description="New and paying organizations this month.">
              <Facts items={[
                ['New this month', <span key="n">{num(d.growth.new_this_month)} <Text span size="sm" c="dimmed">{versus(d.growth.new_this_month, d.growth.new_last_month)}</Text></span>],
                ['New last month', num(d.growth.new_last_month)],
                ['Paid organizations', num(d.growth.paid)],
                ['Cancellations this month', num(d.growth.cancellations)],
              ]} />
            </Section>
            <Section title="Billing" description="Invoices and payments this month.">
              <Facts items={[
                ['Open invoices', num(d.invoices.open)],
                ['Open amount', money(d.invoices.open_amount)],
                ['Paid this month', money(d.invoices.paid_month)],
                ['Failed or overdue payments', num(d.invoices.failed)],
              ]} />
            </Section>
          </div>
          <Section title="Plans" description="Organizations and monthly revenue by plan.">
            {d.orgs === 0 ? <EmptyBlock art="plans" title="No organizations yet" description="Plans fill as customers join."
              action={<Button variant="default" onClick={() => go('tenants')}>Open Tenants</Button>} /> : <PlanTable rows={d.plans_mix} />}
          </Section>
          <Section title="Usage Today" description="Searches and tokens across the fleet since midnight.">
            <Facts items={[
              ['Searches', num(d.today.searches)],
              ['Tokens', num(d.today.tokens)],
              [<Badge key="n" variant="outline">Near limit</Badge>, num(d.today.near_limit)],
              [<Badge key="r" variant="outline">Limit reached</Badge>, num(d.today.at_limit)],
            ]} />
          </Section>
          <Section title="Busiest Today" description="The five organizations with the most searches.">
            {d.today.busiest.length === 0 ? <EmptyBlock art="usage" title="No usage today" description="Busy organizations show here."
              action={<Button variant="default" onClick={() => go('usage')}>Open Usage</Button>} /> : <BusyTable rows={d.today.busiest} />}
          </Section>
          <Section title="Gateways"><GatewayTable rows={d.gateways} /></Section>
        </>
      )}
    </Page>
  );
}
