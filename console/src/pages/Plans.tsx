// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, NumberInput, Select, Switch, TagsInput, Text, TextInput, Textarea } from '../ui/kit';
import { Inline, Row, Rows } from '../ui/FormRows';
import { useEffect, useState } from 'react';
import { type Catalog, type Org, type Plan, api, useApi } from '../api';
import { Plus, RefreshCw, Trash } from '../icons';
import { ActionButton, type Column, Confirm, type ConfirmState, DataTable, ErrorBlock, Page, Section, notify, useGo, useSaving } from '../ui';
import { PageLoading, TableSkeleton, useSettled } from '../ui/Loading';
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
  const [saving, save] = useSaving();
  const [tab, setTab] = useTab(PLAN_TABS);
  useEffect(() => setDraft(plan), [plan]);
  const connectors = draft.features.connectors === '*' ? ['*'] : draft.features.connectors;
  const switches = draft.features.intelligence_features ?? {};
  const feature = (patch: Partial<Plan['features']>) => setDraft({ ...draft, features: { ...draft.features, ...patch } });
  const apply = async () => {
    const done = isNew
      ? await save(() => api('/plans', 'POST', { ...draft, id: handle }), `Created ${draft.name}`)
      : await save(() => api(`/plans/${id}`, 'PUT', draft), `Saved ${draft.name}`);
    if (done) onSaved(handle);
  };
  const remove = () => setConfirm({
    title: 'Delete this plan?', label: 'Delete', danger: true, body: `${plan.name} leaves the catalog. Only a plan nobody uses can go.`,
    run: async () => { await api(`/plans/${id}`, 'DELETE'); go('plans'); },
  });
  const set = (patch: Partial<Plan>) => setDraft({ ...draft, ...patch });
  const model = (kind: 'embedder' | 'reranker') => (v: string | null) => { if (v) set({ models: { ...draft.models, [kind]: v } }); };
  const toggle = (name: string, checked: boolean, onChange: (on: boolean) => void) => (
    <Inline><Switch aria-label={name} checked={checked} onChange={(e) => onChange(e.currentTarget.checked)} /></Inline>
  );
  return (
    <Page title={isNew ? 'New plan' : plan.name} crumbs={[{ label: 'Plans', to: ['plans'] }, { label: isNew ? 'New plan' : plan.name }]}
      description={isNew ? 'Its price, limits, features and models.' : 'A change reaches every organization on it.'}
      actions={!isNew && <Button variant="default" color="red" leftSection={<Trash size={16} />} onClick={remove}>Delete</Button>}
      create={isNew} saveLabel={isNew ? 'Create plan' : 'Save'} onSave={apply} saving={saving}
      dirty={JSON.stringify(draft) !== JSON.stringify(plan)} saveReady={!!draft.name.trim() && (!isNew || HANDLE.test(handle))}
      onDiscard={() => (isNew ? go('plans') : setDraft(plan))}
      tabs={<PageTabs id="plan" tabs={PLAN_TABS} value={tab} onChange={setTab} />}>
      <TabPanel id="plan" value={tab}>
        {tab === 'offer' && (
          <Section title="Offer" description="What customers see when they compare.">
            <Rows>
              {isNew && (
                <Row label="Handle" description="Lowercase letters, digits and hyphens." htmlFor="p-handle" required>
                  <TextInput id="p-handle" aria-label="Handle" value={handle}
                    error={handle && !HANDLE.test(handle) ? 'Not a valid handle' : undefined} onChange={(e) => setHandle(e.currentTarget.value)} />
                </Row>
              )}
              <Row label="Name" description="Basic, Standard or Ultimate." htmlFor="p-name" required>
                <TextInput id="p-name" aria-label="Name" value={draft.name} onChange={(e) => set({ name: e.currentTarget.value })} />
              </Row>
              <Row label="Price per month" description="In dollars; 0 is no charge." htmlFor="p-price">
                <NumberInput id="p-price" aria-label="Price per month" min={0} value={draft.price} onChange={(v) => set({ price: Number(v) })} />
              </Row>
              <Row label="Cents per 1000 searches" description="Usage priced on top of the plan." htmlFor="p-usage">
                <NumberInput id="p-usage" aria-label="Cents per 1000 searches" min={0} value={draft.searches_per_1k_cents} onChange={(v) => set({ searches_per_1k_cents: Number(v) })} />
              </Row>
              <Row label="Order" description="Lower comes first." htmlFor="p-order">
                <NumberInput id="p-order" aria-label="Order" value={draft.order} onChange={(v) => set({ order: Number(v) })} />
              </Row>
              <Row label="Description" description="One line, up to 140 characters." htmlFor="p-desc" stacked>
                <Textarea id="p-desc" aria-label="Description" maxLength={140} value={draft.description} onChange={(e) => set({ description: e.currentTarget.value })} />
              </Row>
              <Row label="Highlights" description="Up to 6, each under 60 characters." stacked>
                <TagsInput aria-label="Highlights" value={draft.highlights} onChange={(v: string[]) => set({ highlights: v.slice(0, 6).map((h) => h.slice(0, 60)) })} />
              </Row>
              <Row label="Enabled" description="Off: no new subscribers, current ones keep it.">
                {toggle('Enabled', draft.enabled, (on) => set({ enabled: on }))}
              </Row>
              <Row label="Public" description="Shown on the customers’ plans page.">
                {toggle('Public', draft.public, (on) => set({ public: on }))}
              </Row>
            </Rows>
          </Section>
        )}
        {tab === 'limits' && (
          <Section title="Limits" description="What each organization on it may use.">
            <Rows>
              {catalog.limits.map((l) => (
                <Row key={l} label={label(l)} description="Empty means no limit." htmlFor={`pl-${l}`}>
                  <NumberInput id={`pl-${l}`} aria-label={label(l)} min={0} value={draft.limits[l] ?? ''}
                    onChange={(v) => {
                      const limits = { ...draft.limits };
                      if (v === '') delete limits[l]; else limits[l] = Number(v);
                      set({ limits });
                    }} />
                </Row>
              ))}
            </Rows>
          </Section>
        )}
        {tab === 'features' && (
          <Section title="Features" description="Intelligence, memory, skills and the allowed connectors.">
            <Rows>
              <Row label="Intelligence" description="The intelligence layer and its switches.">
                {toggle('Intelligence', draft.features.intelligence, (on) => feature({ intelligence: on }))}
              </Row>
              <Row label="Memory" description="Memories kept for agents.">{toggle('Memory', draft.features.memory, (on) => feature({ memory: on }))}</Row>
              <Row label="Skills" description="Skills agents can load.">{toggle('Skills', draft.features.skills ?? true, (on) => feature({ skills: on }))}</Row>
              <Row label="Connectors" description="Connector types, or * for all." stacked>
                <TagsInput aria-label="Connectors" value={connectors} onChange={(v: string[]) => feature({ connectors: v.includes('*') ? '*' : v })} />
              </Row>
              {Object.entries(labels.data?.labels ?? {}).filter(([k]) => draft.features.intelligence || k === 'playground_insights').map(([k, name]) => (
                <Row key={k} label={name}>
                  {toggle(name, switches[k] !== false, (on) => feature({ intelligence_features: { ...switches, [k]: on } }))}
                </Row>
              ))}
            </Rows>
          </Section>
        )}
        {tab === 'models' && (
          <Section title="Models" description="Operators only. Customers never see these.">
            <Rows>
              <Row label="Embedder" description="Turns documents into vectors.">
                <Select aria-label="Embedder" data={catalog.models.embedder} value={draft.models.embedder ?? null} onChange={model('embedder')} />
              </Row>
              <Row label="Reranker" description="Orders search results.">
                <Select aria-label="Reranker" data={catalog.models.reranker} value={draft.models.reranker ?? null} onChange={model('reranker')} />
              </Row>
            </Rows>
          </Section>
        )}
      </TabPanel>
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
  const ready = useSettled(!!(view.data || view.error));
  if (view.error) return <Page title="Plans"><ErrorBlock error={view.error} onRetry={view.reload} /></Page>;
  if (!ready || !view.data) {
    if (id) return <PageLoading />;
    return <Page title="Plans" description="What each plan costs and allows."><TableSkeleton toolbar={false} rows={3} columns={['text', 'text', 'num', 'num', 'num', 'badge']} /></Page>;
  }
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
  const columns: Column<Row>[] = [
    { key: 'name', title: 'Plan', render: (r) => <Text size="sm" fw={500}>{r.plan.name}</Text> },
    { key: 'price', title: 'Price', render: (r) => <span className="tabular">{r.plan.price ? `${money(r.plan.price)} / month` : 'No charge'}</span> },
    { key: 'enabled', title: 'Enabled', render: (r) => <Switch aria-label={`Enable ${r.plan.name}`} checked={r.plan.enabled} onChange={(e) => flip(r, 'enabled', e.currentTarget.checked)} /> },
    { key: 'public', title: 'Public', render: (r) => <Switch aria-label={`Show ${r.plan.name}`} checked={r.plan.public} onChange={(e) => flip(r, 'public', e.currentTarget.checked)} /> },
    { key: 'subscribers', title: 'Organizations', render: (r) => <span className="tabular">{orgs.data ? r.subscribers : '—'}</span> },
    { key: 'stripe', title: 'Stripe', render: synced },
  ];
  return (
    <Page title="Plans" description="What each plan costs and allows."
      actions={(
        <>
          <ActionButton variant="default" leftSection={<RefreshCw size={16} />} onClick={sync}>Sync with Stripe</ActionButton>
          <Button leftSection={<Plus size={16} />} onClick={() => go('plans', 'new')}>New plan</Button>
        </>
      )}>
      <DataTable label="Plans" columns={columns} rows={rows} rowKey={(r) => r.id} onRowClick={(r) => go('plans', r.id)} />
    </Page>
  );
}
