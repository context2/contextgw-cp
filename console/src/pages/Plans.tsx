// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, NumberInput, Select, Switch, Tabs, TagsInput, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { type Catalog, type Plan, api, useApi } from '../api';
import { ErrorBlock, FormGrid, Page, Section, notify, useGo } from '../ui';
import { Loading } from '../ui/Loading';
import { label } from './shared';

function PlanCard({ id, plan, catalog, onSaved }: { id: string; plan: Plan; catalog: Catalog; onSaved: () => void }) {
  const [draft, setDraft] = useState<Plan>(plan);
  useEffect(() => setDraft(plan), [plan]);
  const connectors = draft.features.connectors === '*' ? ['*'] : draft.features.connectors;
  const save = async () => {
    const done = await notify<{ updated: number; failed: number }>(api(`/plans/${id}`, 'PUT', draft), `Saved ${draft.name}`);
    if (done) onSaved();
  };
  return (
    <div>
      <Text fw={500} mb={2}>{plan.name} <span className="mono">{id}</span></Text>
      <Text size="sm" c="dimmed" mb="md">A change is pushed to every organization on this plan, on every gateway.</Text>
      <FormGrid>
        <NumberInput label="Price per month ($)" min={0} value={draft.price} onChange={(v) => setDraft({ ...draft, price: Number(v) })} />
        <NumberInput label="Cents per 1000 searches" min={0} value={draft.searches_per_1k_cents}
          onChange={(v) => setDraft({ ...draft, searches_per_1k_cents: Number(v) })} />
        {catalog.limits.map((l) => (
          <NumberInput key={l} label={label(l)} min={0} value={draft.limits[l] ?? ''}
            onChange={(v) => {
              const limits = { ...draft.limits };
              if (v === '') delete limits[l]; else limits[l] = Number(v);
              setDraft({ ...draft, limits });
            }} />
        ))}
        <Select label="Embedder" data={catalog.models.embedder} value={draft.models.embedder} onChange={(v) => v && setDraft({ ...draft, models: { ...draft.models, embedder: v } })} />
        <Select label="Reranker" data={catalog.models.reranker} value={draft.models.reranker} onChange={(v) => v && setDraft({ ...draft, models: { ...draft.models, reranker: v } })} />
        <TagsInput label="Connectors" description="Connector types, or * for all" value={connectors}
          onChange={(v) => setDraft({ ...draft, features: { ...draft.features, connectors: v.includes('*') ? '*' : v } })} />
        <div style={{ display: 'grid', gap: 10, alignContent: 'start' }}>
          <Switch label="Intelligence" checked={draft.features.intelligence} onChange={(e) => setDraft({ ...draft, features: { ...draft.features, intelligence: e.currentTarget.checked } })} />
          <Switch label="Memory" checked={draft.features.memory} onChange={(e) => setDraft({ ...draft, features: { ...draft.features, memory: e.currentTarget.checked } })} />
        </div>
      </FormGrid>
      <div className="dialog-foot" style={{ marginTop: 16 }}>
        <Button variant="default" onClick={() => setDraft(plan)}>Reset</Button>
        <Button onClick={save}>Save</Button>
      </div>
    </div>
  );
}

export default function Plans({ id }: { id?: string }) {
  const go = useGo();
  const view = useApi<Catalog>('/catalog');
  const ids = Object.keys(view.data?.plans ?? {});
  const current = id && ids.includes(id) ? id : ids[0];
  const tabs = view.data && (
    <Tabs value={current} onChange={(v) => v && go('plans', v)}>
      <Tabs.List>
        {Object.entries(view.data.plans).map(([key, plan]) => <Tabs.Tab key={key} value={key}>{plan.name}</Tabs.Tab>)}
      </Tabs.List>
    </Tabs>
  );
  return (
    <Page title="Plans" description="What each plan costs and allows. The gateways enforce it; this is where it is set." tabs={tabs}>
      {view.error ? <ErrorBlock error={view.error} /> : !view.data ? <Loading compact /> : (
        <Section key={current}>
          <PlanCard id={current} plan={view.data.plans[current]} catalog={view.data} onSaved={view.refresh} />
        </Section>
      )}
    </Page>
  );
}
