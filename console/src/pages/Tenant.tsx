// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Text } from '@mantine/core';
import { useState } from 'react';
import { type OrgDetail, api, useApi } from '../api';
import { Lock, Pencil, Play, Plus, Trash } from '../icons';
import { type Column, Confirm, type ConfirmState, DataTable, ErrorBlock, Page, Section, Summary, notify, useGo, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { RowMenu } from '../ui/RowMenu';
import { Gauge, short, statusOf } from './shared';
import { Accounts } from './Users';

const key = (o: { gateway: string; org_id: string }) => `${o.gateway}:${o.org_id}`;

export default function Tenant({ id }: { id?: string }) {
  const go = useGo();
  const orgs = useApi<{ orgs: OrgDetail[] }>(id ? `/orgs?tenant=${encodeURIComponent(id)}&detail=true` : null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const rows = orgs.data?.orgs ?? [];
  const top = rows.find((o) => !o.parent);
  const depth = (o: OrgDetail): number => (o.parent && rows.some((x) => x.org_id === o.parent) ? 1 + depth(rows.find((x) => x.org_id === o.parent) as OrgDetail) : 0);
  const list = useListing(rows, { search: (o) => [o.name, o.org_id], sorts: { name: (o) => o.name.toLowerCase() }, sort: ['name', 'asc'], pageSize: 25 });

  const flip = (o: OrgDetail) => notify(api(`/orgs/${key(o)}`, 'PATCH', { status: o.status === 'active' ? 'suspended' : 'active' }),
    o.status === 'active' ? `Suspended ${o.name}` : `Reactivated ${o.name}`).then(() => orgs.reload());
  const remove = (o: OrgDetail) => setConfirm({
    title: 'Delete this organization?', label: 'Delete', danger: true,
    body: `${o.name} is removed from the gateway with its spaces and their documents. It must have no organizations inside it.`,
    run: async () => { await notify(api(`/orgs/${key(o)}`, 'DELETE'), `Deleted ${o.name}`); if (!o.parent) go('tenants'); else orgs.reload(); },
  });
  const columns: Column<OrgDetail>[] = [
    { key: 'name', title: 'Organization', sortable: true, render: (o) => (
      <div style={{ paddingLeft: depth(o) * 16 }}><Text size="sm" fw={500}>{o.name}</Text><Text size="xs" c="dimmed" className="mono">{o.org_id}</Text></div>) },
    { key: 'plan', title: 'Plan', render: (o) => o.plan_name },
    { key: 'spaces', title: 'Spaces', render: (o) => <Gauge used={o.live.gauges?.spaces} cap={o.plan.limits.spaces} /> },
    { key: 'documents', title: 'Documents', render: (o) => <Gauge used={o.live.gauges?.documents} cap={o.plan.limits.documents} /> },
    { key: 'tokens', title: 'Tokens', render: (o) => <Gauge used={o.live.gauges?.tokens} cap={o.plan.limits.tokens} /> },
    { key: 'searches', title: 'Searches today', render: (o) => <Gauge used={o.live.today?.searches} cap={o.plan.limits.searches_per_day} /> },
    { key: 'models', title: 'Models', render: (o) => (<div style={{ whiteSpace: 'nowrap' }}><Text size="xs" className="mono">{short(o.plan.models.embedder)}</Text><Text size="xs" c="dimmed" className="mono">{short(o.plan.models.reranker)}</Text></div>) },
    { key: 'status', title: 'Status', render: (o) => (<>{statusOf(o.status)}{!o.synced && <Text size="xs" c="red" title={o.error ?? ''}>Not synced</Text>}</>) },
    { key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 190, render: (o) => (
      <RowMenu label={o.name} actions={[
        { key: 'edit', label: 'Open', icon: <Pencil size={14} />, onClick: () => go('organization', `${id}/${o.org_id}`) },
        { key: 'suspend', label: o.status === 'active' ? 'Suspend' : 'Reactivate', icon: o.status === 'active' ? <Lock size={14} /> : <Play size={14} />, onClick: () => flip(o) },
        { key: 'delete', label: 'Delete', icon: <Trash size={14} />, danger: true, onClick: () => remove(o) },
      ]} />) },
  ];

  return (
    <Page title={top?.name ?? ''} crumbs={[{ label: 'Tenants', to: ['tenants'] }, { label: top?.name ?? '' }]}
      description={top ? `On ${top.gateway}. Organizations, live usage against plan limits, models and access.` : undefined}
      actions={<Button leftSection={<Plus size={14} />} onClick={() => go('organization', `${id}/new`)}>Add organization</Button>}>
      {orgs.error ? <ErrorBlock error={orgs.error} /> : !orgs.data ? <Loading compact /> : (
        <>
          <Summary items={[
            { label: 'Plan', info: 'The tenant’s plan.', value: top?.plan_name ?? '—' },
            { label: 'Status', info: 'A suspended organization refuses every call.', value: top ? statusOf(top.status) : '—' },
            { label: 'Organizations', info: 'The tenant’s organizations, including itself.', value: rows.length },
          ]} />
          <Section title="Organizations"><DataTable label="Organizations" columns={columns} rows={rows} listing={list} rowKey={(o) => key(o)} onRowClick={(o) => go('organization', `${id}/${o.org_id}`)} /></Section>
          <Section title="Accounts" description="The people in the identity provider whose unit is this tenant or one of its organizations."><Accounts tenant={id} /></Section>
        </>
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}
