// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button, Group, Loader, Select, Text } from '../ui/kit';
import { useEffect, useState } from 'react';
import { api, useApi } from '../api';
import { Download, RefreshCw, Trash } from '../icons';
import { type Column, Confirm, type ConfirmState, DataTable, EmptyBlock, ErrorBlock, ListShell, Page, Summary, useGo, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { PluginIcon } from '../ui/PluginIcon';
import { StatusBadge } from '../ui/status';
import { notice, updateToast } from '../ui/notices';

interface Extra {
  name: string; title?: string; description: string; installed: boolean; version: string | null; latest: string | null; active: boolean;
  blocked?: string | null;
}
type Action = 'install' | 'update' | 'uninstall';
interface Job {
  job_id: string; name: string; action: Action; version: string | null; state: 'queued' | 'running' | 'succeeded' | 'failed';
  result?: { restart_required?: boolean; version?: string } | null; error?: { code: string; detail: string } | null;
}
interface Listing { extras?: Extra[]; install_enabled?: boolean; error?: string; wanted: Record<string, { action: string }>; jobs?: Job[] }
interface Gateways { gateways: { gateway_id: string; name: string; region: string }[] }

const FILTERS = [{ value: 'all', label: 'All modules' }, { value: 'installed', label: 'Installed' }, { value: 'available', label: 'Not installed' },
  { value: 'updates', label: 'Update available' }];
const outdated = (m: Extra) => m.installed && !!m.latest && !!m.version && m.latest !== m.version;
const DOING: Record<Action, string> = { install: 'Installing', update: 'Updating', uninstall: 'Removing' };
const DONE: Record<Action, string> = { install: 'Installed', update: 'Updated', uninstall: 'Removed' };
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
        updateToast(toast, { kind: 'error', text: now.error?.detail ?? `${DOING[job.action]} ${title} failed` });
      } else if (Date.now() - started > PATIENCE) {
        updateToast(toast, { kind: 'info', text: 'Still running on the gateway; check back later' });
        watched.delete(key);
        return;
      } else {
        window.setTimeout(tick, EVERY);
        return;
      }
    } catch (e) {
      updateToast(toast, { kind: 'error', text: (e as Error).message });
    }
    const end = watched.get(key);
    watched.delete(key);
    end?.();
  };
  window.setTimeout(tick, EVERY);
}

function State({ m, job }: { m: Extra; job?: Job }) {
  if (job) return <Group gap={8} component="span" wrap="nowrap"><Loader size="xs" /><StatusBadge tone="neutral">{DOING[job.action]}</StatusBadge></Group>;
  if (m.blocked) return <StatusBadge tone="warning">Blocked</StatusBadge>;
  if (!m.installed) return <StatusBadge tone="neutral">Not installed</StatusBadge>;
  if (outdated(m)) return <StatusBadge tone="warning">Update to {m.latest}</StatusBadge>;
  return <StatusBadge tone="success">{m.active ? 'Installed, in use' : 'Installed'}{m.version ? ` ${m.version}` : ''}</StatusBadge>;
}

function Modules({ gateway }: { gateway: string }) {
  const view = useApi<Listing>(`/gateways/${gateway}/plugins`);
  const [filter, setFilter] = useState('all');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [jobs, setJobs] = useState<Record<string, Job>>({});
  const d = view.data;
  const titleOf = (name: string) => d?.extras?.find((m) => m.name === name)?.title ?? name;
  const track = (job: Job) => {
    setJobs((j) => ({ ...j, [job.name]: job }));
    follow(gateway, job, titleOf(job.name), () => {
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
  const extras = d?.extras ?? [];
  const list = useListing(extras.filter((m) => filter === 'all' || (filter === 'installed' && m.installed)
    || (filter === 'available' && !m.installed) || (filter === 'updates' && outdated(m))), {
    search: (m) => [m.title, m.name, m.description], sorts: { name: (m) => (m.title ?? m.name).toLowerCase() }, sort: ['name', 'asc'], pageSize: 100,
  });
  const change = async (m: Extra, action: Action) => {
    setBusy(m.name);
    try {
      const out = await api<{ name: string; state: string; job_id?: string }>(`/gateways/${gateway}/plugins`, 'POST', { name: m.name, action });
      if (out.job_id) {
        track({ job_id: out.job_id, name: m.name, action, version: null, state: 'running' });
        return;
      }
      notice({ kind: 'success', text: out.state === 'pending' ? `${m.title ?? m.name} waits for the gateway` : `${DONE[action]} ${m.title ?? m.name}` });
      view.reload();
    } catch (e) {
      notice({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const remove = (m: Extra) => setConfirm({
    title: `Remove ${m.title ?? m.name}?`, label: 'Remove', danger: true,
    body: `It is uninstalled from ${gateway}, with the packages only it needed. A module in use cannot be removed.`,
    run: () => change(m, 'uninstall'),
  });
  const actions = (m: Extra) => {
    if (jobs[m.name]) {
      return <Button variant="default" disabled leftSection={<Loader size="xs" />}>{DOING[jobs[m.name].action]}</Button>;
    }
    if (!m.installed) {
      return <Button variant="default" leftSection={<Download size={16} />} loading={busy === m.name} disabled={!d?.install_enabled || !!m.blocked}
        onClick={() => change(m, 'install')}>Install</Button>;
    }
    if (outdated(m)) {
      return <Button variant="default" leftSection={<RefreshCw size={16} />} loading={busy === m.name} onClick={() => change(m, 'update')}>Update</Button>;
    }
    return m.active ? null : <Button variant="default" leftSection={<Trash size={16} />} loading={busy === m.name} onClick={() => remove(m)}>Remove</Button>;
  };

  const columns: Column<Extra>[] = [
    { key: 'name', title: 'Module', sortable: true, render: (m) => (
      <Group gap={12} wrap="nowrap" align="flex-start">
        <PluginIcon name={m.name} kind="module" size={36} />
        <div style={{ minWidth: 0 }}>
          <Text size="sm" fw={500}>{m.title ?? m.name} <Text span size="xs" c="dimmed" className="mono">{m.name}</Text></Text>
          <Text size="xs" c="dimmed" lineClamp={2}>{m.description}</Text>
        </div>
      </Group>) },
    { key: 'state', title: 'Status', width: 220, render: (m) => <State m={m} job={jobs[m.name]} /> },
    { key: 'actions', title: <span className="sr-only">Actions</span>, width: 140, align: 'right', render: (m) => actions(m) },
  ];
  if (view.error) return <ErrorBlock error={view.error} />;
  if (!d) return <Loading />;
  if (d.error) {
    return (
      <Alert color="yellow" title="This gateway cannot manage modules yet">
        {d.error}{Object.keys(d.wanted).length > 0 && ` Waiting for the gateway: ${Object.keys(d.wanted).join(', ')}.`}
      </Alert>
    );
  }
  return (
    <>
      <Summary items={[
        { label: 'Installed', info: 'Modules installed on this gateway.', value: extras.filter((m) => m.installed).length },
        { label: 'In use', info: 'Installed modules that something on the gateway uses; these cannot be removed.', value: extras.filter((m) => m.active).length },
        { label: 'Updates', info: 'Installed modules with a newer version that fits this gateway.', value: extras.filter(outdated).length },
      ]} />
      {d.install_enabled === false && <Alert color="gray">Installing is turned off on this gateway, so modules can only be removed or updated.</Alert>}
      <ListShell state={{ loading: false, count: extras.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
        placeholder="Search modules" empty={{ art: 'plugins', title: 'No modules yet', description: 'The gateway reports no modules.',
          action: <Button variant="default" leftSection={<RefreshCw size={16} />} onClick={view.reload}>Refresh</Button> }}
        toolbar={<Select aria-label="Show" w={190} size="dense" value={filter} data={FILTERS} onChange={(v) => v && setFilter(v)} />}>
        <DataTable label="Modules" columns={columns} rows={list.filtered} listing={list} rowKey={(m) => m.name} />
      </ListShell>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}

export default function Plugins({ id }: { id?: string }) {
  const go = useGo();
  const gateways = useApi<Gateways>('/gateways');
  const list = gateways.data?.gateways ?? [];
  const current = list.find((g) => g.gateway_id === id)?.gateway_id ?? list[0]?.gateway_id;
  return (
    <Page title="Plugins" description="Install and update modules on each gateway."
      actions={list.length > 0 && (
        <Select aria-label="Gateway" w={260} maw="100%" value={current ?? null}
          data={list.map((g) => ({ value: g.gateway_id, label: `${g.name} (${g.gateway_id})` }))} onChange={(v) => v && go('plugins', v)} />
      )}>
      {gateways.error ? <ErrorBlock error={gateways.error} />
        : !gateways.data ? <Loading />
          : !current ? <EmptyBlock art="gateways" title="No gateways yet" description="Register a gateway first."
            action={<Button onClick={() => go('gateways', 'new')}>Register gateway</Button>} />
            : <Modules key={current} gateway={current} />}
    </Page>
  );
}
