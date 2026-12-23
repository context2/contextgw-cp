// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button, Group, NumberInput, Select, Switch, Table, Tabs, Text } from '@mantine/core';
import { useEffect, useMemo, useState } from 'react';
import { type Catalog, type Org, api, useApi } from '../api';
import { ActionButton, type Column, DataTable, EmptyBlock, ErrorBlock, Facts, ListShell, Page, Section, Summary, notify, useGo, useListing } from '../ui';
import { type Stack, StackedBars } from '../ui/Bars';
import { Loading } from '../ui/Loading';
import { money, num } from './shared';

interface GatewayIntel {
  available: boolean; error: string | null; enabled?: boolean; provider?: { type?: string; model?: string };
  features?: Record<string, boolean>; opt_in?: string[]; policy_version?: string; policies?: Record<string, Record<string, unknown>>;
  by_type?: Record<string, { decisions?: number; latency_p95_ms?: number }>; settings?: Record<string, number | string>;
}
interface Usage {
  org_key: string; org_name: string; tenant: string; plan_id: string; day: string; intelligence_calls: number;
  intelligence_tokens: number; context_tokens: number; cost_usd: number;
}
interface Data {
  gateways: Record<string, GatewayIntel>; labels: Record<string, string>;
  plans: Record<string, { name: string; intelligence: boolean; intelligence_features: Record<string, boolean> }>;
  overrides: { key: string; name: string; tenant: string; plan_id: string; features: Org['features'] }[];
  usage: Usage[];
}

const TABS = [{ id: 'usage', label: 'Usage' }, { id: 'features', label: 'Features' }, { id: 'overrides', label: 'Overrides' },
  { id: 'policies', label: 'Policies' }, { id: 'settings', label: 'Settings' }];
const today = () => new Date().toISOString().slice(0, 10);

function UsageTab({ data, catalog }: { data: Data; catalog: Catalog }) {
  const go = useGo();
  const days = [...new Set(data.usage.map((u) => u.day))].sort();
  const totals = useMemo(() => {
    const by = new Map<string, Usage & { tokens30: number; cost30: number; calls_today: number }>();
    data.usage.forEach((u) => {
      const held = by.get(u.org_key) ?? { ...u, tokens30: 0, cost30: 0, calls_today: 0 };
      held.tokens30 += u.intelligence_tokens;
      held.cost30 += u.cost_usd;
      if (u.day === today()) held.calls_today += u.intelligence_calls;
      by.set(u.org_key, held);
    });
    return [...by.values()];
  }, [data.usage]);
  const top = [...totals].sort((a, b) => b.tokens30 - a.tokens30).slice(0, 5).map((t) => t.org_name);
  const series = totals.length > 5 ? [...top, 'Other'] : top;
  const stacks: Stack[] = days.map((day) => {
    const parts: Record<string, number> = {};
    data.usage.filter((u) => u.day === day).forEach((u) => {
      const name = top.includes(u.org_name) ? u.org_name : 'Other';
      parts[name] = (parts[name] ?? 0) + u.intelligence_tokens;
    });
    return { label: day, parts };
  });
  const list = useListing(totals, { search: (t) => [t.org_name, t.tenant, t.plan_id], sorts: { tokens: (t) => t.tokens30, cost: (t) => t.cost30 }, sort: ['tokens', 'desc'], pageSize: 25 });
  const columns: Column<(typeof totals)[number]>[] = [
    { key: 'org', title: 'Organization', render: (t) => <Text size="sm" fw={600}>{t.org_name}</Text> },
    { key: 'tenant', title: 'Tenant', render: (t) => <a href={`/tenant/${t.tenant}`} onClick={(e) => { e.preventDefault(); go('tenant', t.tenant); }}>{t.tenant}</a> },
    { key: 'plan', title: 'Plan', render: (t) => catalog.plans[t.plan_id]?.name ?? t.plan_id },
    { key: 'calls', title: 'Calls today', align: 'right', render: (t) => <span className="tabular">{num(t.calls_today)} / {num(catalog.plans[t.plan_id]?.limits.intelligence_calls_per_day)}</span> },
    { key: 'tokens', title: 'Tokens (30 d)', sortable: true, align: 'right', render: (t) => <span className="tabular">{num(t.tokens30)}</span> },
    { key: 'cost', title: 'Cost', sortable: true, align: 'right', render: (t) => <span className="tabular">{money(t.cost30)}</span> },
  ];
  const now = data.usage.filter((u) => u.day === today());
  return (
    <>
      <Summary perRow={3} items={[
        { label: 'Calls today', info: 'Intelligence decisions made today, every organization.', value: num(now.reduce((n, u) => n + u.intelligence_calls, 0)) },
        { label: 'Provider tokens today', info: 'Tokens the provider was asked for today.', value: num(now.reduce((n, u) => n + u.intelligence_tokens, 0)) },
        { label: 'Estimated cost', info: 'The last 30 days, at the gateway’s price per million tokens.', value: money(data.usage.reduce((n, u) => n + u.cost_usd, 0)) },
      ]} />
      {totals.length > 0 && <Section title="Provider tokens per day" description="The five biggest organizations, then the rest."><StackedBars stacks={stacks} series={series} unit=" tokens" /></Section>}
      <ListShell state={{ loading: false, count: totals.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
        placeholder="Search organizations" empty={{ art: 'traces', title: 'No usage yet', description: 'Usage appears once agents ask.',
          action: <Button variant="default" onClick={() => go('intelligence', 'features')}>Open features</Button> }}>
        <DataTable label="Intelligence usage" columns={columns} rows={totals} listing={list} rowKey={(t) => t.org_key} />
      </ListShell>
    </>
  );
}

function FeaturesTab({ data, catalog, reload }: { data: Data; catalog: Catalog; reload: () => void }) {
  const gateways = Object.entries(data.gateways).filter(([, g]) => g.available);
  const setGateway = async (gid: string, feature: string, on: boolean) => {
    if (await notify(api(`/intelligence/${gid}/features`, 'PUT', { features: { [feature]: on } }), `${data.labels[feature]} ${on ? 'on' : 'off'} on ${gid}`, 'Saving\u2026')) reload();
  };
  const setPlan = async (pid: string, feature: string, on: boolean) => {
    const plan = catalog.plans[pid];
    const features = { ...plan.features, intelligence_features: { ...(plan.features.intelligence_features ?? {}), [feature]: on } };
    if (await notify(api(`/plans/${pid}`, 'PUT', { ...plan, features }), `${data.labels[feature]} ${on ? 'on' : 'off'} for ${plan.name}`, 'Saving\u2026')) reload();
  };
  return (
    <Section title="Features" description="Gateway switches, then each plan's own.">
      {Object.values(data.gateways).some((g) => !g.available) && <Alert color="gray" variant="light" mb="md">Gateways before adapter 3 are managed on the gateway itself.</Alert>}
      <div className="table-wrap">
        <Table.ScrollContainer minWidth={0} type="native">
          <Table aria-label="Feature switches">
            <Table.Thead><Table.Tr>
              <Table.Th>Feature</Table.Th>
              {gateways.map(([gid]) => <Table.Th key={gid}>Gateway {gid}</Table.Th>)}
              {Object.entries(data.plans).map(([pid, p]) => <Table.Th key={pid}>{p.name}</Table.Th>)}
            </Table.Tr></Table.Thead>
            <Table.Tbody>
              {Object.entries(data.labels).map(([k, name]) => (
                <Table.Tr key={k}>
                  <Table.Td><Text size="sm">{name}</Text></Table.Td>
                  {gateways.map(([gid, g]) => (
                    <Table.Td key={gid}><Switch aria-label={`${name} on ${gid}`} checked={!!g.features?.[k]} onChange={(e) => setGateway(gid, k, e.currentTarget.checked)} /></Table.Td>
                  ))}
                  {Object.entries(data.plans).map(([pid, p]) => (
                    <Table.Td key={pid}><Switch aria-label={`${name} for ${p.name}`} disabled={!p.intelligence} checked={p.intelligence && p.intelligence_features[k] !== false}
                      onChange={(e) => setPlan(pid, k, e.currentTarget.checked)} /></Table.Td>
                  ))}
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </div>
    </Section>
  );
}

function OverridesTab({ data }: { data: Data }) {
  const go = useGo();
  const orgs = useApi<{ orgs: Org[] }>('/orgs');
  const [pick, setPick] = useState<string | null>(null);
  const on = (f: Org['features']) => [
    ...(f?.intelligence !== undefined ? [`Intelligence ${f.intelligence ? 'on' : 'off'}`] : []),
    ...Object.entries(f?.intelligence_features ?? {}).map(([k, v]) => `${data.labels[k] ?? k} ${v ? 'on' : 'off'}`),
  ].join(' · ');
  const target = orgs.data?.orgs.find((o) => `${o.gateway}:${o.org_id}` === pick);
  const columns: Column<Data['overrides'][number]>[] = [
    { key: 'name', title: 'Organization', render: (o) => <Text size="sm" fw={600}>{o.name}</Text> },
    { key: 'tenant', title: 'Tenant', render: (o) => o.tenant },
    { key: 'plan', title: 'Plan', render: (o) => data.plans[o.plan_id]?.name ?? o.plan_id },
    { key: 'switches', title: 'Overrides', render: (o) => <Text size="xs" c="dimmed">{on(o.features)}</Text> },
  ];
  return (
    <Section title="Overrides" description="Organizations whose switches differ from their plan."
      actions={(
        <Group gap={8} wrap="nowrap">
          <Select aria-label="Organization" placeholder="Choose an organization" searchable w={240} value={pick} onChange={setPick}
            data={(orgs.data?.orgs ?? []).map((o) => ({ value: `${o.gateway}:${o.org_id}`, label: `${o.name} (${o.tenant})` }))} />
          <Button disabled={!target} onClick={() => target && go('organization', `${target.tenant}/${target.org_id}`)}>Add override</Button>
        </Group>
      )}>
      {data.overrides.length ? (
        <DataTable label="Overrides" columns={columns} rows={data.overrides} rowKey={(o) => o.key}
          onRowClick={(o) => go('organization', `${o.tenant}/${o.key.split(':')[1]}`)} />
      // copy-ok: the Add override action sits in this section's header
      ) : <EmptyBlock art="guardrails" title="No overrides yet" description="Every organization follows its plan." />}
    </Section>
  );
}

function Policies({ gid, g, reload }: { gid: string; g: GatewayIntel; reload: () => void }) {
  const [draft, setDraft] = useState<Record<string, number | ''>>({});
  useEffect(() => {
    setDraft(Object.fromEntries(Object.entries(g.policies ?? {}).map(([t, p]) => [t, typeof p.threshold === 'number' ? p.threshold : ''])));
  }, [g]);
  const save = async () => {
    const policies = Object.fromEntries(Object.entries(draft).filter(([, v]) => v !== '').map(([t, v]) => [t, { threshold: Number(v) }]));
    if (await notify(api(`/intelligence/${gid}/policies`, 'PUT', { policies }), `Saved policies on ${gid}`)) reload();
  };
  return (
    <Section title={`Gateway ${gid}`} description={`Policy version ${g.policy_version ?? '—'}.`}>
      <div className="limit-grid">
        {Object.keys(draft).map((t) => (
          <NumberInput key={t} label={`${t} threshold`} min={0} max={1} step={0.05} decimalScale={2} value={draft[t]}
            description={g.by_type?.[t] ? `${num(g.by_type[t].decisions)} decisions` : undefined}
            onChange={(v) => setDraft({ ...draft, [t]: v === '' ? '' : Number(v) })} />
        ))}
      </div>
      <Group justify="flex-end" mt="md"><ActionButton disabled={!Object.keys(draft).length} onClick={save}>Save</ActionButton></Group>
    </Section>
  );
}

export default function Intelligence({ id }: { id?: string }) {
  const go = useGo();
  const view = useApi<Data>('/intelligence');
  const catalog = useApi<Catalog>('/catalog');
  const tab = TABS.some((t) => t.id === id) ? id! : 'usage';
  const tabs = (
    <Tabs value={tab} onChange={(v) => v && go('intelligence', v === 'usage' ? undefined : v)}>
      <Tabs.List>{TABS.map((t) => <Tabs.Tab key={t.id} value={t.id}>{t.label}</Tabs.Tab>)}</Tabs.List>
    </Tabs>
  );
  const d = view.data;
  const error = view.error ?? catalog.error;
  const reload = () => { view.refresh(); catalog.refresh(); };
  const live = d ? Object.entries(d.gateways) : [];
  return (
    <Page title="Intelligence" description="Provider use, switches and policies per plan." tabs={tabs}>
      {error ? <ErrorBlock error={error} /> : !d || !catalog.data ? <Loading /> : (
        <>
          {tab === 'usage' && <UsageTab data={d} catalog={catalog.data} />}
          {tab === 'features' && <FeaturesTab data={d} catalog={catalog.data} reload={reload} />}
          {tab === 'overrides' && <OverridesTab data={d} />}
          {tab === 'policies' && live.filter(([, g]) => g.available).map(([gid, g]) => <Policies key={gid} gid={gid} g={g} reload={reload} />)}
          {tab === 'settings' && live.map(([gid, g]) => (
            <Section key={gid} title={`Gateway ${gid}`} description="Read from the gateway. Operators only.">
              {g.available ? (
                <Facts items={[
                  ['Intelligence', g.enabled ? 'On' : 'Off'],
                  ['Provider', g.provider?.type ?? '—'],
                  ['Model', <span key="m" className="mono">{g.provider?.model ?? '—'}</span>],
                  ['Cache TTL', g.settings?.cache_ttl !== undefined ? `${g.settings.cache_ttl} s` : '—'],
                  ['Price per million tokens', g.settings?.price_per_million !== undefined ? money(Number(g.settings.price_per_million)) : '—'],
                ]} />
              ) : <Text size="sm" c="dimmed">{g.error ?? 'This gateway does not report its intelligence yet.'}</Text>}
            </Section>
          ))}
          {tab === 'policies' && !live.some(([, g]) => g.available) && <Text size="sm" c="dimmed">No gateway reports its policies yet.</Text>}
        </>
      )}
    </Page>
  );
}
