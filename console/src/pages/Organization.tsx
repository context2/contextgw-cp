// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, NumberInput, Select, Text, TextInput } from '@mantine/core';
import { useEffect, useState } from 'react';
import { type Catalog, type OrgDetail, api, useApi } from '../api';
import { CodeBlock, Confirm, type ConfirmState, ErrorBlock, FormGrid, Page, Section, Summary, notify, useGo } from '../ui';
import { Loading } from '../ui/Loading';
import { Gauge, HANDLE, label, statusOf } from './shared';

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
      description="An organization keeps its own spaces, tokens and agents. It uses its parent’s plan until it is given its own.">
      <div className="split-form">
        <Section split title="Organization" description="Who it is and where it sits.">
          <FormGrid>
            <TextInput label="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })} data-autofocus />
            <TextInput label="Handle" description="Lower case letters, digits and hyphens" value={draft.org_id}
              error={draft.org_id && !HANDLE.test(draft.org_id) ? 'Not a valid handle' : undefined}
              onChange={(e) => setDraft({ ...draft, org_id: e.currentTarget.value })} />
            <Select label="Inside" data={orgs.map((o) => ({ value: o.org_id, label: o.name }))} value={draft.parent} allowDeselect={false}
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

function Edit({ tenant, org, catalog, reload }: { tenant: string; org: OrgDetail; catalog: Catalog; reload: () => void }) {
  const go = useGo();
  const [plan, setPlan] = useState(org.plan_id);
  const [limits, setLimits] = useState<Record<string, number | ''>>({});
  const [subject, setSubject] = useState('first-admin');
  const [role, setRole] = useState('admin');
  const [token, setToken] = useState('');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  useEffect(() => {
    setPlan(org.plan_id);
    setLimits(Object.fromEntries(catalog.limits.map((l) => [l, org.plan.limits[l] ?? ''])));
  }, [org, catalog]);
  const g = org.live.gauges ?? {};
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
    run: async () => { await notify(api(`/orgs/${key(org)}`, 'DELETE'), `Deleted ${org.name}`); go('tenant', tenant); },
  });
  return (
    <Page title={org.name} crumbs={[{ label: 'Tenants', to: ['tenants'] }, { label: tenant, to: ['tenant', tenant] }, { label: org.name }]}
      description={`${org.org_id} on ${org.gateway}.`}>
      <Summary perRow={3} items={[
        { label: 'Plan', info: 'The plan this organization uses.', value: org.plan_name },
        { label: 'Status', info: 'A suspended organization refuses every call.', value: statusOf(org.status) },
        { label: 'Sync', info: 'Whether the last push to the gateway worked.', value: org.synced ? 'Synced' : 'Not synced' },
      ]} />
      <div className="split-form">
        <Section split title="Usage" description="What it holds now, against its plan.">
          <div style={{ display: 'grid', gap: 14 }}>
            {[['spaces', 'Spaces'], ['documents', 'Documents'], ['tokens', 'Tokens']].map(([k, name]) => (
              <div key={k}><Text size="sm" mb={4}>{name}</Text><Gauge used={g[k]} cap={org.plan.limits[k]} /></div>
            ))}
            <div><Text size="sm" mb={4}>Searches today</Text><Gauge used={org.live.today?.searches} cap={org.plan.limits.searches_per_day} /></div>
          </div>
        </Section>
        <Section split title="Plan and limits" description="A limit set here wins over the plan’s own, until the plan is changed again.">
          <FormGrid>
            <Select label="Plan" data={Object.entries(catalog.plans).map(([value, p]) => ({ value, label: p.name }))} value={plan}
              allowDeselect={false} onChange={(v) => v && setPlan(v)} />
          </FormGrid>
          <div className="limit-grid" style={{ marginTop: 16 }}>
            {catalog.limits.map((l) => (
              <NumberInput key={l} label={label(l)} min={0} value={limits[l] ?? ''} onChange={(v) => setLimits({ ...limits, [l]: v === '' ? '' : Number(v) })} />
            ))}
          </div>
          <Group justify="flex-end" mt="md"><Button onClick={savePlan}>Save</Button></Group>
        </Section>
        <Section split title="Access" description="A token inside this organization, for its first administrator or an integration. It is shown once.">
          <FormGrid>
            <TextInput label="Subject" value={subject} onChange={(e) => setSubject(e.currentTarget.value)} />
            <Select label="Role" data={['admin', 'developer', 'member']} value={role} allowDeselect={false} onChange={(v) => v && setRole(v)} />
          </FormGrid>
          {token && <div style={{ marginTop: 16 }}><CodeBlock code={token} /></div>}
          <Group justify="flex-end" mt="md">
            <Button disabled={!/^[A-Za-z0-9._@-]{1,128}$/.test(subject)} onClick={mint}>Mint a token</Button>
          </Group>
        </Section>
        <Section split title="Status" description="Suspending refuses every call and keeps the data. Deleting removes it.">
          <Group gap={8}>
            <Button variant="default" onClick={flip}>{org.status === 'active' ? 'Suspend' : 'Reactivate'}</Button>
            <Button variant="default" color="red" onClick={remove}>Delete organization</Button>
          </Group>
        </Section>
      </div>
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
  if (!orgs.data || !catalog.data) return <Page title=""><Loading compact /></Page>;
  if (org === 'new') return <Add tenant={tenant} orgs={orgs.data.orgs} />;
  if (!found) return <Page title="Organization"><ErrorBlock error={`There is no organization called ${org}.`} /></Page>;
  return <Edit key={key(found)} tenant={tenant} org={found} catalog={catalog.data} reload={orgs.refresh} />;
}
