// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, NumberInput, Select, Switch, TagsInput, Text, TextInput, Textarea } from '@mantine/core';
import { type SyntheticEvent, useEffect, useState } from 'react';
import { type Catalog, type Org, type Plan, api, useApi } from '../api';
import { Plus, RefreshCw, Trash } from '../icons';
import { ActionButton, type Column, Confirm, type ConfirmState, DataTable, ErrorBlock, FormGrid, Page, Section, notify, useGo } from '../ui';
import { PageLoading } from '../ui/Loading';
import { PageTabs, TabPanel, useTab } from '../ui/Tabs';
import { StatusBadge } from '../ui/status';
import { HANDLE, label, money } from './shared';

interface Stripe { configured?: boolean; plans?: Record<string, { price?: string; synced_at?: string }> }
interface Labels { labels: Record<string, string> }

const BLANK: Plan = {
  name: '', price: 0, searches_per_1k_cents: 0, limits: {}, features: { intelligence: false, memory: true, connectors: ['files'] },
  models: {}, enabled: true, public: true, description: '', highlights: [], order: 9, currency: 'usd',
};

// One draft across the tabs: Save keeps every tab's changes
const PLAN_TABS = [
  { id: 'offer', label: 'Offer' }, { id: 'limits', label: 'Limits' }, { id: 'features', label: 'Features' },
  { id: 'models', label: 'Models' },
];

function Editor({ id, plan, catalog, isNew, onSaved }: { id: string; plan: Plan; catalog: Catalog; isNew: boolean; onSaved: (id: string) => void }) {
  const go = useGo();
  const labels = useApi<Labels>('/intelligence');
  const [draft, setDraft] = useState<Plan>(plan);
  const [handle, setHandle] = useState(isNew ? '' : id);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [tab, setTab] = useTab(PLAN_TABS);
  useEffect(() => setDraft(plan), [plan]);
  const connectors = draft.features.connectors === '*' ? ['*'] : draft.features.connectors;
  const switches = draft.features.intelligence_features ?? {};
  const feature = (patch: Partial<Plan['features']>) => setDraft({ ...draft, features: { ...draft.features, ...patch } });
  const save = async () => {
    const done = isNew
      ? await notify(api('/plans', 'POST', { ...draft, id: handle }), `Created ${draft.name}`)
      : await notify(api(`/plans/${id}`, 'PUT', draft), `Saved ${draft.name}`);
    if (done) onSaved(handle);
  };
  const remove = () => setConfirm({
    title: 'Delete this plan?', label: 'Delete', danger: true, body: `${plan.name} leaves the catalog. Only a plan nobody uses can go.`,
    run: async () => { await api(`/plans/${id}`, 'DELETE'); go('plans'); },
  });
  const set = (patch: Partial<Plan>) => setDraft({ ...draft, ...patch });
  const model = (kind: 'embedder' | 'reranker') => (v: string | null) => {
    if (v) set({ models: { ...draft.models, [kind]: v } });
  };
  return (
    <Page title={isNew ? 'New plan' : plan.name} crumbs={[{ label: 'Plans', to: ['plans'] }, { label: isNew ? 'New plan' : plan.name }]}
      description={isNew ? 'Its price, limits, features and models.' : 'A change reaches every organization on it.'}
      actions={!isNew && (
        <Button variant="default" color="red" leftSection={<Trash size={14} />} onClick={remove}>Delete</Button>
      )}
      tabs={<PageTabs id="plan" tabs={PLAN_TABS} value={tab} onChange={setTab} />}>
      <TabPanel id="plan" value={tab}>
        <div className="split-form">
          {tab === 'offer' && (
            <Section split title="Offer" description="What customers see when they compare.">
              <FormGrid>
                {isNew && <TextInput label="Handle" description="Lower case letters, digits and hyphens" value={handle}
                  error={handle && !HANDLE.test(handle) ? 'Not a valid handle' : undefined}
                  onChange={(e) => setHandle(e.currentTarget.value)} />}
                <TextInput label="Name" value={draft.name} onChange={(e) => set({ name: e.currentTarget.value })} />
                <NumberInput label="Price per month ($)" min={0} value={draft.price}
                  onChange={(v) => set({ price: Number(v) })} />
                <NumberInput label="Cents per 1000 searches" min={0} value={draft.searches_per_1k_cents}
                  onChange={(v) => set({ searches_per_1k_cents: Number(v) })} />
                <NumberInput label="Order" description="Lower comes first" value={draft.order}
                  onChange={(v) => set({ order: Number(v) })} />
                <Textarea label="Description" maxLength={140} value={draft.description}
                  onChange={(e) => set({ description: e.currentTarget.value })} />
                <TagsInput label="Highlights" description="Up to 6, each under 60 characters" maxTags={6}
                  value={draft.highlights}
                  onChange={(v) => set({ highlights: v.map((h) => h.slice(0, 60)) })} />
                <Switch label="Enabled" description="Off: no new subscribers, current ones keep it"
                  checked={draft.enabled}
                  onChange={(e) => set({ enabled: e.currentTarget.checked })} />
                <Switch label="Public" description="Shown on the customers' plans page" checked={draft.public}
                  onChange={(e) => set({ public: e.currentTarget.checked })} />
              </FormGrid>
            </Section>
          )}
          {tab === 'limits' && (
            <Section split title="Limits" description="What each organization on it may use.">
              <div className="limit-grid">
                {catalog.limits.map((l) => (
                  <NumberInput key={l} label={label(l)} min={0} value={draft.limits[l] ?? ''}
                    onChange={(v) => {
                      const limits = { ...draft.limits };
                      if (v === '') delete limits[l]; else limits[l] = Number(v);
                      set({ limits });
                    }} />
                ))}
              </div>
            </Section>
          )}
          {tab === 'features' && (
            <Section split title="Features" description="Intelligence, memory, skills and the allowed connectors.">
              <div style={{ display: 'grid', gap: 10 }}>
                <Switch label="Intelligence" checked={draft.features.intelligence}
                  onChange={(e) => feature({ intelligence: e.currentTarget.checked })} />
                <Switch label="Memory" checked={draft.features.memory}
                  onChange={(e) => feature({ memory: e.currentTarget.checked })} />
                <Switch label="Skills" checked={draft.features.skills ?? true}
                  onChange={(e) => feature({ skills: e.currentTarget.checked })} />
                <TagsInput label="Connectors" description="Connector types, or * for all" value={connectors}
                  onChange={(v) => feature({ connectors: v.includes('*') ? '*' : v })} />
                {Object.entries(labels.data?.labels ?? {}).filter(([k]) => draft.features.intelligence || k === 'playground_insights').map(([k, name]) => (
                  <Switch key={k} label={name} checked={switches[k] !== false}
                    onChange={(e) => feature({
                      intelligence_features: { ...switches, [k]: e.currentTarget.checked },
                    })} />
                ))}
              </div>
            </Section>
          )}
          {tab === 'models' && (
            <Section split title="Models" description="Operators only. Customers never see these.">
              <FormGrid>
                <Select label="Embedder" data={catalog.models.embedder} value={draft.models.embedder ?? null}
                  onChange={model('embedder')} />
                <Select label="Reranker" data={catalog.models.reranker} value={draft.models.reranker ?? null}
                  onChange={model('reranker')} />
              </FormGrid>
            </Section>
          )}
        </div>
      </TabPanel>
      <Group justify="flex-end" gap={8}>
        <Button variant="default" onClick={() => (isNew ? go('plans') : setDraft(plan))}>{isNew ? 'Cancel' : 'Reset'}</Button>
        <ActionButton disabled={!draft.name.trim() || (isNew && !HANDLE.test(handle))} onClick={save}>
          {isNew ? 'Create plan' : 'Save'}
        </ActionButton>
      </Group>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}

interface Row { id: string; plan: Plan; subscribers: number }

export default function Plans({ id }: { id?: string }) {
  const go = useGo();
  const view = useApi<Catalog>('/catalog');
  const orgs = useApi<{ orgs: Org[] }>('/orgs');
  const stripe = useApi<Stripe>('/billing/stripe');
  if (view.error) return <Page title="Plans"><ErrorBlock error={view.error} /></Page>;
  if (!view.data) return <PageLoading />;
  const catalog = view.data;
  if (id === 'new') return <Editor id="" plan={{ ...BLANK, models: { embedder: catalog.models.embedder[0], reranker: catalog.models.reranker[0] } }} catalog={catalog} isNew onSaved={(h) => go('plans', h)} />;
  if (id && catalog.plans[id]) return <Editor key={id} id={id} plan={catalog.plans[id]} catalog={catalog} isNew={false} onSaved={view.refresh} />;
  const used = (pid: string) => (orgs.data?.orgs ?? []).filter((o) => o.plan_id === pid).length;
  const rows: Row[] = Object.entries(catalog.plans).map(([pid, plan]) => ({ id: pid, plan, subscribers: used(pid) }))
    .sort((a, b) => a.plan.order - b.plan.order);
  const flip = async (r: Row, field: 'enabled' | 'public', value: boolean) => {
    if (await notify(api(`/plans/${r.id}`, 'PUT', { ...r.plan, [field]: value }), `${r.plan.name} ${field === 'enabled' ? (value ? 'enabled' : 'disabled') : value ? 'shown' : 'hidden'}`, 'Saving\u2026')) view.refresh();
  };
  const sync = async () => { if (await notify(api('/billing/stripe/sync', 'POST'), 'Plans synced with Stripe')) stripe.reload(); };
  const synced = (r: Row) => {
    if (r.plan.price === 0) return <Text size="sm" c="dimmed">No charge</Text>;
    return stripe.data?.plans?.[r.id]?.price ? <StatusBadge tone="success">Synced</StatusBadge> : <StatusBadge tone="neutral">Not synced</StatusBadge>;
  };
  const stop = (e: SyntheticEvent) => e.stopPropagation();
  const columns: Column<Row>[] = [
    { key: 'name', title: 'Plan', render: (r) => <Text size="sm" fw={600}>{r.plan.name}</Text> },
    { key: 'price', title: 'Price', align: 'right', render: (r) => <span className="tabular">{r.plan.price ? `${money(r.plan.price)} / month` : 'No charge'}</span> },
    { key: 'enabled', title: 'Enabled', render: (r) => <span onClick={stop}><Switch aria-label={`Enable ${r.plan.name}`} checked={r.plan.enabled} onChange={(e) => flip(r, 'enabled', e.currentTarget.checked)} /></span> },
    { key: 'public', title: 'Public', render: (r) => <span onClick={stop}><Switch aria-label={`Show ${r.plan.name}`} checked={r.plan.public} onChange={(e) => flip(r, 'public', e.currentTarget.checked)} /></span> },
    { key: 'subscribers', title: 'Organizations', align: 'right', render: (r) => <span className="tabular">{orgs.data ? r.subscribers : '—'}</span> },
    { key: 'stripe', title: 'Stripe', render: synced },
  ];
  return (
    <Page title="Plans" description="What each plan costs and allows."
      actions={(
        <>
          <ActionButton variant="default" leftSection={<RefreshCw size={14} />} onClick={sync}>Sync with Stripe</ActionButton>
          <Button leftSection={<Plus size={14} />} onClick={() => go('plans', 'new')}>New plan</Button>
        </>
      )}>
      <Section><DataTable label="Plans" columns={columns} rows={rows} rowKey={(r) => r.id} onRowClick={(r) => go('plans', r.id)} /></Section>
    </Page>
  );
}
