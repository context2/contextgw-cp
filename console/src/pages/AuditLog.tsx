// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Chip, Group, SegmentedControl, Select, Text, Tooltip } from '@mantine/core';
import { useState } from 'react';
import { type Audit, useApi } from '../api';
import { Braces, ChevronRight, Copy, Download } from '../icons';
import { CodeBlock, type Column, DataTable, ListShell, Page, useListing } from '../ui';
import { Filter } from '../ui/Filter';
import { Orb } from '../ui/Orb';
import { RowMenu } from '../ui/RowMenu';
import { stamp } from '../ui/stamp';

type Record = Audit & { id: string };

const RANGES = [
  { value: '15', label: 'Last 15 minutes' }, { value: '60', label: 'Last hour' }, { value: '1440', label: 'Last 24 hours' },
  { value: '10080', label: 'Last 7 days' }, { value: '43200', label: 'Last 30 days' }, { value: 'all', label: 'All time' },
];
const LIMIT = 1000;
const BARS = 48;
const area = (r: Record) => r.action.split('.')[0];
const FACETS = {
  area: { label: 'Area', values: (r: Record) => [area(r)] },
  actor: { label: 'Who', values: (r: Record) => [r.actor] },
  action: { label: 'Action', values: (r: Record) => [r.action] },
  subject: { label: 'On', values: (r: Record) => [r.subject] },
};
type Facet = keyof typeof FACETS;

export default function AuditLog() {
  const [range, setRange] = useState('1440');
  const [anchor, setAnchor] = useState(() => new Date());
  const [zone, setZone] = useState<'utc' | 'local'>('local');
  const [filters, setFilters] = useState<{ [F in Facet]: string[] }>({ area: [], actor: [], action: [], subject: [] });
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [slot, setSlot] = useState<[number, number] | null>(null);  // the bar picked on the chart
  const toggle = (r: Record) => setOpen((now) => {
    const next = new Set(now);
    if (!next.delete(r.id)) next.add(r.id);
    return next;
  });

  const since = range === 'all' ? null : new Date(anchor.getTime() - Number(range) * 60_000);
  const query = new URLSearchParams({ limit: String(LIMIT) });
  if (since) {
    query.set('since', since.toISOString());
    query.set('until', anchor.toISOString());
  }
  const records = useApi<{ records: Record[] }>(`/audit?${query}`);
  const all = records.data?.records ?? [];
  const chosen = all.filter((r) => (Object.keys(FACETS) as Facet[])
    .every((f) => filters[f].length === 0 || FACETS[f].values(r).some((v) => filters[f].includes(v))));
  const times = chosen.map((r) => new Date(r.at).getTime());
  const first = since?.getTime() ?? (times.length ? Math.min(...times) : anchor.getTime() - 60_000);
  const width = Math.max(1, (anchor.getTime() - first) / BARS);
  const bars = Array.from({ length: BARS }, (_, i) => {
    const from = first + i * width;
    const inside = chosen.filter((_, n) => times[n] >= from && (times[n] < from + width || i === BARS - 1));
    return { from, to: i === BARS - 1 ? Infinity : from + width, total: inside.length };
  });
  const peak = Math.max(1, ...bars.map((b) => b.total));
  const within = slot ? chosen.filter((_, n) => times[n] >= slot[0] && times[n] < slot[1]) : chosen;
  const list = useListing(within, {
    search: (r) => [r.actor, r.action, r.subject, r.detail], sorts: { when: (r) => r.at }, sort: ['when', 'desc'], pageSize: 25,
  });

  const download = () => {
    const lines = list.filtered.map((r) => JSON.stringify(r)).join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([`${lines}\n`], { type: 'application/x-ndjson' }));
    link.download = `control-audit-${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}.jsonl`;
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const time = (iso: string) => stamp(iso, zone);
  const areas = [...new Set(all.map(area))].sort();

  const columns: Column<Record>[] = [
    { key: 'open', title: <span className="sr-only">Open</span>, width: 36,
      render: (r) => <span className="row-caret" data-open={open.has(r.id) || undefined} aria-hidden="true"><ChevronRight size={14} /></span> },
    { key: 'when', title: 'Time', sortable: true, render: (r) => <span className="mono" style={{ whiteSpace: 'nowrap' }}>{time(r.at)}</span> },
    { key: 'actor', title: 'Who', render: (r) => <Group gap={8} wrap="nowrap"><Orb name={r.actor} size={22} /><Text size="sm">{r.actor}</Text></Group> },
    { key: 'action', title: 'Action', render: (r) => <span className="mono">{r.action}</span> },
    { key: 'subject', title: 'On', render: (r) => <Text size="sm">{r.subject}</Text> },
    { key: 'detail', title: 'Detail', render: (r) => <Text size="sm" c="dimmed" truncate maw={260}>{r.detail || '—'}</Text> },
    { key: 'actions', title: <span className="sr-only">Actions</span>, width: 72, align: 'right', render: (r) => (
      <RowMenu label={`${r.action} on ${r.subject}`} actions={[
        { key: 'subject', label: 'Copy subject', icon: <Copy size={14} />, onClick: () => void navigator.clipboard.writeText(r.subject) },
        { key: 'json', label: 'Copy as JSON', icon: <Braces size={14} />, onClick: () => void navigator.clipboard.writeText(JSON.stringify(r, null, 2)) },
      ]} />) },
  ];

  return (
    <Page title="Audit Log" description="Every change, and who made it."
      actions={(
        <Group gap={8}>
          <SegmentedControl value={zone} onChange={(v) => setZone(v as 'utc' | 'local')} aria-label="Time zone"
            data={[{ value: 'local', label: 'Local' }, { value: 'utc', label: 'UTC' }]} />
          <Button variant="default" leftSection={<Download size={14} />} disabled={list.filtered.length === 0} onClick={download}>Export</Button>
        </Group>
      )}>
      <ListShell state={{ loading: records.loading && !records.data, error: records.error, count: Math.max(all.length, 1), filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search who, action, subject"
        empty={{ art: 'audit', title: 'No events yet', description: 'Every change here is recorded.',
          action: <Button variant="default" onClick={() => { setRange('all'); setAnchor(new Date()); setSlot(null); }}>Show all time</Button> }}
        toolbar={(
          <>
            <Select value={range} onChange={(v) => { if (v) { setRange(v); setAnchor(new Date()); setSlot(null); } }} aria-label="Time range" w={150} data={RANGES} />
            {(Object.keys(FACETS) as Facet[]).map((f) => (
              <Filter key={f} label={FACETS[f].label} options={[...new Set(all.flatMap(FACETS[f].values))].sort()} value={filters[f]}
                onChange={(v) => { setFilters({ ...filters, [f]: v }); list.setPage(1); }} />
            ))}
          </>
        )}>
        <div>
          <div className="activity">
            <Group justify="space-between" mb={10}>
              <Chip.Group multiple value={filters.area} onChange={(v) => { setFilters({ ...filters, area: v }); setSlot(null); list.setPage(1); }}>
                <Group gap={8}>
                  {areas.map((a) => (
                    <Chip key={a} value={a} size="xs" variant="outline">{a} {all.filter((r) => area(r) === a).length.toLocaleString()}</Chip>
                  ))}
                </Group>
              </Chip.Group>
              {slot && <Button size="compact-xs" variant="subtle" onClick={() => setSlot(null)}>Clear time selection</Button>}
            </Group>
            <div className="activity-bars">
              {bars.map((b) => (
                <Tooltip key={b.from} label={`${time(new Date(b.from).toISOString())}: ${b.total} events`}>
                  <button type="button" aria-label={`${b.total} events from ${time(new Date(b.from).toISOString())}`}
                    aria-pressed={slot?.[0] === b.from} data-dim={(slot && slot[0] !== b.from) || undefined}
                    onClick={() => { setSlot(slot?.[0] === b.from ? null : [b.from, b.to]); list.setPage(1); }}>
                    <i style={{ height: `${(b.total / peak) * 100}%` }}><u style={{ height: 0 }} /></i>
                  </button>
                </Tooltip>
              ))}
            </div>
          </div>
          <Text size="xs" c="dimmed" my={8}>
            {list.filtered.length.toLocaleString()} of {all.length.toLocaleString()}{all.length === LIMIT ? '+' : ''} events
          </Text>
          <DataTable label="Audit events" columns={columns} rows={within} listing={list} rowKey={(r) => r.id} onRowClick={toggle}
            expanded={(r) => (open.has(r.id) ? <div className="audit-json"><CodeBlock code={JSON.stringify(r, null, 2)} /></div> : null)} />
        </div>
      </ListShell>
    </Page>
  );
}
