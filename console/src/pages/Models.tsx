// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Select, Text } from '../ui/kit';
import { Row, Rows } from '../ui/FormRows';
import { PageTabs, TabPanel } from '../ui/Tabs';
import { useMemo, useState } from 'react';
import { type Catalog, type Org, api, useApi } from '../api';
import { ActionButton, type Column, DataTable, EmptyBlock, ErrorBlock, ListShell, Page, Section, notify, useGo, useListing } from '../ui';
import { SectionSkeleton, TableSkeleton, useSettled } from '../ui/Loading';
import { StatusBadge } from '../ui/status';
import { orgOptions, short, statusOf } from './shared';

// The empty state both tabs show while no organization exists
function NoOrgs() {
  const go = useGo();
  return <EmptyBlock art="orgs" title="No Organizations Yet" description="They appear when people sign up."
    action={<Button variant="default" onClick={() => go('tenants')}>Open Tenants</Button>} />;
}

function Organizations({ orgs }: { orgs: Org[] }) {
  const go = useGo();
  const list = useListing(orgs, {
    search: (o) => [o.name, o.org_id, o.tenant, o.gateway, o.plan_name, o.plan.models.embedder, o.plan.models.reranker],
    sorts: { name: (o) => o.name.toLowerCase(), tenant: (o) => o.tenant, plan: (o) => o.plan_name }, sort: ['name', 'asc'], pageSize: 25,
  });
  const columns: Column<Org>[] = [
    { key: 'name', title: 'Organization', sortable: true, render: (o) => (<div><Text size="sm" fw={500}>{o.name}</Text><Text size="xs" c="dimmed" className="mono">{o.org_id}</Text></div>) },
    { key: 'tenant', title: 'Tenant', sortable: true, render: (o) => (
      <a href={`/tenant/${o.tenant}`} onClick={(e) => { e.preventDefault(); e.stopPropagation(); go('tenant', o.tenant); }}>{o.tenant}</a>) },
    { key: 'plan', title: 'Plan', sortable: true, render: (o) => o.plan_name },
    { key: 'models', title: 'Models', render: (o) => (
      <div><Text size="xs" className="mono" style={{ whiteSpace: 'nowrap' }}>{short(o.plan.models.embedder)}</Text><Text size="xs" c="dimmed" className="mono" style={{ whiteSpace: 'nowrap' }}>{short(o.plan.models.reranker)}</Text></div>) },
    { key: 'status', title: 'Status', render: (o) => (o.synced ? statusOf(o.status) : <StatusBadge tone="danger">Not synced</StatusBadge>) },
  ];
  if (!orgs.length) return <NoOrgs />;
  return (
    <ListShell state={{ loading: false, count: orgs.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
      placeholder="Search organizations" empty={{ art: 'orgs', title: 'No organizations yet', description: 'They appear when people sign up.',
        action: <Button variant="default" onClick={() => go('tenants')}>Open Tenants</Button> }}>
      <DataTable label="Organizations" columns={columns} rows={orgs} listing={list} rowKey={(o) => `${o.gateway}:${o.org_id}`}
        onRowClick={(o) => go('organization', `${o.tenant}/${o.org_id}`)} />
    </ListShell>
  );
}

type Kind = 'embedder' | 'reranker';
type Scope = 'all' | 'plan' | 'gateway' | 'org';
const SCOPES: { value: Scope; label: string }[] = [{ value: 'all', label: 'Everything' }, { value: 'plan', label: 'A Plan' },
  { value: 'gateway', label: 'A Gateway' }, { value: 'org', label: 'One Organization' }];

function Rollout({ kind, title, catalog, orgs, onDone }: { kind: Kind; title: string; catalog: Catalog; orgs: Org[]; onDone: () => void }) {
  const [to, setTo] = useState<string | null>(catalog.models[kind][0] ?? null);
  const [scope, setScope] = useState<Scope>('all');
  const [target, setTarget] = useState<string | null>(null);
  const targets = useMemo(() => ({
    all: [], plan: Object.entries(catalog.plans).map(([value, p]) => ({ value, label: p.name })),
    gateway: [...new Set(orgs.map((o) => o.gateway))].map((value) => ({ value, label: value })),
    org: orgOptions(orgs),
  }[scope]), [scope, catalog, orgs]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    orgs.forEach((o) => m.set(o.plan.models[kind], (m.get(o.plan.models[kind]) ?? 0) + 1));
    return [...m].map(([model, count]) => ({ model, count }));
  }, [orgs, kind]);
  const columns: Column<{ model: string; count: number }>[] = [
    { key: 'model', title: 'Model in use', render: (r) => <span className="mono">{r.model}</span> },
    { key: 'count', title: 'Organizations', render: (r) => <span className="tabular">{r.count}</span> },
  ];
  const run = async () => {
    if (!to) return;
    const out = await notify<{ updated: number; failed: number }>(api('/models/upgrade', 'POST', { kind, to, scope, target: scope === 'all' ? null : target }),
      'Roll Out applied');
    if (out) onDone();
  };
  return (
    <Section title={title} description="A roll out reaches every organization it names."
      actions={<ActionButton disabled={!to || (scope !== 'all' && !target)} onClick={run}>Roll Out</ActionButton>}>
      <Rows>
        <Row label="Model" description="The model to roll out.">
          <Select aria-label={`${title} model`} data={catalog.models[kind]} value={to} onChange={setTo} />
        </Row>
        <Row label="Reach" description="Who gets it.">
          <Select aria-label={`${title} reach`} data={SCOPES} value={scope} onChange={(v) => { setScope((v as Scope) ?? 'all'); setTarget(null); }} />
        </Row>
        {scope !== 'all' && (
          <Row label="Which" description="The plan, gateway or organization.">
            <Select aria-label={`${title} target`} data={targets} value={target} onChange={setTarget} placeholder="Choose" />
          </Row>
        )}
      </Rows>
      {counts.length ? <DataTable label={`${title} in use`} columns={columns} rows={counts} rowKey={(r) => r.model} /> : <NoOrgs />}
    </Section>
  );
}

const TABS = [{ id: 'rollout', label: 'Roll Out' }, { id: 'organizations', label: 'Organizations' }];

export default function Models({ id }: { id?: string }) {
  const go = useGo();
  const catalog = useApi<Catalog>('/catalog');
  const orgs = useApi<{ orgs: Org[] }>('/orgs');
  const error = catalog.error ?? orgs.error;
  const ready = useSettled(!!((catalog.data && orgs.data) || error));
  const tab = TABS.some((t) => t.id === id) ? id! : 'rollout';
  const tabs = <PageTabs id="models" tabs={TABS} value={tab} onChange={(v) => go('models', v === 'rollout' ? undefined : v)} />;
  return (
    <Page title="Models" description="The models each organization embeds and reranks with." tabs={tabs}>
      {error ? <ErrorBlock error={error} onRetry={() => { catalog.reload(); orgs.reload(); }} /> : !ready || !catalog.data || !orgs.data ? (tab === 'organizations'
        ? <TableSkeleton columns={['two', 'text', 'text', 'two', 'badge']} /> : <><SectionSkeleton rows={2} /><SectionSkeleton rows={2} /></>) : (
        <TabPanel id="models" value={tab}>
          {tab === 'organizations' ? <Organizations orgs={orgs.data.orgs} /> : (
            <>
              <Rollout kind="embedder" title="Embedder" catalog={catalog.data} orgs={orgs.data.orgs} onDone={orgs.refresh} />
              <Rollout kind="reranker" title="Reranker" catalog={catalog.data} orgs={orgs.data.orgs} onDone={orgs.refresh} />
            </>
          )}
        </TabPanel>
      )}
    </Page>
  );
}
