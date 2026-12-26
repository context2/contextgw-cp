// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, Text } from '../../ui/kit';
import { useEffect, useState } from 'react';
import { api, useApi } from '../../api';
import { type Problem, describe } from '../../errors';
import {
  ActionButton, type Column, DataTable, EmptyBlock, ErrorBlock, Facts, Page, Section, notify, toast, useGo,
} from '../../ui';
import { Loading, SectionSkeleton, useSettled } from '../../ui/Loading';
import { NameAvatar } from '../../ui/NameAvatar';
import { Amount } from '../../ui/Stat';
import { PageTabs, TabPanel, useTab } from '../../ui/Tabs';
import {
  BillingStatus, InvoiceTable, OpenConsole, Relation, date, openBilling, price, useAccount,
} from '../shared';
import type { Member, OrgCard, OrgDetail } from '../types';

const GAUGES: [string, string, string][] = [
  ['spaces', 'Spaces', 'spaces'], ['documents', 'Documents', 'documents'], ['tokens', 'Access tokens', 'tokens'],
  ['skills', 'Skills', 'skills'], ['searches', 'Searches today', 'searches_per_day'], ['context_tokens', 'Context tokens today', 'context_tokens_per_day'],
];

function Returning({ id, session, onDone }: { id: string; session: string; onDone: () => void }) {
  const [error, setError] = useState<Problem | null>(null);
  useEffect(() => {
    api<OrgCard>(`/account/checkout/${encodeURIComponent(session)}?org=${encodeURIComponent(id)}`).then((card) => {
      window.history.replaceState(null, '', window.location.pathname);
      toast('success', `You're on ${card.plan.name}.`);
      onDone();
    }, (e: unknown) => setError(describe(e)));
  }, [id, session, onDone]);
  if (error) return <ErrorBlock error={error} />;
  return <Loading label="Updating your plan…" />;
}

function Gauges({ org }: { org: OrgDetail }) {
  const limit = (key: string) => org.limits.find((l) => l.key === key)?.value;
  const used = (key: string) => org.usage.gauges[key] ?? org.usage.today[key];
  return <Facts items={GAUGES.map(([key, label, cap]) => [label, <Amount key={key} used={used(key)} cap={limit(cap)} />])} />;
}

export default function Organization({ id }: { id?: string }) {
  const go = useGo();
  const { account, reload } = useAccount();
  const [session, setSession] = useState(() => new URLSearchParams(window.location.search).get('checkout'));
  const { data, error, refresh, reload: retry } = useApi<OrgDetail>(session ? null : `/account/orgs/${encodeURIComponent(id ?? '')}`);
  const owner = data?.relation === 'owner';
  const tabs = [
    { id: 'plan', label: 'Plan' }, { id: 'usage', label: 'Usage' }, { id: 'members', label: 'Members' },
    { id: 'billing', label: 'Billing' }];
  const [tab, setTab] = useTab(tabs);
  const ready = useSettled(!!(data || error));
  if (session && id) {
    return <Page title="Organization"><Returning id={id} session={session} onDone={() => { setSession(null); reload(); }} /></Page>;
  }
  if (error) {
    return (
      <Page title="Organization">
        <ErrorBlock error={error} onRetry={retry} />
        <Group><Button variant="default" onClick={() => go('organizations')}>Back to organizations</Button></Group>
      </Page>
    );
  }
  if (!ready || !data) {
    const name = account.orgs.find((o) => o.key === id)?.name ?? '';
    return (
      <Page title={name} description="Its plan, usage, members and invoices." crumbs={[{ label: 'Organizations', to: ['organizations'] }, { label: name }]}
        lead={<SectionSkeleton rows={6} cols />} tabs={<PageTabs id="org" tabs={tabs} value={tab} onChange={setTab} />}>
        <SectionSkeleton rows={tab === 'usage' ? 6 : 1} />
      </Page>
    );
  }
  const members: Column<Member>[] = [
    { key: 'name', title: 'Name', render: (m) => (
      <Group gap={12} wrap="nowrap"><NameAvatar name={m.email || m.name || ''} size={32} /><Text size="sm">{m.name || m.email || 'Not set'}</Text></Group>) },
    { key: 'email', title: 'Email', render: (m) => m.email || 'Not set' },
    { key: 'role', title: 'Role', render: (m) => (m.relation === 'owner' ? 'Owner' : (m.role ?? 'member').replace(/^./, (c) => c.toUpperCase())) },
    { key: 'joined', title: 'Joined', render: (m) => date(m.joined_at) },
  ];
  return (
    <Page title={data.name} description="Its plan, usage, members and invoices."
      crumbs={[{ label: 'Organizations', to: ['organizations'] }, { label: data.name }]}
      actions={<><Button variant="default" onClick={refresh}>Refresh</Button><OpenConsole org={data.org_id} /></>}
      lead={(
        <Section title="Details">
          <Facts cols items={[
            ['Handle', <Group key="h" gap={8} component="span"><span className="mono">{data.org_id}</span><Relation org={data} /></Group>],
            ['Plan', data.plan.name],
            ['Status', <BillingStatus key="s" org={data} />],
            [data.billing.cancel_at ? 'Ends' : 'Renews', date(data.billing.cancel_at ?? data.billing.renews_at)],
            ['Members', data.members.length || 1],
          ]} />
        </Section>
      )}
      tabs={<PageTabs id="org" tabs={tabs} value={tab} onChange={setTab} />}>
      <TabPanel id="org" value={tab}>
        {tab === 'plan' && (
          <Section title="Plan"
            description={owner ? `${data.plan.name}, ${price(data.plan.price, data.plan.currency)}` : data.plan.name}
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
          <Section title="Usage" description="What you use, against your plan limits."><Gauges org={data} /></Section>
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
              ? <EmptyBlock art="invoices" title="No invoices yet" description="Invoices appear after a payment."
                action={<Button onClick={() => go('plans', `?org=${data.key}`)}>See plans</Button>} />
              : <InvoiceTable invoices={data.invoices} />}
          </Section>
        )}
      </TabPanel>
    </Page>
  );
}
