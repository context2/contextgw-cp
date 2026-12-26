// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { useEffect, useState } from 'react';
import { type Catalog, type OrgDetail, api, useApi } from '../api';
import { Lock, Play, Trash } from '../icons';
import {
  ActionButton, CodeBlock, Confirm, type ConfirmState, ErrorBlock, Facts, Page, Section, Stamp, notify, toast, useGo, useSaving,
} from '../ui';
import { Row, Rows } from '../ui/FormRows';
import { Button, NumberInput, SegmentedControl, Select, TextInput } from '../ui/kit';
import { PageLoading, SectionSkeleton, useSettled } from '../ui/Loading';
import { Amount } from '../ui/Stat';
import { StatusBadge } from '../ui/status';
import { PageTabs, TabPanel, useTab } from '../ui/Tabs';
import { HANDLE, billingStatus, label, statusOf } from './shared';

const key = (o: { gateway: string; org_id: string }) => `${o.gateway}:${o.org_id}`;

function Add({ tenant, orgs }: { tenant: string; orgs: OrgDetail[] }) {
  const go = useGo();
  const [draft, setDraft] = useState({ org_id: '', name: '', parent: tenant as string | null });
  const [saving, save] = useSaving();
  const create = async () => { if (await save(() => api('/orgs', 'POST', { ...draft, tenant }), `Created ${draft.name}`)) go('tenant', tenant); };
  return (
    <Page title="Add an Organization" crumbs={[{ label: 'Tenants', to: ['tenants'] }, { label: tenant, to: ['tenant', tenant] }, { label: 'Add an Organization' }]}
      description="Its own spaces, tokens and agents, on one plan." create saveLabel="Create Organization" onSave={create}
      onDiscard={() => go('tenant', tenant)} saving={saving} saveReady={HANDLE.test(draft.org_id) && !!draft.name.trim()}>
      <Section title="Organization" description="Who it is and where it sits.">
        <Rows>
          <Row label="Name" htmlFor="o-name" required>
            <TextInput id="o-name" aria-label="Name" value={draft.name} autoFocus onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })} />
          </Row>
          <Row label="Handle" description="Lowercase letters, digits and hyphens." htmlFor="o-handle" required>
            <TextInput id="o-handle" aria-label="Handle" value={draft.org_id}
              error={draft.org_id && !HANDLE.test(draft.org_id) ? 'Not a valid handle' : undefined}
              onChange={(e) => setDraft({ ...draft, org_id: e.currentTarget.value })} />
          </Row>
          <Row label="Inside" description="The organization it sits in.">
            <Select aria-label="Inside" value={draft.parent}
              data={[...(orgs.some((o) => o.org_id === tenant) ? [] : [{ value: tenant, label: 'At the Top' }]),
                ...orgs.map((o) => ({ value: o.org_id, label: o.name }))]}
              onChange={(v) => setDraft({ ...draft, parent: v })} />
          </Row>
        </Rows>
      </Section>
    </Page>
  );
}

const ORG_TABS = [
  { id: 'usage', label: 'Usage' }, { id: 'plan', label: 'Plan and Limits' }, { id: 'billing', label: 'Billing' },
  { id: 'access', label: 'Access' }, { id: 'features', label: 'Feature Overrides' },
];
const CHOICES = [{ value: 'plan', label: 'Plan' }, { value: 'true', label: 'On' }, { value: 'false', label: 'Off' }];

function Edit({ tenant, org, catalog, reload }: { tenant: string; org: OrgDetail; catalog: Catalog; reload: () => void }) {
  const go = useGo();
  const info = useApi<{ labels: Record<string, string> }>('/intelligence');
  const labels = info.data?.labels ?? {};
  const own = org.features ?? {};
  const seedLimits = () => Object.fromEntries(catalog.limits.map((l) => [l, org.plan.limits[l] ?? ''])) as Record<string, number | ''>;
  const seedSwitches = (): Record<string, string> => ({
    intelligence: own.intelligence === undefined ? 'plan' : String(own.intelligence),
    ...Object.fromEntries(Object.keys(labels).map((k) => [k, own.intelligence_features?.[k] === undefined ? 'plan' : String(own.intelligence_features[k])])),
  });
  const [plan, setPlan] = useState(org.plan_id);
  const [limits, setLimits] = useState(seedLimits);
  const [switches, setSwitches] = useState<Record<string, string>>(seedSwitches);
  const [subject, setSubject] = useState('');
  const [role, setRole] = useState('admin');
  const [token, setToken] = useState('');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [saving, save] = useSaving();
  const [tab, setTab] = useTab(ORG_TABS);
  // The drafts follow the organization and the switch labels as they arrive
  // oxlint-disable-next-line react/exhaustive-deps
  useEffect(() => { setPlan(org.plan_id); setLimits(seedLimits()); }, [org, catalog]);
  // oxlint-disable-next-line react/exhaustive-deps
  useEffect(() => setSwitches(seedSwitches()), [org, info.data]);
  const g = org.live.gauges ?? {};
  const bill = { status: 'none', renews_at: null as string | null, cancel_at: null as string | null, ...(org.billing ?? {}) };
  const planDirty = plan !== org.plan_id || JSON.stringify(limits) !== JSON.stringify(seedLimits());
  const featuresDirty = JSON.stringify(switches) !== JSON.stringify(seedSwitches());
  const savePlan = async () => {
    const body = { plan_id: plan, limits: Object.fromEntries(Object.entries(limits).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)])) };
    if (await save(() => api(`/orgs/${key(org)}`, 'PATCH', body), `Saved ${org.name}`)) reload();
  };
  const saveFeatures = async () => {
    const pick = (v: string) => v === 'true';
    const chosen = Object.fromEntries(Object.entries(switches).filter(([k, v]) => k !== 'intelligence' && v !== 'plan').map(([k, v]) => [k, pick(v)]));
    const body = { features: { reset: true, ...(switches.intelligence !== 'plan' ? { intelligence: pick(switches.intelligence) } : {}),
      ...(Object.keys(chosen).length ? { intelligence_features: chosen } : {}) } };
    if (await save(() => api(`/orgs/${key(org)}`, 'PATCH', body), `Saved overrides for ${org.name}`)) reload();
  };
  const mint = async () => {
    const out = await notify(api<{ token: string }>(`/orgs/${key(org)}/tokens`, 'POST', { subject, role }), 'Token minted');
    if (out) setToken(out.token);
  };
  const flip = async () => {
    if (await notify(api(`/orgs/${key(org)}`, 'PATCH', { status: org.status === 'active' ? 'suspended' : 'active' }),
      org.status === 'active' ? `Suspended ${org.name}` : `Reactivated ${org.name}`)) reload();
  };
  const remove = () => setConfirm({
    title: 'Delete this organization?', label: 'Delete', danger: true,
    body: `${org.name} is removed from the gateway with its spaces and their documents. It must have no organizations inside it.`,
    run: async () => {
      await api(`/orgs/${key(org)}`, 'DELETE');
      toast('success', `Deleted ${org.name}`);
      go('tenant', tenant);
    },
  });
  const crumbs = [
    { label: 'Tenants', to: ['tenants'] as [string] }, { label: tenant, to: ['tenant', tenant] as [string, string] }, { label: org.name },
  ];
  const plans = Object.entries(catalog.plans).map(([value, p]) => ({ value, label: p.name }));
  const edit = tab === 'plan'
    ? { onSave: savePlan, dirty: planDirty, onDiscard: () => { setPlan(org.plan_id); setLimits(seedLimits()); } }
    : tab === 'features' ? { onSave: saveFeatures, dirty: featuresDirty, onDiscard: () => setSwitches(seedSwitches()) } : {};
  const gauge = (k: string, cap?: number) => <Amount used={g[k]} cap={cap} />;
  return (
    <Page title={org.name} crumbs={crumbs} description="Its plan, usage, billing, access and features." saving={saving} {...edit}
      actions={!edit.onSave && (
        <>
          <ActionButton variant="default" onClick={flip} leftSection={org.status === 'active' ? <Lock size={16} /> : <Play size={16} />}>
            {org.status === 'active' ? 'Suspend' : 'Reactivate'}
          </ActionButton>
          <Button variant="default" color="red" leftSection={<Trash size={16} />} onClick={remove}>Delete</Button>
        </>
      )}
      lead={(
        <Section title="Details">
          <Facts cols items={[
            ['Handle', <span key="h" className="mono">{org.org_id}</span>],
            ['Gateway', org.gateway],
            ['Plan', org.plan_name],
            ['Status', statusOf(org.status)],
            ['Subscription', bill.status === 'none' ? 'None' : billingStatus(bill.status)],
            ['Sync', <StatusBadge key="s" tone={org.synced ? 'success' : 'danger'}>{org.synced ? 'Synced' : 'Not synced'}</StatusBadge>],
          ]} />
        </Section>
      )}
      tabs={<PageTabs id="organization" tabs={ORG_TABS} value={tab} onChange={setTab} />}>
      <TabPanel id="organization" value={tab}>
        {tab === 'usage' && (
          <Section title="Usage" description={org.live.error ?? 'What it holds now, against its plan.'}>
            <Facts items={[
              ['Spaces', gauge('spaces', org.plan.limits.spaces)],
              ['Documents', gauge('documents', org.plan.limits.documents)],
              ['Tokens', gauge('tokens', org.plan.limits.tokens)],
              ['Searches today', <Amount key="q" used={org.live.today?.searches} cap={org.plan.limits.searches_per_day} />],
              ['Skills', gauge('skills', org.plan.limits.skills)],
              ['Skill storage in MB', <Amount key="b" used={g.skill_bytes === undefined ? undefined : Math.round(g.skill_bytes / 1e6)}
                cap={org.plan.limits.skill_bytes ? Math.round(org.plan.limits.skill_bytes / 1e6) : org.plan.limits.skill_bytes} />],
            ]} />
          </Section>
        )}
        {tab === 'plan' && (
          <>
            <Section title="Plan and Limits" description="Limits set here override the plan.">
              <Rows>
                <Row label="Plan" description="Its price and default limits.">
                  <Select aria-label="Plan" data={plans} value={plan} onChange={(v) => v && setPlan(v)} />
                </Row>
                {catalog.limits.map((l) => (
                  <Row key={l} label={label(l)} description="Empty follows the plan." htmlFor={`limit-${l}`}>
                    <NumberInput id={`limit-${l}`} aria-label={label(l)} min={0} value={limits[l] ?? ''}
                      onChange={(v) => setLimits({ ...limits, [l]: v === '' ? '' : Number(v) })} />
                  </Row>
                ))}
              </Rows>
            </Section>
            <Section title="Models" description="What it embeds and reranks with.">
              <Facts items={[['Embedder', <span key="e" className="mono">{org.plan.models.embedder}</span>],
                ['Reranker', <span key="r" className="mono">{org.plan.models.reranker}</span>]]} />
            </Section>
          </>
        )}
        {tab === 'billing' && (
          <Section title="Billing" description="Its subscription, as Stripe last said.">
            <Facts items={[
              ['Status', bill.status === 'none' ? 'No subscription' : billingStatus(bill.status)],
              ['Renews', <Stamp key="r" iso={bill.renews_at} />],
              ['Ends', <Stamp key="e" iso={bill.cancel_at} />],
            ]} />
          </Section>
        )}
        {tab === 'access' && (
          <Section title="Access" description="A token for an administrator. Shown once."
            actions={<ActionButton disabled={!/^[A-Za-z0-9._@-]{1,128}$/.test(subject)} onClick={mint}>Mint a Token</ActionButton>}>
            <Rows>
              <Row label="Subject" description="Who the token signs in as." htmlFor="t-subject">
                <TextInput id="t-subject" aria-label="Subject" placeholder="first-admin" value={subject} onChange={(e) => setSubject(e.currentTarget.value)} />
              </Row>
              <Row label="Role" description="What the token may do.">
                <Select aria-label="Role" data={['admin', 'developer', 'member']} value={role} onChange={(v) => v && setRole(v)} />
              </Row>
            </Rows>
            {token && <CodeBlock code={token} />}
          </Section>
        )}
        {tab === 'features' && (
          <Section title="Feature Overrides" description="Switches set here win over its plan.">
            <Rows>
              {[['intelligence', 'Intelligence'] as [string, string], ...Object.entries(labels)].map(([k, name]) => (
                <Row key={k} label={name} description={k === 'intelligence' ? 'The whole intelligence layer.' : 'Plan follows the plan.'}>
                  <SegmentedControl value={switches[k] ?? 'plan'} onChange={(v) => setSwitches({ ...switches, [k]: v })} aria-label={name} data={CHOICES} fullWidth />
                </Row>
              ))}
            </Rows>
          </Section>
        )}
      </TabPanel>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}

// The organization page while it loads: its frame, crumbs and tabs, with the details and the open tab as skeletons
function Waiting({ tenant }: { tenant: string }) {
  const [tab, setTab] = useTab(ORG_TABS);
  return (
    <Page title="" crumbs={[{ label: 'Tenants', to: ['tenants'] }, { label: tenant, to: ['tenant', tenant] }, { label: '' }]}
      description="Its plan, usage, billing, access and features." lead={<SectionSkeleton rows={6} cols />}
      tabs={<PageTabs id="organization" tabs={ORG_TABS} value={tab} onChange={setTab} />}>
      <SectionSkeleton rows={5} />
    </Page>
  );
}

export default function Organization({ id }: { id?: string }) {
  const [tenant, org] = (id ?? '').split('/');
  const orgs = useApi<{ orgs: OrgDetail[] }>(tenant ? `/orgs?tenant=${encodeURIComponent(tenant)}&detail=true` : null);
  const catalog = useApi<Catalog>('/catalog');
  const found = orgs.data?.orgs.find((o) => o.org_id === org);
  const ready = useSettled(!!((orgs.data && catalog.data) || orgs.error || catalog.error));
  if (orgs.error || catalog.error) return <Page title="Organization"><ErrorBlock error={(orgs.error ?? catalog.error)!} onRetry={() => { orgs.reload(); catalog.reload(); }} /></Page>;
  if (!ready || !orgs.data || !catalog.data) return org === 'new' ? <PageLoading /> : <Waiting tenant={tenant} />;
  if (org === 'new') return <Add tenant={tenant} orgs={orgs.data.orgs} />;
  if (!found) return <Page title="Organization"><ErrorBlock title="Organization Not Found" error={`There is no organization called ${org}. Go back to the tenant to see its organizations.`} /></Page>;
  return <Edit key={key(found)} tenant={tenant} org={found} catalog={catalog.data} reload={orgs.refresh} />;
}
