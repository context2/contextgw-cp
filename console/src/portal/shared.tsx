// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Badge, Button, Group, Text } from '../ui/kit';
import { createContext, useContext } from 'react';
import { api } from '../api';
import { ExternalLink } from '../icons';
import { type Column, DataTable, type Listing, useGo } from '../ui';
import { compact } from '../ui/Stat';
import { stamp } from '../ui/stamp';
import { type Tone, StatusBadge } from '../ui/status';
import type { Account, Invoice, OrgCard } from './types';

export const AccountContext = createContext<{ account: Account; reload: () => void } | null>(null);
export const useAccount = () => useContext(AccountContext)!;

const money = (cents: number, currency = 'usd') =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency: currency.toUpperCase(), maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
export const price = (cents: number, currency = 'usd') => (cents ? `${money(cents, currency)} / month` : 'No charge');
// A day as 2026-12-24, the date part of the console's standard stamp
export const date = (iso?: string | null) => (
  iso && !Number.isNaN(new Date(iso).getTime()) ? stamp(iso, 'local').slice(0, 10) : '—');
export const count = (n?: number | null) => (n === null || n === undefined ? '—' : n.toLocaleString());

const BILLING: Record<string, [Tone, string]> = {
  active: ['success', 'Active'], trialing: ['success', 'Trial'], past_due: ['warning', 'Payment failed'],
  unpaid: ['danger', 'Unpaid'], canceled: ['neutral', 'Cancelled'], incomplete: ['warning', 'Incomplete'],
  none: ['neutral', 'No subscription'], incomplete_expired: ['neutral', 'Expired'], paused: ['warning', 'Paused'],
};
const INVOICE: Record<string, [Tone, string]> = {
  paid: ['success', 'Paid'], open: ['warning', 'Due'], draft: ['neutral', 'Draft'], void: ['neutral', 'Void'],
  uncollectible: ['danger', 'Unpaid'],
};
// A state this page has no word for still reads as words, never as a raw code
const human = (code: string) => (code.charAt(0).toUpperCase() + code.slice(1)).replaceAll('_', ' ');

export function BillingStatus({ org }: { org: OrgCard }) {
  if (org.status === 'suspended') return <StatusBadge tone="danger">Suspended</StatusBadge>;
  const [tone, label] = BILLING[org.billing.status] ?? ['neutral', human(org.billing.status)];
  const ends = org.billing.cancel_at ? `, ends ${date(org.billing.cancel_at)}` : '';
  return <StatusBadge tone={tone}>{label}{ends}</StatusBadge>;
}

export function Relation({ org }: { org: OrgCard }) {
  return org.relation === 'member' ? <Badge color="gray" variant="light">Member</Badge> : null;
}

function usageLine(org: OrgCard) {
  const pair = (name: string, label: string) => {
    const [used, cap] = org.usage_hint[name] ?? [null, null];
    if (used === null) return null;
    return `${compact(used)}${cap ? ` of ${compact(cap)}` : ''} ${label}`;
  };
  return [pair('spaces', 'spaces'), pair('documents', 'docs'), pair('searches_today', 'searches today')].filter(Boolean).join(', ') || '—';
}

function consoleLink(account: Account, org?: string) {
  return `${account.console_url}/${org ? `?org=${encodeURIComponent(org)}` : ''}`;
}

export function OpenConsole({ org, variant = 'default' }: { org?: string; variant?: string }) {
  const { account } = useAccount();
  return (
    <Button component="a" href={consoleLink(account, org)} variant={variant} rightSection={<ExternalLink size={14} />}>
      Open console
    </Button>
  );
}

export function TestBanner() {
  const { account } = useAccount();
  if (!account.billing.enabled || !account.billing.test_mode) return null;
  return <Alert color="yellow" variant="light" title="Payments are in test mode.">No real card is charged.</Alert>;
}

export async function openBilling(returnTo = '/account/billing', org?: string) {
  const { url } = await api<{ url: string }>('/account/portal', 'POST', { return_to: returnTo, ...(org ? { org } : {}) });
  window.location.assign(url);
}

export function OrgTable({ orgs, listing }: { orgs: OrgCard[]; listing?: Listing<OrgCard> }) {
  const go = useGo();
  const columns: Column<OrgCard>[] = [
    { key: 'name', title: 'Organization', sortable: true, render: (o) => (
      <Group gap={8} wrap="nowrap">
        <span><Text size="sm" fw={600} component="span">{o.name}</Text>{' '}<Text size="xs" c="dimmed" ff="monospace" component="span">{o.org_id}</Text></span>
        <Relation org={o} />
      </Group>
    ) },
    { key: 'plan', title: 'Plan', sortable: true, render: (o) => o.plan.name },
    { key: 'status', title: 'Status', render: (o) => <BillingStatus org={o} /> },
    { key: 'usage', title: 'Usage', render: (o) => <Text size="xs" c="dimmed">{usageLine(o)}</Text> },
  ];
  return <DataTable label="Organizations" columns={columns} rows={orgs} listing={listing} rowKey={(o) => o.key} onRowClick={(o) => go('org', o.key)} />;
}

export function InvoiceTable({ invoices }: { invoices: Invoice[] }) {
  const columns: Column<Invoice>[] = [
    { key: 'created', title: 'Date', render: (i) => date(i.created) },
    { key: 'org', title: 'Organization', render: (i) => i.org_name },
    { key: 'amount', title: 'Amount', align: 'right', render: (i) => <span className="tabular">{money(i.amount, i.currency)}</span> },
    { key: 'status', title: 'Status', render: (i) => {
      const [tone, label] = INVOICE[i.status] ?? ['warning', human(i.status)];
      return <StatusBadge tone={tone}>{label}</StatusBadge>;
    } },
    { key: 'open', title: <span className="sr-only">Invoice</span>, align: 'right', render: (i) => i.url && (
      <Button size="xs" variant="subtle" component="a" href={i.url} target="_blank" rel="noreferrer" rightSection={<ExternalLink size={12} />}>Open</Button>
    ) },
  ];
  return <DataTable label="Invoices" columns={columns} rows={invoices} rowKey={(i) => i.id} />;
}
