// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Text } from '../ui/kit';
import { useMemo } from 'react';
import { useApi } from '../api';
import { type Column, DataTable, ErrorBlock, ListShell, Page, useGo, useListing } from '../ui';
import { TableSkeleton, useSettled } from '../ui/Loading';
import { PageTabs, TabPanel, useTab } from '../ui/Tabs';
import { num } from './shared';

interface Row { gateway: string; org: string; day: string; counts: Record<string, number> }
interface Total { key: string; gateway: string; org: string; days: number; counts: Record<string, number> }

const TABS = [
  { id: 'days', label: 'By Day' }, { id: 'orgs', label: 'By Organization' }, { id: 'gateways', label: 'By Gateway' },
];
const KINDS: [string, string][] = [
  ['requests', 'Requests'], ['searches', 'Searches'], ['reads', 'Reads'], ['writes', 'Writes'], ['errors', 'Errors'],
];

// Adds the daily rows up under one key: an organization on a gateway, or a whole gateway
function sum(rows: Row[], by: (r: Row) => [string, string, string]): Total[] {
  const out = new Map<string, Total & { seen: Set<string> }>();
  for (const r of rows) {
    const [key, gateway, org] = by(r);
    const t = out.get(key) ?? { key, gateway, org, days: 0, counts: {}, seen: new Set<string>() };
    t.seen.add(r.day);
    for (const [k, n] of Object.entries(r.counts)) t.counts[k] = (t.counts[k] ?? 0) + n;
    out.set(key, t);
  }
  return [...out.values()].map(({ seen, ...t }) => ({ ...t, days: seen.size }));
}

const DAYS = {
  search: (r: Row) => [r.org, r.gateway, r.day],
  sorts: { day: (r: Row) => r.day, org: (r: Row) => r.org, requests: (r: Row) => r.counts.requests ?? 0,
    searches: (r: Row) => r.counts.searches ?? 0 },
  sort: ['day', 'desc'] as [string, 'desc'],
};
const TOTALS = {
  search: (t: Total) => [t.org, t.gateway],
  sorts: { org: (t: Total) => t.org, gateway: (t: Total) => t.gateway, requests: (t: Total) => t.counts.requests ?? 0,
    searches: (t: Total) => t.counts.searches ?? 0 },
  sort: ['requests', 'desc'] as [string, 'desc'],
};

export default function Usage() {
  const go = useGo();
  const view = useApi<{ usage: Row[] }>('/usage');
  const [tab, setTab] = useTab(TABS);
  const rows = useMemo(() => view.data?.usage ?? [], [view.data]);
  const ready = useSettled(!!(view.data || view.error));
  const orgs = useMemo(() => sum(rows, (r) => [`${r.gateway}|${r.org}`, r.gateway, r.org]), [rows]);
  const gateways = useMemo(() => sum(rows, (r) => [r.gateway, r.gateway, '']), [rows]);
  const daily = useListing(rows, DAYS);
  const byOrg = useListing(orgs, TOTALS);
  const byGateway = useListing(gateways, TOTALS);
  const count = (key: string) => (r: { counts: Record<string, number> }) => (
    <span className="tabular">{num(r.counts[key])}</span>
  );
  const numbers = <T extends { counts: Record<string, number> }>(): Column<T>[] => KINDS.map(([key, title]) => (
    { key, title, sortable: key === 'requests' || key === 'searches', render: count(key) }));
  // The organization, its gateway beneath: one column where two made the table scroll
  const where = (r: { org: string; gateway: string }) => (
    <><span className="mono">{r.org}</span><Text size="xs" c="dimmed">{r.gateway}</Text></>);
  const dayColumns: Column<Row>[] = [
    { key: 'day', title: 'Day', sortable: true, render: (r) => r.day },
    { key: 'org', title: 'Organization', sortable: true, render: (r) => where(r) },
    ...numbers<Row>(),
  ];
  const orgColumns: Column<Total>[] = [
    { key: 'org', title: 'Organization', sortable: true, render: (t) => where(t) },
    { key: 'days', title: 'Days', render: (t) => <span className="tabular">{t.days}</span> },
    ...numbers<Total>(),
  ];
  const gatewayColumns: Column<Total>[] = [
    { key: 'gateway', title: 'Gateway', sortable: true, render: (t) => t.gateway },
    { key: 'days', title: 'Days', render: (t) => <span className="tabular">{t.days}</span> },
    ...numbers<Total>(),
  ];
  const listing = tab === 'orgs' ? byOrg : tab === 'gateways' ? byGateway : daily;
  const placeholder = tab === 'gateways' ? 'Search gateways'
    : tab === 'orgs' ? 'Search organizations' : 'Search by organization or day';
  return (
    <Page title="Usage" description="Daily counts from every gateway. No content."
      tabs={<PageTabs id="usage" tabs={TABS} value={tab} onChange={setTab} />}>
      {view.error ? <ErrorBlock error={view.error} onRetry={view.reload} /> : !ready || !view.data ? <TableSkeleton columns={['text', 'two', ...KINDS.map(() => 'num' as const)]} /> : (
        <TabPanel id="usage" value={tab}>
          <ListShell state={{ loading: false, count: rows.length, filtered: listing.filtered.length }}
            search={listing.search} onSearch={listing.setSearch} placeholder={placeholder}
            empty={{ art: 'usage', title: 'No usage yet', description: 'Usage appears after first calls.',
              action: <Button variant="default" onClick={() => go('gateways')}>View Gateways</Button> }}>
            {tab === 'days' && <DataTable label="Usage by Day" columns={dayColumns} rows={rows} listing={daily}
              rowKey={(r) => `${r.gateway}|${r.org}|${r.day}`} />}
            {tab === 'orgs' && <DataTable label="Usage by Organization" columns={orgColumns} rows={orgs} listing={byOrg}
              rowKey={(t) => t.key} />}
            {tab === 'gateways' && <DataTable label="Usage by Gateway" columns={gatewayColumns} rows={gateways}
              listing={byGateway} rowKey={(t) => t.key} />}
          </ListShell>
        </TabPanel>
      )}
    </Page>
  );
}
