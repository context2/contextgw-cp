// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button, Card, List, Select, SimpleGrid, Stack, Text, Title } from '../../ui/kit';
import { useState } from 'react';
import { api, useApi } from '../../api';
import { Check } from '../../icons';
import { EmptyBlock, ErrorBlock, Page, Section, notify, useGo } from '../../ui';
import { CardsSkeleton, SectionSkeleton, useSettled } from '../../ui/Loading';
import { TestBanner, count, date, price, useAccount } from '../shared';
import type { CustomerPlan, OrgCard } from '../types';

const LIVE = ['active', 'trialing', 'past_due'];
const ROWS: [string, string][] = [
  ['spaces', 'Spaces'], ['tokens', 'Access tokens'], ['documents', 'Documents'],
  ['searches_per_day', 'Searches a day'], ['requests_per_minute', 'Requests a minute'],
  ['skills', 'Skills held'], ['skill_bytes', 'Skill storage'],
];

const NOT_INCLUDED = 'Not included';
const on = (p: CustomerPlan, key: string) => !!p.features.find((f) => f.key === key)?.on;
const skills = (p: CustomerPlan) => (!on(p, 'skills') ? NOT_INCLUDED : on(p, 'skills_smart') ? 'Included, with smart review' : 'Included');
// A limit the plan does not have reads Not included; storage reads in MB
function cell(p: CustomerPlan, key: string) {
  const value = p.limits.find((l) => l.key === key)?.value;
  if (key.startsWith('skill') && !on(p, 'skills')) return NOT_INCLUDED;
  return key === 'skill_bytes' && value ? `${(value / 1_000_000).toLocaleString()} MB` : count(value);
}

function action(org: OrgCard | undefined, plan: CustomerPlan) {
  if (!org) return null;
  if (org.plan.id === plan.id) return { label: 'Current plan', disabled: true };
  const subscribed = LIVE.includes(org.billing.status);
  if (!subscribed && plan.price === 0) return { label: 'Downgrade', disabled: true };
  const up = plan.price > org.plan.price;
  const when = org.billing.renews_at ? `Starts on ${date(org.billing.renews_at)}` : 'Starts at renewal';
  return { label: up ? 'Upgrade' : 'Downgrade', hint: up || !subscribed ? undefined : when, path: subscribed ? 'change' : 'checkout' };
}

export default function Plans() {
  const go = useGo();
  const { account } = useAccount();
  const { data, error, reload } = useApi<{ plans: CustomerPlan[] }>('/account/plans');
  const owned = account.orgs.filter((o) => o.relation === 'owner');
  const wanted = new URLSearchParams(window.location.search).get('org');
  const [key, setKey] = useState(() => (owned.some((o) => o.key === wanted) ? wanted : owned[0]?.key) ?? null);
  const [busy, setBusy] = useState('');
  const org = owned.find((o) => o.key === key);
  const ready = useSettled(!!(data || error));
  if (error) return <Page title="Plans"><ErrorBlock error={error} onRetry={reload} /></Page>;
  if (!ready || !data) {
    return <Page title="Plans" description="Compare plans and pick one per organization."><CardsSkeleton /><SectionSkeleton rows={10} /></Page>;
  }
  if (data.plans.length === 0) {
    return (
      <Page title="Plans" description="Compare plans and pick one per organization.">
        <EmptyBlock art="plans" title="No plans yet" description="Plans appear here once offered."
          action={<Button variant="default" onClick={() => go('overview')}>Back to Overview</Button>} />
      </Page>
    );
  }
  const pick = async (plan: CustomerPlan, path: string) => {
    setBusy(plan.id);
    const out = await notify(api<{ url: string }>(`/account/orgs/${encodeURIComponent(org!.key)}/${path}`, 'POST',
      { plan_id: plan.id, nonce: crypto.randomUUID() }), 'Opening checkout');
    if (out) window.location.assign(out.url);
    else setBusy('');
  };
  const retired = org && !data.plans.some((p) => p.id === org.plan.id);
  const rows: { key: string; label: string; value: (p: CustomerPlan) => string }[] = [
    ...ROWS.map(([k, label]) => ({ key: k, label, value: (p: CustomerPlan) => cell(p, k) })),
    { key: 'skills-included', label: 'Skills', value: skills },
    { key: 'insights', label: 'Playground insights', value: (p) => (on(p, 'playground_insights') ? 'Included' : NOT_INCLUDED) },
    { key: 'intelligence', label: 'Intelligence', value: (p) => (on(p, 'intelligence') ? 'Included' : NOT_INCLUDED) },
  ];
  return (
    <Page title="Plans" description="Compare plans and pick one per organization."
      actions={owned.length > 1 && (
        <Select aria-label="Organization" value={key} onChange={setKey} w={260} maw="100%"
          data={owned.map((o) => ({ value: o.key, label: `${o.name} (${o.org_id}), ${o.plan.name}` }))} />
      )}>
      <TestBanner />
      {owned.length === 0 && <Alert title="Only the owner can change plans.">You can still compare them here.</Alert>}
      {retired && <Alert title="Not offered">{org!.plan.name} is no longer sold. You can keep it.</Alert>}
      <SimpleGrid cols={{ base: 1, md: Math.min(3, data.plans.length) }} spacing="lg">
        {data.plans.map((plan) => {
          const cta = account.billing.enabled ? action(org, plan) : null;
          return (
            <Card key={plan.id} padding="lg" sx={org?.plan.id === plan.id ? { borderColor: 'primary.main', boxShadow: '0 0 0 1px var(--c-accent)' } : undefined}>
              <Stack gap="sm" h="100%">
                <Title order={2} fz="1.125rem" fw={600}>{plan.name}</Title>
                <Text fz="1.5rem" fw={600}>{price(plan.price, plan.currency)}</Text>
                <Text size="sm" c="dimmed">{plan.description}</Text>
                <List size="sm" spacing={4} icon={<Check size={14} />}>{plan.highlights.map((h) => <List.Item key={h}>{h}</List.Item>)}</List>
                <span style={{ flex: 1 }} />
                {cta && (
                  <Stack gap={4}>
                    <Button fullWidth disabled={cta.disabled || (!!busy && busy !== plan.id)} loading={busy === plan.id}
                      variant={cta.label === 'Upgrade' ? 'filled' : 'default'} onClick={() => cta.path && void pick(plan, cta.path)}>{cta.label}</Button>
                    {cta.hint && <Text size="xs" c="dimmed" ta="center">{cta.hint}</Text>}
                  </Stack>
                )}
              </Stack>
            </Card>
          );
        })}
      </SimpleGrid>
      <Section title="Compare limits">
        <div className="table-wrap">
          <table className="compare" aria-label="Compare limits">
            <thead><tr><th scope="col">Limit</th>{data.plans.map((p) => <th key={p.id} scope="col">{p.name}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <th scope="row">{r.label}</th>
                  {data.plans.map((p) => {
                    const v = r.value(p);
                    return <td key={p.id} className={v === NOT_INCLUDED ? 'muted' : 'tabular'}>{v}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </Page>
  );
}
