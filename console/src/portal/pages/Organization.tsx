// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, Progress, SimpleGrid, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { api, useApi } from '../../api';
import {
  ActionButton, type Column, DataTable, EmptyBlock, ErrorBlock, Page, Section, Summary, notify, toast, useGo,
} from '../../ui';
import { Loading, PageLoading } from '../../ui/Loading';
import { PageTabs, TabPanel, useTab } from '../../ui/Tabs';
import {
  BillingStatus, InvoiceTable, OpenConsole, Relation, count, date, openBilling, price, useAccount,
} from '../shared';
import type { Member, OrgCard, OrgDetail } from '../types';

const GAUGES: [string, string, string][] = [
  ['spaces', 'Spaces', 'spaces'], ['documents', 'Documents', 'documents'], ['tokens', 'Access tokens', 'tokens'],
  ['searches', 'Searches today', 'searches_per_day'], ['context_tokens', 'Context tokens today', 'context_tokens_per_day'],
];

function Returning({ id, session, onDone }: { id: string; session: string; onDone: () => void }) {
  const [error, setError] = useState('');
  useEffect(() => {
    api<OrgCard>(`/account/checkout/${encodeURIComponent(session)}?org=${encodeURIComponent(id)}`).then((card) => {
      window.history.replaceState(null, '', window.location.pathname);
      toast('success', `You're on ${card.plan.name}.`);
      onDone();
    }, (e: Error) => setError(e.message));
  }, [id, session, onDone]);
  if (error) return <ErrorBlock error={error} />;
  return <Loading label="Updating your plan…" />;
}

function Gauges({ org }: { org: OrgDetail }) {
  const limit = (key: string) => org.limits.find((l) => l.key === key)?.value;
  const used = (key: string) => org.usage.gauges[key] ?? org.usage.today[key];
  return (
    <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="lg">
      {GAUGES.map(([key, label, cap]) => {
        const n = used(key);
        const max = limit(cap);
        return (
          <Stack key={key} gap={4}>
            <Group justify="space-between"><Text size="sm">{label}</Text><Text size="sm" className="tabular">{count(n)}{max ? ` / ${count(max)}` : ''}</Text></Group>
            <Progress value={n !== undefined && max ? Math.min(100, (n * 100) / max) : 0} aria-label={label} />
          </Stack>
        );
      })}
    </SimpleGrid>
  );
}

export default function Organization({ id }: { id?: string }) {
  const go = useGo();
  const { account, reload } = useAccount();
  const [session, setSession] = useState(() => new URLSearchParams(window.location.search).get('checkout'));
  const { data, error, refresh } = useApi<OrgDetail>(session ? null : `/account/orgs/${encodeURIComponent(id ?? '')}`);
  const owner = data?.relation === 'owner';
  const tabs = [
    { id: 'overview', label: 'Overview' }, { id: 'usage', label: 'Usage' }, { id: 'members', label: 'Members' },
    { id: 'billing', label: 'Billing' }];
  const [tab, setTab] = useTab(tabs);
  if (session && id) {
    return <Page title="Organization"><Returning id={id} session={session} onDone={() => { setSession(null); reload(); }} /></Page>;
  }
  if (error) {
    return (
      <Page title="Organization">
        <ErrorBlock error={error} />
        <Group><Button variant="default" onClick={() => go('organizations')}>Back to organizations</Button></Group>
      </Page>
    );
  }
  if (!data) return <PageLoading />;
  const members: Column<Member>[] = [
    { key: 'name', title: 'Name', render: (m) => m.name || m.email || '—' },
    { key: 'email', title: 'Email', render: (m) => m.email || '—' },
    { key: 'role', title: 'Role', render: (m) => (m.relation === 'owner' ? 'Owner' : (m.role ?? 'member').replace(/^./, (c) => c.toUpperCase())) },
    { key: 'joined', title: 'Joined', render: (m) => date(m.joined_at) },
  ];
  return (
    <Page title={data.name} description={<>{data.org_id} <Relation org={data} /></>}
      crumbs={[{ label: 'Organizations', to: ['organizations'] }, { label: data.name }]}
      actions={<><Button variant="default" onClick={refresh}>Refresh</Button><OpenConsole org={data.org_id} /></>}
      lead={(
        <Summary items={[
          { label: 'Plan', info: 'The plan this organization is on.', value: data.plan.name },
          { label: 'Renews', info: 'When the next payment is due.',
            value: data.billing.cancel_at ? `Ends ${date(data.billing.cancel_at)}` : date(data.billing.renews_at) },
          { label: 'Status', info: 'Whether payments are up to date.', value: <BillingStatus org={data} /> },
          { label: 'Members', info: 'People in this organization.', value: data.members.length || 1 },
        ]} />
      )}
      tabs={<PageTabs id="org" tabs={tabs} value={tab} onChange={setTab} />}>
      <TabPanel id="org" value={tab}>
        {tab === 'overview' && (
          <Section title="Plan"
            description={owner ? `${data.plan.name} · ${price(data.plan.price, data.plan.currency)}` : data.plan.name}
            actions={owner && account.billing.enabled && (
              <Button onClick={() => go('plans', `?org=${data.key}`)}>Change plan</Button>
            )}>
            <Text size="sm" c="dimmed">
              {!owner ? 'Only the owner can change the plan.'
                : data.offered ? 'Upgrades start now. Downgrades start at renewal.' : 'This plan is no longer offered.'}
            </Text>
          </Section>
        )}
        {tab === 'usage' && (
          <Section title="Usage" description="What you use, against plan limits."><Gauges org={data} /></Section>
        )}
        {tab === 'members' && (
          <Section title="Members" description="Add or remove people in the console."
            actions={<OpenConsole org={data.org_id} />}>
            {data.members.length === 0
              ? <EmptyBlock art="users" title="Just you here" description="Invite people from the console."
                action={<OpenConsole org={data.org_id} variant="filled" />} />
              : <DataTable label="Members" columns={members} rows={data.members}
                rowKey={(m) => `${m.email}|${m.role}`} />}
          </Section>
        )}
        {tab === 'billing' && !owner && (
          <Section title="Billing">
            <Text size="sm" c="dimmed">
              Only the owner manages billing.{data.billing.owner_name ? ` Ask ${data.billing.owner_name}.` : ''}
            </Text>
          </Section>
        )}
        {tab === 'billing' && owner && (
          <Section title="Invoices" description="Every payment made for this organization."
            actions={account.billing.enabled && (
              <ActionButton variant="default"
                onClick={() => notify(openBilling(`/account/orgs/${data.key}?tab=billing`, data.key),
                  'Opening billing')}>
                Manage billing
              </ActionButton>
            )}>
            {data.invoices.length === 0
              ? <EmptyBlock art="documents" title="No invoices yet" description="Invoices appear after a payment."
                action={<Button onClick={() => go('plans', `?org=${data.key}`)}>See plans</Button>} />
              : <InvoiceTable invoices={data.invoices} />}
          </Section>
        )}
      </TabPanel>
    </Page>
  );
}
