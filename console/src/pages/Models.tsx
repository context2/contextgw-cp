// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Select, Tabs, Text } from '@mantine/core';
import { useMemo, useState } from 'react';
import { type Catalog, type Org, api, useApi } from '../api';
import { Plus } from '../icons';
import { type Column, DataTable, EmptyBlock, ErrorBlock, FormGrid, ListShell, Page, Section, notify, useGo, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { StatusBadge } from '../ui/status';
import { short, statusOf } from './shared';

// The empty state both tabs show while no organization exists
function NoOrgs() {
  const go = useGo();
  return <EmptyBlock art="orgs" title="No organizations yet" description="They appear when a tenant signs up."
    action={<Button leftSection={<Plus size={14} />} onClick={() => go('tenants', 'new')}>New tenant</Button>} />;
}

function Organizations({ orgs }: { orgs: Org[] }) {
  const go = useGo();
  const list = useListing(orgs, {
    search: (o) => [o.name, o.org_id, o.tenant, o.gateway, o.plan_name, o.plan.models.embedder, o.plan.models.reranker],
    sorts: { name: (o) => o.name.toLowerCase(), tenant: (o) => o.tenant, plan: (o) => o.plan_name }, sort: ['name', 'asc'], pageSize: 25,
  });
  const columns: Column<Org>[] = [
    { key: 'name', title: 'Organization', sortable: true, render: (o) => (<><Text size="sm" fw={500}>{o.name}</Text><Text size="xs" c="dimmed" className="mono">{o.org_id}</Text></>) },
    { key: 'tenant', title: 'Tenant', sortable: true, render: (o) => (
      <a href={`/tenant/${o.tenant}`} onClick={(e) => { e.preventDefault(); e.stopPropagation(); go('tenant', o.tenant); }}>{o.tenant}</a>) },
    { key: 'gateway', title: 'Gateway', render: (o) => o.gateway },
    { key: 'plan', title: 'Plan', sortable: true, render: (o) => o.plan_name },
    { key: 'embedder', title: 'Embedder', render: (o) => <span className="mono">{short(o.plan.models.embedder)}</span> },
    { key: 'reranker', title: 'Reranker', render: (o) => <span className="mono">{short(o.plan.models.reranker)}</span> },
    { key: 'status', title: 'Status', render: (o) => statusOf(o.status) },
    { key: 'sync', title: 'Synced', render: (o) => <StatusBadge tone={o.synced ? 'success' : 'danger'}>{o.synced ? 'Synced' : 'Error'}</StatusBadge> },
  ];
  if (!orgs.length) return <NoOrgs />;
  return (
    <ListShell state={{ loading: false, count: orgs.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
      placeholder="Search organizations" empty={{ art: 'orgs', title: 'No organizations yet' }}>
      <DataTable label="Organizations" columns={columns} rows={orgs} listing={list} rowKey={(o) => `${o.gateway}:${o.org_id}`}
        onRowClick={(o) => go('organization', `${o.tenant}/${o.org_id}`)} />
    </ListShell>
  );
}

type Kind = 'embedder' | 'reranker';
type Scope = 'all' | 'plan' | 'tenant' | 'gateway' | 'org';
const SCOPES: { value: Scope; label: string }[] = [{ value: 'all', label: 'Everything' }, { value: 'plan', label: 'A plan' },
  { value: 'tenant', label: 'A tenant' }, { value: 'gateway', label: 'A gateway' }, { value: 'org', label: 'One organization' }];

function Rollout({ kind, title, catalog, orgs, onDone }: { kind: Kind; title: string; catalog: Catalog; orgs: Org[]; onDone: () => void }) {
  const [to, setTo] = useState<string | null>(catalog.models[kind][0] ?? null);
  const [scope, setScope] = useState<Scope>('all');
  const [target, setTarget] = useState<string | null>(null);
  const targets = useMemo(() => ({
    all: [], plan: Object.entries(catalog.plans).map(([value, p]) => ({ value, label: p.name })),
    tenant: [...new Set(orgs.map((o) => o.tenant))].map((value) => ({ value, label: value })),
    gateway: [...new Set(orgs.map((o) => o.gateway))].map((value) => ({ value, label: value })),
    org: orgs.map((o) => ({ value: `${o.gateway}:${o.org_id}`, label: `${o.name} (${o.gateway})` })),
  }[scope]), [scope, catalog, orgs]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    orgs.forEach((o) => m.set(o.plan.models[kind], (m.get(o.plan.models[kind]) ?? 0) + 1));
    return [...m].map(([model, count]) => ({ model, count }));
  }, [orgs, kind]);
  const columns: Column<{ model: string; count: number }>[] = [
    { key: 'model', title: 'Model in use', render: (r) => <span className="mono">{r.model}</span> },
    { key: 'count', title: 'Organizations', align: 'right', render: (r) => <span className="tabular">{r.count}</span> },
  ];
  const run = async () => {
    if (!to) return;
    const out = await notify<{ updated: number; failed: number }>(api('/models/upgrade', 'POST', { kind, to, scope, target: scope === 'all' ? null : target }),
      'Rollout applied');
    if (out) onDone();
  };
  return (
    <Section title={title} description="Rollouts reach every organization named.">
      <FormGrid>
        <Select label="Roll out" data={catalog.models[kind]} value={to} onChange={setTo} />
        <Select label="To" data={SCOPES} value={scope} onChange={(v) => { setScope((v as Scope) ?? 'all'); setTarget(null); }} />
        {scope !== 'all' && <Select label="Which" searchable data={targets} value={target} onChange={setTarget} placeholder="Choose" />}
      </FormGrid>
      <div className="dialog-foot" style={{ margin: '12px 0 20px' }}>
        <Button disabled={!to || (scope !== 'all' && !target)} onClick={run}>Roll out</Button>
      </div>
      {counts.length ? <DataTable label={`${title} in use`} columns={columns} rows={counts} rowKey={(r) => r.model} /> : <NoOrgs />}
    </Section>
  );
}

const TABS = [{ id: 'rollout', label: 'Rollout' }, { id: 'organizations', label: 'Organizations' }];

export default function Models({ id }: { id?: string }) {
  const go = useGo();
  const catalog = useApi<Catalog>('/catalog');
  const orgs = useApi<{ orgs: Org[] }>('/orgs');
  const error = catalog.error ?? orgs.error;
  const tab = TABS.some((t) => t.id === id) ? id! : 'rollout';
  const tabs = (
    <Tabs value={tab} onChange={(v) => v && go('models', v === 'rollout' ? undefined : v)}>
      <Tabs.List>{TABS.map((t) => <Tabs.Tab key={t.id} value={t.id}>{t.label}</Tabs.Tab>)}</Tabs.List>
    </Tabs>
  );
  return (
    <Page title="Models" description="Models each organization uses, set here." tabs={tabs}>
      {error ? <ErrorBlock error={error} /> : !catalog.data || !orgs.data ? <Loading compact /> : tab === 'organizations' ? (
        <Organizations orgs={orgs.data.orgs} />
      ) : (
        <>
          <Rollout kind="embedder" title="Embedder" catalog={catalog.data} orgs={orgs.data.orgs} onDone={orgs.refresh} />
          <Rollout kind="reranker" title="Reranker" catalog={catalog.data} orgs={orgs.data.orgs} onDone={orgs.refresh} />
        </>
      )}
    </Page>
  );
}
