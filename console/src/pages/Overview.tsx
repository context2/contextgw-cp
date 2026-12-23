// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Text } from '@mantine/core';
import { type Agents, type Gateway, type Overview as Data, api, useApi } from '../api';
import { type Column, DataTable, ErrorBlock, Page, Section, Summary, notify } from '../ui';
import { Loading } from '../ui/Loading';
import { StatusBadge } from '../ui/status';
import { AuditTable, money } from './shared';

export function GatewayTable({ rows, onChange }: { rows: Gateway[]; onChange: () => void }) {
  const toggle = async (g: Gateway) => {
    await notify(api(`/gateways/${g.gateway_id}/connect?on=${!g.connected}`, 'POST'), g.connected ? `Disconnected ${g.name}` : `Connected ${g.name}`);
    onChange();
  };
  const columns: Column<Gateway>[] = [
    { key: 'name', title: 'Gateway', render: (g) => (<><Text size="sm" fw={500}>{g.name}</Text><Text size="xs" c="dimmed" className="mono">{g.gateway_id}</Text></>) },
    { key: 'url', title: 'Address', render: (g) => <span className="mono">{g.url}</span> },
    { key: 'region', title: 'Region', render: (g) => g.region || '—' },
    { key: 'state', title: 'State', render: (g) => (g.up
      ? <StatusBadge tone="success">Up {g.version}</StatusBadge> : <StatusBadge tone="danger">Down</StatusBadge>) },
    { key: 'managed', title: 'Managed', render: (g) => (g.connected
      ? <StatusBadge tone="success">Connected</StatusBadge> : <StatusBadge tone="warning">Not connected</StatusBadge>) },
    { key: 'orgs', title: 'Organizations', align: 'right', render: (g) => <span className="tabular">{g.orgs}</span> },
    { key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', render: (g) => (g.up
      ? <Button variant="default" size="xs" onClick={() => toggle(g)}>{g.connected ? 'Disconnect' : 'Connect'}</Button> : null) },
  ];
  return <DataTable label="Gateways" columns={columns} rows={rows} rowKey={(g) => g.gateway_id} />;
}

export default function Overview() {
  const view = useApi<Data>('/overview');
  const agents = useApi<Agents>('/agents');
  const d = view.data;
  const a = agents.data;
  return (
    <Page title="Overview" description="Every gateway, tenant and organization.">
      {view.error ? <ErrorBlock error={view.error} /> : !d ? <Loading compact /> : (
        <>
          <Summary items={[
            { label: 'Gateways', info: 'Deployments this control plane signs calls to.', value: d.gateways.length },
            { label: 'Tenants', info: 'Customers, each with organizations under it.', value: d.tenants },
            { label: 'Signed up', info: 'Tenants made by people who signed in to a gateway.', value: d.adopted },
            { label: 'Organizations', info: 'Every organization on every gateway.', value: d.orgs },
            { label: 'MRR', info: 'The price of each active tenant’s plan; a signed-up tenant counts once invoiced.', value: money(d.mrr) },
            { label: 'Suspended', info: 'Organizations that refuse every call.', value: d.suspended },
            { label: 'Out of sync', info: 'Organizations whose last push to a gateway failed.', value: d.unsynced },
            { label: 'Agents', info: 'Agents in ThunderID, when it allows listing them.', value: a?.configured && a.allowed ? a.agents.length : '—' },
          ]} perRow={4} />
          <Section title="Gateways"><GatewayTable rows={d.gateways} onChange={view.reload} /></Section>
          <Section title="Recent activity"><AuditTable rows={d.audit} /></Section>
        </>
      )}
    </Page>
  );
}
