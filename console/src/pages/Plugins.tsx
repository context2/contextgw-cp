// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button, Group, Text } from '@mantine/core';
import { api, useApi } from '../api';
import { type Column, DataTable, ErrorBlock, Page, Section, notify } from '../ui';
import { Loading } from '../ui/Loading';
import { StatusBadge } from '../ui/status';

interface Extra { name: string; title?: string; description: string; installed: boolean; version: string | null; latest: string | null; active: boolean }
interface Listing { extras?: Extra[]; install_enabled?: boolean; error?: string; wanted: Record<string, { action: string }> }

export default function Plugins() {
  const view = useApi<{ gateways: Record<string, Listing> }>('/plugins');
  const change = async (gateway: string, name: string, action: string) => {
    await notify(api(`/gateways/${gateway}/plugins`, 'POST', { name, action }), `${name}: ${action} sent`);
    view.reload();
  };
  return (
    <Page title="Plugins" description="Modules are installed on each gateway from here only. The list is what each gateway reports.">
      {view.error ? <ErrorBlock error={view.error} /> : !view.data ? <Loading compact /> : (
        Object.entries(view.data.gateways).map(([gid, g]) => {
          const columns: Column<Extra>[] = [
            { key: 'name', title: 'Module', render: (m) => (<><Text size="sm" fw={500}>{m.title ?? m.name}</Text><Text size="xs" c="dimmed" className="mono">{m.name}</Text></>) },
            { key: 'description', title: 'What it does', render: (m) => <Text size="sm" c="dimmed">{m.description}</Text> },
            { key: 'state', title: 'State', render: (m) => (m.installed
              ? <StatusBadge tone="success">{m.version ? `Installed ${m.version}` : 'Installed'}{m.active ? ', in use' : ''}</StatusBadge>
              : <StatusBadge tone="neutral">Not installed</StatusBadge>) },
            { key: 'latest', title: 'Latest', render: (m) => m.latest ?? '—' },
            { key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', render: (m) => (
              <Group gap={6} justify="flex-end">
                {!m.installed && <Button size="xs" variant="default" disabled={!g.install_enabled} onClick={() => change(gid, m.name, 'install')}>Install</Button>}
                {m.installed && m.latest && m.latest !== m.version && <Button size="xs" variant="default" onClick={() => change(gid, m.name, 'update')}>Update</Button>}
                {m.installed && !m.active && <Button size="xs" variant="default" color="red" onClick={() => change(gid, m.name, 'uninstall')}>Remove</Button>}
              </Group>) },
          ];
          return (
            <Section key={gid} title={gid} description={g.install_enabled === false ? 'Installing is turned off on this gateway.' : undefined}>
              {g.error ? (
                <Alert color="yellow" variant="light" title="This gateway has no modules API">
                  {g.error}{Object.keys(g.wanted).length > 0 && ` Waiting for the gateway: ${Object.keys(g.wanted).join(', ')}.`}
                </Alert>
              ) : <DataTable label={`Modules on ${gid}`} columns={columns} rows={g.extras ?? []} rowKey={(m) => m.name} />}
            </Section>
          );
        })
      )}
    </Page>
  );
}
