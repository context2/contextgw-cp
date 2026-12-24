// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, NumberInput, SegmentedControl, Select, Text, TextInput } from '@mantine/core';
import { useEffect, useState } from 'react';
import { type Catalog, type OrgDetail, api, useApi } from '../api';
import { Lock, Play, Trash } from '../icons';
import {
  ActionButton, CodeBlock, Confirm, type ConfirmState, ErrorBlock, Facts, FormGrid, Page, Section, Stamp, Summary,
  notify, toast, useGo,
} from '../ui';
import { PageLoading } from '../ui/Loading';
import { PageTabs, TabPanel, useTab } from '../ui/Tabs';
import { StatusBadge } from '../ui/status';
import { Stat, StatGrid } from '../ui/Stat';
import { HANDLE, billingStatus, label, statusOf } from './shared';

const key = (o: { gateway: string; org_id: string }) => `${o.gateway}:${o.org_id}`;

function Add({ tenant, orgs }: { tenant: string; orgs: OrgDetail[] }) {
  const go = useGo();
  const [draft, setDraft] = useState({ org_id: '', name: '', parent: tenant as string | null });
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    if (await notify(api('/orgs', 'POST', { ...draft, tenant }), `Created ${draft.name}`)) go('tenant', tenant);
    setBusy(false);
  };
  return (
    <Page title="Add an organization" crumbs={[{ label: 'Tenants', to: ['tenants'] }, { label: tenant, to: ['tenant', tenant] }, { label: 'New organization' }]}
      description="Its own spaces, tokens and agents.">
      <div className="split-form">
        <Section split title="Organization" description="Who it is and where it sits.">
          <FormGrid>
            <TextInput label="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })} data-autofocus />
            <TextInput label="Handle" description="Lower case letters, digits and hyphens" value={draft.org_id}
              error={draft.org_id && !HANDLE.test(draft.org_id) ? 'Not a valid handle' : undefined}
              onChange={(e) => setDraft({ ...draft, org_id: e.currentTarget.value })} />
            <Select label="Inside" allowDeselect={false} value={draft.parent}
              data={[...(orgs.some((o) => o.org_id === tenant) ? [] : [{ value: tenant, label: 'At the top' }]),
                ...orgs.map((o) => ({ value: o.org_id, label: o.name }))]}
              onChange={(v) => setDraft({ ...draft, parent: v })} />
          </FormGrid>
        </Section>
      </div>
      <Group justify="flex-end" gap={8}>
        <Button variant="default" onClick={() => go('tenant', tenant)}>Cancel</Button>
        <Button loading={busy} disabled={!HANDLE.test(draft.org_id) || !draft.name.trim()} onClick={create}>Create organization</Button>
      </Group>
    </Page>
  );
}

// This organization's own intelligence switches; a switch left on Plan follows the plan
function Overrides({ org, onSaved }: { org: OrgDetail; onSaved: () => void }) {
  const info = useApi<{ labels: Record<string, string> }>('/intelligence');
  const own = org.features ?? {};
  const [draft, setDraft] = useState<Record<string, string>>({});
  useEffect(() => {
    setDraft({ intelligence: own.intelligence === undefined ? 'plan' : String(own.intelligence),
      ...Object.fromEntries(Object.keys(info.data?.labels ?? {}).map((k) => [k, own.intelligence_features?.[k] === undefined ? 'plan' : String(own.intelligence_features[k])])) });
  // own is read from org, which is the dependency
  // oxlint-disable-next-line react/exhaustive-deps
  }, [org, info.data]);
  const save = async () => {
    const pick = (v: string) => v === 'true';
    const switches = Object.fromEntries(Object.entries(draft).filter(([k, v]) => k !== 'intelligence' && v !== 'plan').map(([k, v]) => [k, pick(v)]));
    const body = { features: { reset: true, ...(draft.intelligence !== 'plan' ? { intelligence: pick(draft.intelligence) } : {}),
      ...(Object.keys(switches).length ? { intelligence_features: switches } : {}) } };
    if (await notify(api(`/orgs/${key(org)}`, 'PATCH', body), `Saved overrides for ${org.name}`)) onSaved();
  };
  const choice = (k: string, name: string) => (
    <SegmentedControl key={k} size="xs" value={draft[k] ?? 'plan'} onChange={(v) => setDraft({ ...draft, [k]: v })} aria-label={name}
      data={[{ value: 'plan', label: 'Plan' }, { value: 'true', label: 'On' }, { value: 'false', label: 'Off' }]} />
  );
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {[['intelligence', 'Intelligence'] as [string, string], ...Object.entries(info.data?.labels ?? {})].map(([k, name]) => (
        <Group key={k} justify="space-between" wrap="nowrap"><Text size="sm">{name}</Text>{choice(k, name)}</Group>
      ))}
      <Group justify="flex-end" mt="sm"><ActionButton onClick={save}>Save overrides</ActionButton></Group>
    </div>
  );
}

const ORG_TABS = [
  { id: 'usage', label: 'Usage' }, { id: 'plan', label: 'Plan and models' }, { id: 'billing', label: 'Billing' },
  { id: 'access', label: 'Access' }, { id: 'features', label: 'Feature overrides' },
];

function Edit({ tenant, org, catalog, reload }: { tenant: string; org: OrgDetail; catalog: Catalog; reload: () => void }) {
  const go = useGo();
  const [plan, setPlan] = useState(org.plan_id);
  const [limits, setLimits] = useState<Record<string, number | ''>>({});
  const [subject, setSubject] = useState('first-admin');
  const [role, setRole] = useState('admin');
  const [token, setToken] = useState('');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [tab, setTab] = useTab(ORG_TABS);
  useEffect(() => {
    setPlan(org.plan_id);
    setLimits(Object.fromEntries(catalog.limits.map((l) => [l, org.plan.limits[l] ?? ''])));
  }, [org, catalog]);
  const g = org.live.gauges ?? {};
  const bill = { status: 'none', renews_at: null as string | null, cancel_at: null as string | null, ...(org.billing ?? {}) };
  const savePlan = async () => {
    const body = { plan_id: plan, limits: Object.fromEntries(Object.entries(limits).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)])) };
    if (await notify(api(`/orgs/${key(org)}`, 'PATCH', body), `Saved ${org.name}`)) reload();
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
    { label: 'Tenants', to: ['tenants'] as [string] }, { label: tenant, to: ['tenant', tenant] as [string, string] },
    { label: org.name },
  ];
  const plans = Object.entries(catalog.plans).map(([value, p]) => ({ value, label: p.name }));
  return (
    <Page title={org.name} crumbs={crumbs} description={`${org.org_id} on ${org.gateway}.`}
      actions={(
        <>
          <ActionButton variant="default" onClick={flip}
            leftSection={org.status === 'active' ? <Lock size={14} /> : <Play size={14} />}>
            {org.status === 'active' ? 'Suspend' : 'Reactivate'}
          </ActionButton>
          <Button variant="default" color="red" leftSection={<Trash size={14} />} onClick={remove}>Delete</Button>
        </>
      )}
      lead={(
        <Summary perRow={4} items={[
          { label: 'Plan', info: 'The plan this organization uses.', value: org.plan_name },
          { label: 'Status', info: 'A suspended organization refuses every call.', value: statusOf(org.status) },
          { label: 'Subscription', info: 'Its subscription state, set by Stripe.',
            value: bill.status === 'none' ? 'None' : billingStatus(bill.status) },
          { label: 'Sync', info: 'Whether the last push to the gateway worked.',
            value: (
              <StatusBadge tone={org.synced ? 'success' : 'danger'}>{org.synced ? 'Synced' : 'Not synced'}</StatusBadge>) },
        ]} />
      )}
      tabs={<PageTabs id="organization" tabs={ORG_TABS} value={tab} onChange={setTab} />}>
      <TabPanel id="organization" value={tab}>
        {tab === 'usage' && (
          <Section title="Usage" description="What it holds now, against its plan.">
            {org.live.error && <Text size="sm" c="dimmed" mb="md">The gateway did not answer: {org.live.error}</Text>}
            <StatGrid>
              {[['spaces', 'Spaces'], ['documents', 'Documents'], ['tokens', 'Tokens']].map(([k, name]) => (
                <Stat key={k} label={name} used={g[k]} cap={org.plan.limits[k]} />
              ))}
              <Stat label="Searches today" used={org.live.today?.searches} cap={org.plan.limits.searches_per_day} />
              <Stat label="Skills" used={g.skills} cap={org.plan.limits.skills} />
              <Stat label="Skill storage" used={g.skill_bytes === undefined ? undefined : Math.round(g.skill_bytes / 1e6)}
                cap={org.plan.limits.skill_bytes ? Math.round(org.plan.limits.skill_bytes / 1e6) : org.plan.limits.skill_bytes}
                hint="MB" />
            </StatGrid>
          </Section>
        )}
        {tab === 'plan' && (
          <div className="split-form">
            <Section split title="Plan and limits" description="Limits set here override the plan.">
              <FormGrid>
                <Select label="Plan" data={plans} value={plan} allowDeselect={false}
                  onChange={(v) => v && setPlan(v)} />
              </FormGrid>
              <div className="limit-grid" style={{ marginTop: 16 }}>
                {catalog.limits.map((l) => (
                  <NumberInput key={l} label={label(l)} min={0} value={limits[l] ?? ''}
                    onChange={(v) => setLimits({ ...limits, [l]: v === '' ? '' : Number(v) })} />
                ))}
              </div>
              <Group justify="flex-end" mt="md"><ActionButton onClick={savePlan}>Save</ActionButton></Group>
            </Section>
            <Section split title="Models" description="What it embeds and reranks with.">
              <Facts items={[['Embedder', <span key="e" className="mono">{org.plan.models.embedder}</span>],
                ['Reranker', <span key="r" className="mono">{org.plan.models.reranker}</span>]]} />
            </Section>
          </div>
        )}
        {tab === 'billing' && (
          <Section title="Billing" description="Its subscription, as Stripe last said.">
            <Facts items={[
              ['Status', bill.status === 'none' ? 'No subscription' : billingStatus(bill.status)],
              ['Renews', <Stamp iso={bill.renews_at} />],
              ['Ends', <Stamp iso={bill.cancel_at} />],
            ]} />
          </Section>
        )}
        {tab === 'access' && (
          <Section title="Access" description="A token for an administrator. Shown once.">
            <FormGrid>
              <TextInput label="Subject" value={subject} onChange={(e) => setSubject(e.currentTarget.value)} />
              <Select label="Role" data={['admin', 'developer', 'member']} value={role} allowDeselect={false}
                onChange={(v) => v && setRole(v)} />
            </FormGrid>
            {token && <div style={{ marginTop: 16 }}><CodeBlock code={token} /></div>}
            <Group justify="flex-end" mt="md">
              <ActionButton disabled={!/^[A-Za-z0-9._@-]{1,128}$/.test(subject)} onClick={mint}>
                Mint a token
              </ActionButton>
            </Group>
          </Section>
        )}
        {tab === 'features' && (
          <Section title="Feature overrides" description="Switches set here win over its plan.">
            <Overrides org={org} onSaved={reload} />
          </Section>
        )}
      </TabPanel>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}

export default function Organization({ id }: { id?: string }) {
  const [tenant, org] = (id ?? '').split('/');
  const orgs = useApi<{ orgs: OrgDetail[] }>(tenant ? `/orgs?tenant=${encodeURIComponent(tenant)}&detail=true` : null);
  const catalog = useApi<Catalog>('/catalog');
  const found = orgs.data?.orgs.find((o) => o.org_id === org);
  if (orgs.error || catalog.error) return <Page title="Organization"><ErrorBlock error={(orgs.error ?? catalog.error) as string} /></Page>;
  if (!orgs.data || !catalog.data) return <PageLoading />;
  if (org === 'new') return <Add tenant={tenant} orgs={orgs.data.orgs} />;
  if (!found) return <Page title="Organization"><ErrorBlock error={`There is no organization called ${org}.`} /></Page>;
  return <Edit key={key(found)} tenant={tenant} org={found} catalog={catalog.data} reload={orgs.refresh} />;
}
