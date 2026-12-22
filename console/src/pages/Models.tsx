// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Select } from '@mantine/core';
import { useMemo, useState } from 'react';
import { type Catalog, type Org, api, useApi } from '../api';
import { type Column, DataTable, ErrorBlock, FormGrid, Page, Section, notify } from '../ui';
import { Loading } from '../ui/Loading';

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
    <Section title={title} description="Customers do not pick models. A rollout reaches every organization it names, on every gateway.">
      <FormGrid>
        <Select label="Roll out" data={catalog.models[kind]} value={to} onChange={setTo} />
        <Select label="To" data={SCOPES} value={scope} onChange={(v) => { setScope((v as Scope) ?? 'all'); setTarget(null); }} />
        {scope !== 'all' && <Select label="Which" searchable data={targets} value={target} onChange={setTarget} placeholder="Choose" />}
      </FormGrid>
      <div className="dialog-foot" style={{ margin: '12px 0 20px' }}>
        <Button disabled={!to || (scope !== 'all' && !target)} onClick={run}>Roll out</Button>
      </div>
      <DataTable label={`${title} in use`} columns={columns} rows={counts} rowKey={(r) => r.model} />
    </Section>
  );
}

export default function Models() {
  const catalog = useApi<Catalog>('/catalog');
  const orgs = useApi<{ orgs: Org[] }>('/orgs');
  const error = catalog.error ?? orgs.error;
  return (
    <Page title="Models" description="The embedder and reranker each organization uses, managed for every deployment from here.">
      {error ? <ErrorBlock error={error} /> : !catalog.data || !orgs.data ? <Loading compact /> : (
        <>
          <Rollout kind="embedder" title="Embedder" catalog={catalog.data} orgs={orgs.data.orgs} onDone={orgs.refresh} />
          <Rollout kind="reranker" title="Reranker" catalog={catalog.data} orgs={orgs.data.orgs} onDone={orgs.refresh} />
        </>
      )}
    </Page>
  );
}
