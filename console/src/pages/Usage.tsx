// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button } from '@mantine/core';
import { useApi } from '../api';
import { type Column, DataTable, ErrorBlock, ListShell, Page, useGo, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { num } from './shared';

interface Row { gateway: string; org: string; day: string; counts: Record<string, number> }

export default function Usage() {
  const go = useGo();
  const view = useApi<{ usage: Row[] }>('/usage');
  const rows = view.data?.usage ?? [];
  const list = useListing(rows, {
    search: (r) => [r.org, r.gateway, r.day],
    sorts: { day: (r) => r.day, org: (r) => r.org, requests: (r) => r.counts.requests ?? 0, searches: (r) => r.counts.searches ?? 0 },
    sort: ['day', 'desc'],
  });
  const count = (key: string) => (r: Row) => <span className="tabular">{num(r.counts[key])}</span>;
  const columns: Column<Row>[] = [
    { key: 'day', title: 'Day', sortable: true, render: (r) => r.day },
    { key: 'gateway', title: 'Gateway', render: (r) => r.gateway },
    { key: 'org', title: 'Organization', sortable: true, render: (r) => <span className="mono">{r.org}</span> },
    { key: 'requests', title: 'Requests', sortable: true, align: 'right', render: count('requests') },
    { key: 'searches', title: 'Searches', sortable: true, align: 'right', render: count('searches') },
    { key: 'reads', title: 'Reads', align: 'right', render: count('reads') },
    { key: 'writes', title: 'Writes', align: 'right', render: count('writes') },
    { key: 'errors', title: 'Errors', align: 'right', render: count('errors') },
  ];
  return (
    <Page title="Usage" description="Daily counts from every gateway. No content.">
      {view.error ? <ErrorBlock error={view.error} /> : view.loading && !view.data ? <Loading compact /> : (
        <ListShell state={{ loading: false, count: rows.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
          placeholder="Search by organization or day" empty={{ art: 'traces', title: 'No usage yet', description: 'Usage appears after first calls.',
            action: <Button variant="default" onClick={() => go('gateways')}>View gateways</Button> }}>
          <DataTable label="Usage" columns={columns} rows={rows} listing={list} rowKey={(r) => `${r.gateway}|${r.org}|${r.day}`} />
        </ListShell>
      )}
    </Page>
  );
}
