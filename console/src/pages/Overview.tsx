// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { type Agents, type Gateway, type Overview as Data, useApi } from '../api';
import { type Column, DataTable, ErrorBlock, Facts, Page, Section, Summary, useGo } from '../ui';
import { Group, Text } from '../ui/kit';
import { Loading } from '../ui/Loading';
import { StatusBadge, Warn } from '../ui/status';
import { AuditTable, money } from './shared';

export function GatewayTable({ rows }: { rows: Gateway[] }) {
  const go = useGo();
  const columns: Column<Gateway>[] = [
    { key: 'name', title: 'Gateway', render: (g) => (<div><Text size="sm" fw={500}>{g.name}</Text><Text size="xs" c="dimmed" className="mono">{g.gateway_id}</Text></div>) },
    { key: 'region', title: 'Region', value: (g) => g.region, render: (g) => g.region },
    { key: 'state', title: 'Status', render: (g) => (
      <Group gap={6} wrap="nowrap">
        {g.up ? <StatusBadge tone="success">Up</StatusBadge> : <StatusBadge tone="danger">Down</StatusBadge>}
        {!g.connected && <Warn label="Not connected: it takes no orders from here." />}
      </Group>) },
    { key: 'version', title: 'Version', value: (g) => g.version, render: (g) => <span className="tabular">{g.version}</span> },
    { key: 'orgs', title: 'Organizations', align: 'right', render: (g) => <span className="tabular">{g.orgs}</span> },
  ];
  return <DataTable label="Gateways" columns={columns} rows={rows} rowKey={(g) => g.gateway_id} onRowClick={(g) => go('gateways', g.gateway_id)} />;
}

export default function Overview() {
  const go = useGo();
  const view = useApi<Data>('/overview');
  const agents = useApi<Agents>('/agents');
  const d = view.data;
  return (
    <Page title="Overview" description="Every gateway, tenant and organization at once.">
      {view.error ? <ErrorBlock error={view.error} /> : !d ? <Loading /> : (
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
          <Section title="Gateways"><GatewayTable rows={d.gateways} /></Section>
          <Section title="Recent activity"><AuditTable rows={d.audit} /></Section>
        </>
      )}
    </Page>
  );
}
