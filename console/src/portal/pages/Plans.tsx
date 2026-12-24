// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button, Card, List, Select, SimpleGrid, Stack, Table, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { api, useApi } from '../../api';
import { Check } from '../../icons';
import { EmptyBlock, ErrorBlock, Page, Section, notify, useGo } from '../../ui';
import { Loading } from '../../ui/Loading';
import { TestBanner, count, date, price, useAccount } from '../shared';
import type { CustomerPlan, OrgCard } from '../types';

const LIVE = ['active', 'trialing', 'past_due'];
const ROWS: [string, string][] = [
  ['spaces', 'Spaces'], ['tokens', 'Access tokens'], ['documents', 'Documents'],
  ['searches_per_day', 'Searches a day'], ['requests_per_minute', 'Requests a minute'],
  ['skills', 'Skills held'], ['skill_bytes', 'Skill storage'],
];

const on = (p: CustomerPlan, key: string) => !!p.features.find((f) => f.key === key)?.on;
const skills = (p: CustomerPlan) => (!on(p, 'skills') ? 'Not included' : on(p, 'skills_smart') ? 'Included, with smart review' : 'Included');
// Skill limits read as dashes on a plan without skills; storage reads in MB
function cell(p: CustomerPlan, key: string) {
  const value = p.limits.find((l) => l.key === key)?.value;
  if (key.startsWith('skill') && !on(p, 'skills')) return '—';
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
  const { data, error } = useApi<{ plans: CustomerPlan[] }>('/account/plans');
  const owned = account.orgs.filter((o) => o.relation === 'owner');
  const wanted = new URLSearchParams(window.location.search).get('org');
  const [key, setKey] = useState(() => (owned.some((o) => o.key === wanted) ? wanted : owned[0]?.key) ?? null);
  const [busy, setBusy] = useState('');
  const org = owned.find((o) => o.key === key);
  if (error) return <Page title="Plans"><ErrorBlock error={error} /></Page>;
  if (!data) return <Page title="Plans"><Loading /></Page>;
  if (data.plans.length === 0) {
    return (
      <Page title="Plans" description="Pick the plan for each organization.">
        <EmptyBlock art="documents" title="No plans yet" description="Plans appear here once offered."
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
  return (
    <Page title="Plans" description="Pick the plan for each organization."
      actions={owned.length > 1 && (
        <Select aria-label="Organization" value={key} onChange={setKey} allowDeselect={false} w={260}
          data={owned.map((o) => ({ value: o.key, label: `${o.name} (${o.org_id}), ${o.plan.name}` }))} />
      )}>
      <TestBanner />
      {owned.length === 0 && <Alert variant="light" title="Only the owner can change plans.">You can still compare them here.</Alert>}
      {retired && <Alert variant="light" title="Not offered">{org!.plan.name} is no longer sold. You can keep it.</Alert>}
      <SimpleGrid cols={{ base: 1, md: Math.min(3, data.plans.length) }} spacing="lg">
        {data.plans.map((plan) => {
          const cta = account.billing.enabled ? action(org, plan) : null;
          return (
            <Card key={plan.id} withBorder padding="lg">
              <Stack gap="sm" h="100%">
                <Title order={3}>{plan.name}</Title>
                <Text size="xl" fw={700}>{price(plan.price, plan.currency)}</Text>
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
        <Table.ScrollContainer minWidth={480}>
          <Table aria-label="Compare limits">
            <Table.Thead><Table.Tr><Table.Th />{data.plans.map((p) => <Table.Th key={p.id}>{p.name}</Table.Th>)}</Table.Tr></Table.Thead>
            <Table.Tbody>
              {ROWS.map(([k, label]) => (
                <Table.Tr key={k}><Table.Td>{label}</Table.Td>
                  {data.plans.map((p) => <Table.Td key={p.id} className="tabular">{cell(p, k)}</Table.Td>)}
                </Table.Tr>
              ))}
              <Table.Tr><Table.Td>Skills</Table.Td>
                {data.plans.map((p) => <Table.Td key={p.id}>{skills(p)}</Table.Td>)}
              </Table.Tr>
              <Table.Tr><Table.Td>Playground insights</Table.Td>
                {data.plans.map((p) => <Table.Td key={p.id}>{on(p, 'playground_insights') ? 'Included' : '—'}</Table.Td>)}
              </Table.Tr>
              <Table.Tr><Table.Td>Intelligence</Table.Td>
                {data.plans.map((p) => <Table.Td key={p.id}>{p.features.find((f) => f.key === 'intelligence')?.on ? 'Included' : '—'}</Table.Td>)}
              </Table.Tr>
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Section>
    </Page>
  );
}
