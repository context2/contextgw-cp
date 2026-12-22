// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button, Select } from '@mantine/core';
import { useState } from 'react';
import { api, useApi } from '../api';
import { Download, RefreshCw, Trash } from '../icons';
import { Confirm, type ConfirmState, EmptyBlock, ErrorBlock, ListShell, Page, Summary, notify, useGo, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { MarketRow } from '../ui/MarketRow';
import { PluginIcon } from '../ui/PluginIcon';
import { StatusBadge } from '../ui/status';

interface Extra {
  name: string; title?: string; description: string; installed: boolean; version: string | null; latest: string | null; active: boolean;
  blocked?: string | null;
}
interface Listing { extras?: Extra[]; install_enabled?: boolean; error?: string; wanted: Record<string, { action: string }> }
interface Gateways { gateways: { gateway_id: string; name: string; region: string }[] }

const FILTERS = [{ value: 'all', label: 'All modules' }, { value: 'installed', label: 'Installed' }, { value: 'available', label: 'Not installed' },
  { value: 'updates', label: 'Update available' }];
const outdated = (m: Extra) => m.installed && !!m.latest && !!m.version && m.latest !== m.version;

function State({ m }: { m: Extra }) {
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
  const d = view.data;
  const extras = d?.extras ?? [];
  const list = useListing(extras.filter((m) => filter === 'all' || (filter === 'installed' && m.installed)
    || (filter === 'available' && !m.installed) || (filter === 'updates' && outdated(m))), {
    search: (m) => [m.title, m.name, m.description], sorts: { name: (m) => (m.title ?? m.name).toLowerCase() }, sort: ['name', 'asc'], pageSize: 100,
  });
  const change = async (m: Extra, action: 'install' | 'update' | 'uninstall') => {
    setBusy(m.name);
    const text = { install: 'Installed', update: 'Updated', uninstall: 'Removed' }[action];
    await notify(api(`/gateways/${gateway}/plugins`, 'POST', { name: m.name, action }), `${text} ${m.title ?? m.name}`, `${action}ing…`.replace('uninstalling', 'removing'));
    setBusy(null);
    view.reload();
  };
  const remove = (m: Extra) => setConfirm({
    title: `Remove ${m.title ?? m.name}?`, label: 'Remove', danger: true,
    body: `It is uninstalled from ${gateway}, with the packages only it needed. A module in use cannot be removed.`,
    run: () => change(m, 'uninstall'),
  });
  const actions = (m: Extra) => {
    if (!m.installed) {
      return <Button variant="default" leftSection={<Download size={13} />} loading={busy === m.name} disabled={!d?.install_enabled || !!m.blocked}
        onClick={() => change(m, 'install')}>Install</Button>;
    }
    if (outdated(m)) {
      return <Button variant="default" leftSection={<RefreshCw size={13} />} loading={busy === m.name} onClick={() => change(m, 'update')}>Update</Button>;
    }
    return m.active ? null : <Button variant="default" leftSection={<Trash size={13} />} loading={busy === m.name} onClick={() => remove(m)}>Remove</Button>;
  };

  if (view.error) return <ErrorBlock error={view.error} />;
  if (!d) return <Loading compact />;
  if (d.error) {
    return (
      <Alert color="yellow" variant="light" title="This gateway cannot manage modules yet">
        {d.error}{Object.keys(d.wanted).length > 0 && ` Waiting for the gateway: ${Object.keys(d.wanted).join(', ')}.`}
      </Alert>
    );
  }
  return (
    <>
      <Summary perRow={3} items={[
        { label: 'Installed', info: 'Modules installed on this gateway.', value: extras.filter((m) => m.installed).length },
        { label: 'In use', info: 'Installed modules that something on the gateway uses; these cannot be removed.', value: extras.filter((m) => m.active).length },
        { label: 'Updates', info: 'Installed modules with a newer version that fits this gateway.', value: extras.filter(outdated).length },
      ]} />
      {d.install_enabled === false && <Alert color="gray" variant="light">Installing is turned off on this gateway, so modules can only be removed or updated.</Alert>}
      <ListShell state={{ loading: false, count: extras.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
        placeholder="Search modules" empty={{ art: 'marketplace', title: 'No modules', description: 'The gateway reports no modules.' }}
        toolbar={<Select aria-label="Show" w={190} value={filter} data={FILTERS} onChange={(v) => v && setFilter(v)} />}>
        <div className="mlist">
          {list.filtered.map((m) => (
            <MarketRow key={m.name} icon={<PluginIcon name={m.name} kind="module" size={44} />} title={m.title ?? m.name} id={m.name}
              description={m.description} status={<State m={m} />} actions={actions(m)} />
          ))}
        </div>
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
    <Page title="Plugins" description="Modules are installed on each gateway from here only. Choose a gateway to see what it reports."
      actions={list.length > 0 && (
        <Select aria-label="Gateway" w={260} allowDeselect={false} value={current ?? null}
          data={list.map((g) => ({ value: g.gateway_id, label: `${g.name} (${g.gateway_id})` }))} onChange={(v) => v && go('plugins', v)} />
      )}>
      {gateways.error ? <ErrorBlock error={gateways.error} />
        : !gateways.data ? <Loading compact />
          : !current ? <EmptyBlock art="marketplace" title="No gateways yet" description="Register a gateway first, then its modules appear here." />
            : <Modules key={current} gateway={current} />}
    </Page>
  );
}
