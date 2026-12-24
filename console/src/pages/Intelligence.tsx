// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Badge, Button, Group, NumberInput, Select, SimpleGrid, Switch, Table, Tabs, Text, Tooltip } from '@mantine/core';
import { useEffect, useMemo, useState } from 'react';
import { type Catalog, type Org, api, useApi } from '../api';
import { ActionButton, type Column, DataTable, EmptyBlock, ErrorBlock, Facts, ListShell, Page, Section, Summary, notify, useGo, useListing } from '../ui';
import { type Stack, StackedBars } from '../ui/Bars';
import { Loading } from '../ui/Loading';
import { money, num, orgOptions } from './shared';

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

// Not tied to a plan's intelligence: it is on for every plan unless an operator turns it off
const EVERY_PLAN = 'playground_insights';
const TABS = [{ id: 'usage', label: 'Usage' }, { id: 'features', label: 'Features' }, { id: 'overrides', label: 'Overrides' },
  { id: 'policies', label: 'Policies' }, { id: 'settings', label: 'Settings' }];
const today = () => new Date().toISOString().slice(0, 10);
const onGateway = (gid: string) => (key: string) => key.startsWith(`${gid}:`);

// One short line per feature, shown under its name
const ABOUT: Record<string, string> = {
  context_discovery: 'Send a question to the right spaces.',
  document_classification: 'Suggest a kind and owner per document.',
  retrieval_scoring: 'Rate how well each passage fits.',
  agent_routing: 'Suggest which agent should take a task.',
  source_routing: 'Choose which sources to search first.',
  query_rewrite: 'Rewrite a question so search finds more.',
  rerank: 'Reorder search results by relevance score.',
  query_intent: 'Work out what a question is after.',
  memory_curation: 'Decide which memories are worth keeping.',
  personalization: 'Tailor results to the caller’s own memories.',
  skill_review: 'Check new skills for risky instructions.',
  skill_recommendation: 'Suggest the best skills for a task.',
  skill_quality: 'Find duplicate, stale or vague skills.',
  skill_describe: 'Suggest a clearer skill description.',
  playground_insights: 'Explain each Playground search. On every plan.',
};

// Policy thresholds, grouped by what they guard; a key no group names lands in Other
const GROUPS: { title: string; about: string; keys: string[] }[] = [
  { title: 'Answer quality', about: 'How sure an answer must be to stand.', keys: ['evidence_validation', 'judge', 'consistency', 'contradiction'] },
  { title: 'Retrieval', about: 'How passages and sources are picked and ranked.',
    keys: ['retrieval_relevance', 'query_intent', 'query_expansion', 'freshness', 'source_trust', 'memory_curation'] },
  { title: 'Safety', about: 'When to stop or ask for review.', keys: ['security_assessment', 'tool_gate', 'guard_opinion'] },
  { title: 'Routing', about: 'Where questions and tasks are sent.', keys: ['context_routing', 'agent_routing', 'source_selection'] },
  { title: 'Documents', about: 'How documents are sorted and retired.', keys: ['document_classification', 'lifecycle'] },
];
const NAMES: Record<string, string> = {
  evidence_validation: 'Evidence check', contradiction: 'Contradictions', retrieval_relevance: 'Retrieval relevance',
  security_assessment: 'Security check', lifecycle: 'Document lifecycle', source_selection: 'Source selection',
};
const human = (key: string) => NAMES[key] ?? (key.charAt(0).toUpperCase() + key.slice(1)).replaceAll('_', ' ');

const STORED = 'cp.intelligence.gateway';
const remembered = () => {
  try { return new URLSearchParams(window.location.search).get('gateway') ?? window.localStorage.getItem(STORED); } catch { return null; }
};
// The URL and this browser keep the chosen gateway, so a reload or a shared link opens the same one
const remember = (gid: string) => {
  try { window.localStorage.setItem(STORED, gid); } catch { /* storage off: the URL still carries it */ }
  window.history.replaceState(window.history.state, '', `${window.location.pathname}?gateway=${encodeURIComponent(gid)}`);
};

function UsageTab({ data, catalog, gid }: { data: Data; catalog: Catalog; gid: string }) {
  const go = useGo();
  const rows = useMemo(() => data.usage.filter((u) => onGateway(gid)(u.org_key)), [data.usage, gid]);
  const days = [...new Set(rows.map((u) => u.day))].sort();
  const totals = useMemo(() => {
    const by = new Map<string, Usage & { tokens30: number; cost30: number; calls_today: number }>();
    rows.forEach((u) => {
      const held = by.get(u.org_key) ?? { ...u, tokens30: 0, cost30: 0, calls_today: 0 };
      held.tokens30 += u.intelligence_tokens;
      held.cost30 += u.cost_usd;
      if (u.day === today()) held.calls_today += u.intelligence_calls;
      by.set(u.org_key, held);
    });
    return [...by.values()];
  }, [rows]);
  const top = [...totals].sort((a, b) => b.tokens30 - a.tokens30).slice(0, 5).map((t) => t.org_name);
  const series = totals.length > 5 ? [...top, 'Other'] : top;
  const stacks: Stack[] = days.map((day) => {
    const parts: Record<string, number> = {};
    rows.filter((u) => u.day === day).forEach((u) => {
      const name = top.includes(u.org_name) ? u.org_name : 'Other';
      parts[name] = (parts[name] ?? 0) + u.intelligence_tokens;
    });
    return { label: day, parts };
  });
  const list = useListing(totals, { search: (t) => [t.org_name, t.tenant, t.plan_id], sorts: { tokens: (t) => t.tokens30, cost: (t) => t.cost30 }, sort: ['tokens', 'desc'], pageSize: 25 });
  const columns: Column<(typeof totals)[number]>[] = [
    { key: 'org', title: 'Organization', render: (t) => (
      <><Text size="sm" fw={600}>{t.org_name}</Text>
        <a style={{ fontSize: 12 }} href={`/tenant/${t.tenant}`}
          onClick={(e) => { e.preventDefault(); go('tenant', t.tenant); }}>{t.tenant}</a></>) },
    { key: 'plan', title: 'Plan', render: (t) => catalog.plans[t.plan_id]?.name ?? t.plan_id },
    { key: 'calls', title: 'Calls today', align: 'right', render: (t) => <span className="tabular">{num(t.calls_today)} / {num(catalog.plans[t.plan_id]?.limits.intelligence_calls_per_day)}</span> },
    { key: 'tokens', title: 'Tokens (30 d)', sortable: true, align: 'right', render: (t) => <span className="tabular">{num(t.tokens30)}</span> },
    { key: 'cost', title: 'Cost', sortable: true, align: 'right', render: (t) => <span className="tabular">{money(t.cost30)}</span> },
  ];
  const now = rows.filter((u) => u.day === today());
  return (
    <>
      <Summary perRow={3} items={[
        { label: 'Calls today', info: 'Intelligence decisions made today on this gateway.', value: num(now.reduce((n, u) => n + u.intelligence_calls, 0)) },
        { label: 'Provider tokens today', info: 'Tokens the provider was asked for today.', value: num(now.reduce((n, u) => n + u.intelligence_tokens, 0)) },
        { label: 'Estimated cost', info: 'The last 30 days, at the gateway’s price per million tokens.', value: money(rows.reduce((n, u) => n + u.cost_usd, 0)) },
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

function Managed({ g }: { g: GatewayIntel }) {
  return <Alert color="gray" variant="light">{g.error ?? 'This gateway is managed on the gateway itself.'}</Alert>;
}

function FeaturesTab({ data, catalog, gid, reload }: { data: Data; catalog: Catalog; gid: string; reload: () => void }) {
  const g = data.gateways[gid];
  const [shown, setShown] = useState<Record<string, boolean>>({});  // a switch flipped and not yet read back
  const [busy, setBusy] = useState<Set<string>>(new Set());
  useEffect(() => setShown({}), [data, catalog]);
  const flip = async (cell: string, on: boolean, work: () => Promise<unknown>, done: string) => {
    setShown((s) => ({ ...s, [cell]: on }));
    setBusy((b) => new Set(b).add(cell));
    const ok = await notify(work(), done, 'Saving…');
    setBusy((b) => { const n = new Set(b); n.delete(cell); return n; });
    if (ok === undefined) setShown((s) => { const n = { ...s }; delete n[cell]; return n; });
    else reload();
  };
  const setGateway = (feature: string, on: boolean) => flip(`gateway:${feature}`, on,
    () => api(`/intelligence/${gid}/features`, 'PUT', { features: { [feature]: on } }), `${data.labels[feature]} ${on ? 'on' : 'off'} on ${gid}`);
  const setPlan = (pid: string, feature: string, on: boolean) => {
    const plan = catalog.plans[pid];
    const features = { ...plan.features, intelligence_features: { ...(plan.features.intelligence_features ?? {}), [feature]: on } };
    return flip(`${pid}:${feature}`, on, () => api(`/plans/${pid}`, 'PUT', { ...plan, features }), `${data.labels[feature]} ${on ? 'on' : 'off'} for ${plan.name}`);
  };
  if (!g.available) return <Managed g={g} />;
  const plans = Object.entries(data.plans);
  const cell = (key: string, fallback: boolean) => shown[key] ?? fallback;
  return (
    <Section title="Features" description="Turn each feature on per plan.">
      <Group gap="lg" mb="sm" className="intel-legend">
        <Group gap={6}><Switch size="xs" checked readOnly tabIndex={-1} aria-hidden /> <Text size="xs" c="dimmed">On</Text></Group>
        <Group gap={6}><Switch size="xs" checked={false} readOnly tabIndex={-1} aria-hidden /> <Text size="xs" c="dimmed">Off</Text></Group>
        <Group gap={6}><Switch size="xs" disabled readOnly tabIndex={-1} aria-hidden /> <Text size="xs" c="dimmed">Plan has no intelligence</Text></Group>
        <Text size="xs" c="dimmed">Gateway switches a feature for every plan.</Text>
      </Group>
      <div className="intel-matrix">
        <Table stickyHeader aria-label="Feature switches" style={{ minWidth: 320 + (plans.length + 1) * 112 }}>
          <Table.Thead><Table.Tr>
            <Table.Th>Feature</Table.Th>
            <Table.Th className="switch-cell">Gateway</Table.Th>
            {plans.map(([pid, p]) => <Table.Th key={pid} className="switch-cell">{p.name}</Table.Th>)}
          </Table.Tr></Table.Thead>
          <Table.Tbody>
            {Object.entries(data.labels).map(([k, name]) => (
              <Table.Tr key={k}>
                <Table.Td><Text size="sm" fw={500}>{name}</Text>{ABOUT[k] && <Text size="xs" c="dimmed">{ABOUT[k]}</Text>}</Table.Td>
                <Table.Td className="switch-cell">
                  <Switch aria-label={`${name} on ${gid}`} checked={cell(`gateway:${k}`, !!g.features?.[k])} disabled={busy.has(`gateway:${k}`)}
                    onChange={(e) => void setGateway(k, e.currentTarget.checked)} />
                </Table.Td>
                {plans.map(([pid, p]) => (
                  <Table.Td key={pid} className="switch-cell">
                    <Tooltip label={`${p.name} has no intelligence`} disabled={p.intelligence || k === EVERY_PLAN}>
                      <span>
                        <Switch aria-label={`${name} for ${p.name}`} disabled={(!p.intelligence && k !== EVERY_PLAN) || busy.has(`${pid}:${k}`)}
                          checked={cell(`${pid}:${k}`, (p.intelligence || k === EVERY_PLAN) && p.intelligence_features[k] !== false)}
                          onChange={(e) => void setPlan(pid, k, e.currentTarget.checked)} />
                      </span>
                    </Tooltip>
                  </Table.Td>
                ))}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </div>
    </Section>
  );
}

function OverridesTab({ data, gid }: { data: Data; gid: string }) {
  const go = useGo();
  const orgs = useApi<{ orgs: Org[] }>('/orgs');
  const [pick, setPick] = useState<string | null>(null);
  const here = (orgs.data?.orgs ?? []).filter((o) => o.gateway === gid);
  const rows = data.overrides.filter((o) => onGateway(gid)(o.key));
  const on = (f: Org['features']) => [
    ...(f?.intelligence !== undefined ? [`Intelligence ${f.intelligence ? 'on' : 'off'}`] : []),
    ...Object.entries(f?.intelligence_features ?? {}).map(([k, v]) => `${data.labels[k] ?? k} ${v ? 'on' : 'off'}`),
  ].join(', ');
  const target = here.find((o) => `${o.gateway}:${o.org_id}` === pick);
  const columns: Column<Data['overrides'][number]>[] = [
    { key: 'name', title: 'Organization', render: (o) => <><Text size="sm" fw={600}>{o.name}</Text><Text size="xs" c="dimmed" className="mono">{o.key.split(':')[1]}</Text></> },
    { key: 'plan', title: 'Plan', render: (o) => data.plans[o.plan_id]?.name ?? o.plan_id },
    { key: 'switches', title: 'Overrides', render: (o) => <Text size="xs" c="dimmed">{on(o.features)}</Text> },
  ];
  return (
    <Section title="Overrides" description="Organizations whose switches differ from their plan."
      actions={(
        <Group gap={8} wrap="nowrap">
          <Select aria-label="Organization" placeholder="Choose an organization" searchable w={260} value={pick} onChange={setPick} data={orgOptions(here)} />
          <Button disabled={!target} onClick={() => target && go('organization', `${target.tenant}/${target.org_id}`)}>Add override</Button>
        </Group>
      )}>
      {rows.length ? (
        <DataTable label="Overrides" columns={columns} rows={rows} rowKey={(o) => o.key}
          onRowClick={(o) => go('organization', `${o.tenant}/${o.key.split(':')[1]}`)} />
      // copy-ok: the Add override action sits in this section's header
      ) : <EmptyBlock art="guardrails" title="No overrides yet" description="Every organization follows its plan." />}
    </Section>
  );
}

type Draft = Record<string, number | ''>;
const thresholds = (g: GatewayIntel): Draft =>
  Object.fromEntries(Object.entries(g.policies ?? {}).map(([t, p]) => [t, typeof p.threshold === 'number' ? p.threshold : '']));

function PoliciesTab({ gid, g, reload }: { gid: string; g: GatewayIntel; reload: () => void }) {
  const saved = useMemo(() => thresholds(g), [g]);
  const [draft, setDraft] = useState<Draft>(saved);
  useEffect(() => setDraft(saved), [saved]);
  if (!g.available) return <Managed g={g} />;
  const keys = Object.keys(draft);
  const grouped = new Set(GROUPS.flatMap((s) => s.keys));
  const sections = [...GROUPS, { title: 'Other', about: 'Policies this console does not group yet.', keys: keys.filter((k) => !grouped.has(k)) }]
    .map((s) => ({ ...s, keys: s.keys.filter((k) => k in draft) })).filter((s) => s.keys.length);
  const changed = keys.filter((k) => draft[k] !== saved[k]);
  const save = async () => {
    const policies = Object.fromEntries(Object.entries(draft).filter(([, v]) => v !== '').map(([t, v]) => [t, { threshold: Number(v) }]));
    if (await notify(api(`/intelligence/${gid}/policies`, 'PUT', { policies }), `Saved policies on ${gid}`)) reload();
  };
  return (
    <Section title="Policies" description={`Confidence from 0 to 1. Version ${g.policy_version ?? '—'}.`}
      actions={(
        <Group gap={8} wrap="nowrap">
          {changed.length > 0 && <Badge color="yellow" variant="light">{changed.length === 1 ? '1 unsaved change' : `${changed.length} unsaved changes`}</Badge>}
          <Button variant="default" disabled={!changed.length} onClick={() => setDraft(saved)}>Reset</Button>
          <ActionButton disabled={!changed.length} onClick={save}>Save</ActionButton>
        </Group>
      )}>
      {!keys.length ? <Text size="sm" c="dimmed">This gateway reports no policies yet.</Text> : sections.map((s) => (
        <div key={s.title} className="policy-group">
          <Text fw={600} size="sm">{s.title}</Text>
          <Text size="xs" c="dimmed" mb="sm">{s.about}</Text>
          <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="md" verticalSpacing="sm">
            {s.keys.map((t) => (
              <NumberInput key={t} label={human(t)} min={0} max={1} step={0.05} decimalScale={2} clampBehavior="strict" value={draft[t]}
                description={g.by_type?.[t] ? `${num(g.by_type[t].decisions)} decisions` : undefined}
                styles={draft[t] !== saved[t] ? { input: { borderColor: 'var(--mantine-color-yellow-6)' } } : undefined}
                onChange={(v) => setDraft({ ...draft, [t]: v === '' ? '' : Number(v) })} />
            ))}
          </SimpleGrid>
        </div>
      ))}
    </Section>
  );
}

function SettingsTab({ g }: { g: GatewayIntel }) {
  return (
    <Section title="Settings" description="Read from the gateway. Operators only.">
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
  );
}

export default function Intelligence({ id }: { id?: string }) {
  const go = useGo();
  const view = useApi<Data>('/intelligence');
  const catalog = useApi<Catalog>('/catalog');
  const [chosen, setChosen] = useState<string | null>(remembered);
  const tab = TABS.some((t) => t.id === id) ? id! : 'usage';
  const d = view.data;
  const ids = d ? Object.keys(d.gateways) : [];
  const gid = chosen && ids.includes(chosen) ? chosen : ids[0] ?? null;
  useEffect(() => { if (gid) remember(gid); }, [gid, tab]);
  const tabs = (
    <Tabs value={tab} onChange={(v) => v && go('intelligence', v === 'usage' ? undefined : v)}>
      <Tabs.List>{TABS.map((t) => <Tabs.Tab key={t.id} value={t.id}>{t.label}</Tabs.Tab>)}</Tabs.List>
    </Tabs>
  );
  const error = view.error ?? catalog.error;
  const reload = () => { view.refresh(); catalog.refresh(); };
  const picker = ids.length > 0 && (
    <Select aria-label="Gateway" w={200} allowDeselect={false} value={gid} onChange={(v) => v && setChosen(v)}
      data={ids.map((g) => ({ value: g, label: `Gateway ${g}` }))} />
  );
  return (
    <Page title="Intelligence" description="Provider use, switches and policies per plan." tabs={tabs} actions={picker || undefined}>
      {error ? <ErrorBlock error={error} /> : !d || !catalog.data ? <Loading /> : !gid ? (
        <EmptyBlock art="traces" title="No gateways yet" description="Register a gateway first."
          action={<Button variant="default" onClick={() => go('gateways')}>Open gateways</Button>} />
      ) : (
        <>
          {tab === 'usage' && <UsageTab data={d} catalog={catalog.data} gid={gid} />}
          {tab === 'features' && <FeaturesTab key={gid} data={d} catalog={catalog.data} gid={gid} reload={reload} />}
          {tab === 'overrides' && <OverridesTab data={d} gid={gid} />}
          {tab === 'policies' && <PoliciesTab key={gid} gid={gid} g={d.gateways[gid]} reload={reload} />}
          {tab === 'settings' && <SettingsTab g={d.gateways[gid]} />}
        </>
      )}
    </Page>
  );
}
