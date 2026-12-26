// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Modules per gateway, drawn as the gateway console's module table: a module adds plugins to the gateway it runs on.
import { Box, Typography } from '@wso2/oxygen-ui';
import { type ReactNode, useEffect, useState } from 'react';
import { api, useApi } from '../api';
import { RefreshCw } from '../icons';
import { type Column, DataTable, EmptyBlock, ErrorBlock, ListShell, Page, errorToast, useGo, useListing } from '../ui';
import { Alert, Badge, Button, Group, Select, Stack, Text, Tooltip } from '../ui/kit';
import { TableSkeleton, useSettled } from '../ui/Loading';
import { notice, updateToast } from '../ui/notices';
import { PluginIcon } from '../ui/PluginIcon';

interface Extra {
  name: string; title?: string; description: string; installed: boolean; version: string | null; latest: string | null; active: boolean;
  blocked?: string | null;
}
type Action = 'install' | 'update' | 'uninstall';
interface Job {
  job_id: string; name: string; action: Action; version: string | null; state: 'queued' | 'running' | 'succeeded' | 'failed';
  result?: { restart_required?: boolean; version?: string } | null; error?: { code: string; detail: string } | null;
  message?: string;
}
interface Listing { extras?: Extra[]; install_enabled?: boolean; error?: string; error_title?: string; wanted: Record<string, { action: string }>; jobs?: Job[] }
interface Gateways { gateways: { gateway_id: string; name: string; region: string }[] }

type State = 'blocked' | 'update' | 'active' | 'installed' | 'missing';
const stateOf = (m: Extra): State => (m.blocked ? 'blocked' : outdated(m) ? 'update' : m.active ? 'active' : m.installed ? 'installed' : 'missing');
const RANK: Record<State, number> = { blocked: 0, update: 1, active: 2, installed: 3, missing: 4 };
const STATUS_FILTER = [
  { value: 'all', label: 'Any status' }, { value: 'active', label: 'In use' }, { value: 'installed', label: 'Installed' },
  { value: 'missing', label: 'Not installed' }, { value: 'update', label: 'Update available' }, { value: 'blocked', label: 'Needs update' },
];
const LABEL: Record<State, string> = { blocked: 'Needs update', update: 'Update available', active: 'In use', installed: 'Installed', missing: 'Not installed' };
const outdated = (m: Extra) => m.installed && !!m.latest && !!m.version && m.latest !== m.version;
const titleOf = (m: Extra) => m.title ?? m.name;
const DOING: Record<Action, string> = { install: 'Installing', update: 'Updating', uninstall: 'Uninstalling' };
const DONE: Record<Action, string> = { install: 'Installed', update: 'Updated', uninstall: 'Uninstalled' };
const EVERY = 3000;
const PATIENCE = 15 * 60_000;

// Jobs being followed, kept outside the page so leaving it does not leave a toast spinning
const watched = new Map<string, () => void>();

function follow(gateway: string, job: Job, title: string, onEnd: () => void) {
  const key = `${gateway}/${job.job_id}`;
  const known = watched.has(key);
  watched.set(key, onEnd);  // a page opened again takes over the end of a job already followed
  if (known) return;
  const toast = notice({ kind: 'loading', text: `${DOING[job.action]} ${title} on ${gateway} (this can take a few minutes)` });
  const started = Date.now();
  const tick = async () => {
    try {
      const now = await api<Job & { reachable: boolean }>(`/gateways/${gateway}/plugins/jobs/${job.job_id}`);
      if (now.state === 'succeeded') {
        const restart = now.result?.restart_required ? '; restart the gateway to load it' : '';
        updateToast(toast, { kind: 'success', text: `${DONE[job.action]} ${title}${now.version ? ` ${now.version}` : ''}${restart}` });
      } else if (now.state === 'failed') {
        updateToast(toast, { kind: 'error', title: `${DOING[job.action]} ${title} failed`,
          text: now.message ?? `Check the gateway's logs for the reason, then try again.` });
      } else if (Date.now() - started > PATIENCE) {
        updateToast(toast, { kind: 'info', text: 'Still running on the gateway; check back later' });
        watched.delete(key);
        return;
      } else {
        window.setTimeout(tick, EVERY);
        return;
      }
    } catch (e) {
      updateToast(toast, errorToast(e));
    }
    const end = watched.get(key);
    watched.delete(key);
    end?.();
  };
  window.setTimeout(tick, EVERY);
}

// A module's name in its cell: the icon tile, the title, and the id with its version under it
function ModuleName({ m }: { m: Extra }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, minWidth: 0, py: 0.5 }}>
      <Box aria-hidden="true" sx={{ display: 'grid', placeItems: 'center', width: 36, height: 36, flex: 'none' }}><PluginIcon name={m.name} kind="module" size={36} /></Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography component="div" sx={{ fontSize: '0.875rem', fontWeight: 500 }}>{titleOf(m)}</Typography>
        <Typography component="div" sx={{ fontSize: '0.75rem', color: 'text.secondary', fontFamily: 'var(--mono)' }}>{`${m.name}${m.version ? ` ${m.version}` : ''}`}</Typography>
      </Box>
    </Box>
  );
}

// The status as a neutral outlined badge; a held module says why in its tooltip
function StatusChip({ m }: { m: Extra }) {
  const s = stateOf(m);
  const badge = <Badge className="status" variant="outline">{s === 'update' ? `Update to ${m.latest}` : LABEL[s]}</Badge>;
  return s === 'blocked' ? <Tooltip label={m.blocked}><span>{badge}</span></Tooltip> : badge;
}

function ModulesTable({ gateway, picker }: { gateway: string; picker: ReactNode }) {
  const view = useApi<Listing>(`/gateways/${gateway}/plugins`);
  const ready = useSettled(!!(view.data || view.error));
  const [status, setStatus] = useState('all');
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [jobs, setJobs] = useState<Record<string, Job>>({});
  const d = view.data;
  const track = (job: Job) => {
    setJobs((j) => ({ ...j, [job.name]: job }));
    follow(gateway, job, d?.extras?.find((m) => m.name === job.name)?.title ?? job.name, () => {
      setJobs((j) => { const { [job.name]: _, ...rest } = j; return rest; });
      view.reload();
    });
  };
  // After a reload, the gateway's running jobs are followed again
  useEffect(() => {
    (d?.jobs ?? []).filter((j) => !jobs[j.name]).forEach(track);
  // Only a new listing brings jobs to resume
  // oxlint-disable-next-line react/exhaustive-deps
  }, [d]);
  const all = d?.extras ?? [];
  const extras = all.filter((m) => status === 'all' || stateOf(m) === status || (status === 'installed' && m.installed));
  const list = useListing(extras, {
    search: (m) => [m.title, m.name, m.description],
    sorts: { name: (m) => titleOf(m).toLowerCase(), status: (m) => `${RANK[stateOf(m)]}${titleOf(m).toLowerCase()}` },
    sort: ['name', 'asc'], pageSize: 25,  // a fixed order: a row stays where it is while it installs
  });
  const change = async (m: Extra, action: Action) => {
    setAsking(null);
    setBusy(m.name);
    try {
      const out = await api<{ name: string; state: string; job_id?: string }>(`/gateways/${gateway}/plugins`, 'POST', { name: m.name, action });
      if (out.job_id) {
        track({ job_id: out.job_id, name: m.name, action, version: null, state: 'running' });
        return;
      }
      notice({ kind: 'success', text: out.state === 'pending' ? `${titleOf(m)} waits for the gateway` : `${DONE[action]} ${titleOf(m)}` });
      view.reload();
    } catch (e) {
      notice(errorToast(e));
    } finally {
      setBusy(null);
    }
  };
  // Install, Update and Uninstall; uninstalling asks in place first, as on the gateway console
  const buttons = (m: Extra) => {
    const job = jobs[m.name];
    const working = busy === m.name || !!job;
    if (asking === m.name) {
      return (
        <Group gap={6} wrap="nowrap">
          <Button variant="default" onClick={() => setAsking(null)}>Cancel</Button>
          <Button color="red" onClick={() => void change(m, 'uninstall')}>Uninstall</Button>
        </Group>
      );
    }
    if (!m.installed) {
      return <Button loading={working} disabled={!d?.install_enabled || !!m.blocked} onClick={() => void change(m, 'install')}>Install</Button>;
    }
    return (
      <Group gap={6} wrap="nowrap">
        {(outdated(m) || m.blocked) && <Button loading={working && job?.action !== 'uninstall'} disabled={working} onClick={() => void change(m, 'update')}>Update</Button>}
        {!m.active && <Button variant="default" loading={working && job?.action === 'uninstall'} disabled={working} onClick={() => setAsking(m.name)}>Uninstall</Button>}
      </Group>
    );
  };
  // One line under the description: a job in progress, the question before an uninstall, or why a module is held
  const note = (m: Extra) => {
    const job = jobs[m.name];
    if (job) return `${DOING[job.action]} ${titleOf(m)}. This can take a few minutes.`;
    if (asking === m.name) return `Uninstall ${titleOf(m)}? Packages only it needs are removed too.`;
    if (m.blocked) return m.blocked;
    return m.active ? 'In use on this gateway, so it cannot be uninstalled.' : null;
  };
  const columns: Column<Extra>[] = [
    { key: 'name', title: 'Module', sortable: true, width: 260, render: (m) => <ModuleName m={m} /> },
    { key: 'about', title: 'What it adds', render: (m) => (
      <Stack gap={6} py={4}>
        <Text size="sm" c="dimmed" lineClamp={2}>{m.description}</Text>
        {note(m) && <div className="module-note" role="status">{note(m)}</div>}
      </Stack>) },
    { key: 'status', title: 'Status', sortable: true, width: 180, render: (m) => <StatusChip m={m} /> },
    { key: 'actions', title: <span className="sr-only">Actions</span>, width: 200, render: buttons },
  ];
  if (view.error) return <ErrorBlock error={view.error} onRetry={view.reload} />;
  if (!ready || !d) return <TableSkeleton columns={['icon', 'two', 'badge', 'actions']} filters={2} />;
  if (d.error) {
    return (
      <Stack gap="sm">
        <ErrorBlock error={{ title: d.error_title ?? 'Modules not listed', text: d.error, retry: true }} onRetry={view.reload} />
        {Object.keys(d.wanted).length > 0 && <Text size="sm" c="dimmed">Waiting for the gateway: {Object.keys(d.wanted).join(', ')}.</Text>}
      </Stack>
    );
  }
  return (
    <Stack gap="md">
      {d.install_enabled === false && <Alert color="gray">Installing is turned off on this gateway, so modules can only be updated or uninstalled.</Alert>}
      <ListShell state={{ loading: false, count: all.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
        placeholder="Search modules" onClear={() => setStatus('all')} before={picker}
        empty={{ art: 'modules', title: 'No optional modules', description: 'This gateway reports none.',
          action: <Button variant="default" leftSection={<RefreshCw size={16} />} onClick={view.reload}>Refresh</Button> }}
        toolbar={<Select value={status} onChange={(v) => { if (v) { setStatus(v); list.setPage(1); } }} aria-label="Status" w={190} data={STATUS_FILTER} />}>
        <DataTable label="Modules" columns={columns} rows={list.rows} listing={list} rowKey={(m) => m.name} />
      </ListShell>
    </Stack>
  );
}

export default function Modules({ id }: { id?: string }) {
  const go = useGo();
  const gateways = useApi<Gateways>('/gateways');
  const ready = useSettled(!!(gateways.data || gateways.error));
  const list = gateways.data?.gateways ?? [];
  const current = list.find((g) => g.gateway_id === id)?.gateway_id ?? list[0]?.gateway_id;
  const picker = list.length > 1 && (
    <Select aria-label="Gateway" w={220} value={current ?? null}
      data={list.map((g) => ({ value: g.gateway_id, label: g.name }))} onChange={(v) => v && go('modules', v)} />
  );
  return (
    <Page title="Modules" description="Install and update modules on each gateway.">
      {gateways.error ? <ErrorBlock error={gateways.error} onRetry={gateways.reload} />
        : !ready ? <TableSkeleton columns={['icon', 'two', 'badge', 'actions']} filters={2} />
          : !current ? <EmptyBlock art="gateways" title="No gateways yet" description="Register a gateway first."
            action={<Button onClick={() => go('gateways', 'new')}>Register gateway</Button>} />
            : <ModulesTable key={current} gateway={current} picker={picker} />}
    </Page>
  );
}
