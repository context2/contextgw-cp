// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button, Checkbox, Group, PasswordInput, Text, TextInput } from '@mantine/core';
import { type ReactNode, useEffect, useState } from 'react';
import { type GatewayDetail, type Overview, api, useApi } from '../api';
import { KeyRound, Plus } from '../icons';
import {
  ActionButton, CodeBlock, Dialog, ErrorBlock, Facts, FormGrid, Page, Section, Summary, TimeAgo, notify, useGo,
} from '../ui';
import { StatusBadge } from '../ui/status';
import { Loading } from '../ui/Loading';
import { PageTabs, TabPanel, useTab } from '../ui/Tabs';
import { HANDLE } from './shared';
import { GatewayTable } from './Overview';

const EMPTY = { gateway_id: '', name: '', url: '', region: '', secret: '' };

function Register() {
  const go = useGo();
  const [draft, setDraft] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const valid = HANDLE.test(draft.gateway_id) && draft.name.trim() && /^https?:\/\//.test(draft.url) && draft.secret.length >= 32;
  const save = async () => {
    setBusy(true);
    if (await notify(api('/gateways', 'POST', draft), `Registered ${draft.name}`)) go('gateways');
    setBusy(false);
  };
  return (
    <Page title="Register a gateway" crumbs={[{ label: 'Gateways', to: ['gateways'] }, { label: 'Register' }]}
      description="A deployment this control plane manages.">
      <div className="split-form">
        <Section split title="Gateway" description="How people recognise it.">
          <FormGrid>
            <TextInput label="Handle" description="Lower case letters, digits and hyphens" value={draft.gateway_id}
              error={draft.gateway_id && !HANDLE.test(draft.gateway_id) ? 'Not a valid handle' : undefined}
              onChange={(e) => setDraft({ ...draft, gateway_id: e.currentTarget.value })} data-autofocus />
            <TextInput label="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })} />
            <TextInput label="Region" value={draft.region} onChange={(e) => setDraft({ ...draft, region: e.currentTarget.value })} />
          </FormGrid>
        </Section>
        <Section split title="Connection" description="Its address and control secret.">
          <FormGrid>
            <TextInput label="Address" placeholder="https://gateway.example.com" value={draft.url}
              onChange={(e) => setDraft({ ...draft, url: e.currentTarget.value })} />
            <PasswordInput label="Control secret" description="32 or more characters. Stored encrypted."
              value={draft.secret} onChange={(e) => setDraft({ ...draft, secret: e.currentTarget.value })} />
          </FormGrid>
        </Section>
      </div>
      <Group justify="flex-end" gap={8}>
        <Button variant="default" onClick={() => go('gateways')}>Cancel</Button>
        <Button disabled={!valid} loading={busy} onClick={save}>Register gateway</Button>
      </Group>
    </Page>
  );
}

// Step one of a rotation: the new secret is shown once, then the gateway takes it on its own time
function Rotate({ gid, opened, onClose, onDone }: { gid: string; opened: boolean; onClose: () => void; onDone: () => void }) {
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (opened) { setSecret(''); setError(''); } }, [opened]);
  const start = async () => {
    setBusy(true);
    setError('');
    try {
      setSecret((await api<{ secret: string }>(`/gateways/${gid}/secret`, 'POST')).secret);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog opened={opened} onClose={onClose} busy={busy} error={error} icon={<KeyRound size={18} />} title="Rotate secret"
      subtitle="The old secret works until the switch." footer={secret
        ? <Button onClick={onClose}>Done</Button>
        : <><Button variant="default" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={start}>Make a new secret</Button></>}>
      {secret ? (
        <>
          <CodeBlock code={secret} />
          <Text size="sm">Set this as the gateway&apos;s control secret, then restart it. The control plane switches when the gateway answers.</Text>
          <Text size="xs" c="dimmed">It is not shown again.</Text>
        </>
      ) : <Text size="sm" c="dimmed">A new random secret is made and kept beside the current one.</Text>}
    </Dialog>
  );
}

type Fact = [string, ReactNode];
const DETAIL_TABS = [
  { id: 'status', label: 'Status' }, { id: 'settings', label: 'Settings' }, { id: 'secret', label: 'Secret' },
];

function Detail({ gid }: { gid: string }) {
  const view = useApi<GatewayDetail>(`/gateways/${gid}`);
  const [draft, setDraft] = useState({ name: '', url: '', region: '' });
  const [force, setForce] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [tab, setTab] = useTab(DETAIL_TABS);
  const g = view.data;
  useEffect(() => { if (g) setDraft({ name: g.name, url: g.url, region: g.region }); }, [g]);
  const changed = !!g && (draft.name !== g.name || draft.url !== g.url || draft.region !== g.region);
  const save = async () => {
    const done = await notify(api(`/gateways/${gid}`, 'PATCH', { ...draft, force }), `Saved ${draft.name}`);
    if (done) { setForce(false); view.refresh(); }
  };
  const toggle = async () => {
    if (!g) return;
    const on = !g.health.connected;
    const done = on ? `Connected ${g.name}` : `Disconnected ${g.name}`;
    await notify(api(`/gateways/${gid}/connect?on=${on}`, 'POST'), done);
    view.refresh();
  };
  const abandon = async () => { if (await notify(api(`/gateways/${gid}/secret/next`, 'DELETE'), 'Rotation abandoned')) view.refresh(); };
  if (view.error) return <Page title="Gateway"><ErrorBlock error={view.error} /></Page>;
  const up = g?.health.up;
  return (
    <Page title={g?.name ?? ''} crumbs={[{ label: 'Gateways', to: ['gateways'] }, { label: g?.name ?? '' }]}
      description={g ? `${g.gateway_id} at ${g.url}.` : undefined}
      actions={g?.health.up && (
        <ActionButton variant="default" onClick={toggle}>{g.health.connected ? 'Disconnect' : 'Connect'}</ActionButton>
      )}
      lead={g && (
        <>
          <Summary perRow={4} items={[
            { label: 'Status', info: 'Whether it answered the last poll.',
              value: <StatusBadge tone={up ? 'success' : 'danger'}>{up ? 'Up' : 'Down'}</StatusBadge> },
            { label: 'Version', info: 'The gateway release it reports.', value: g.health.version ?? '—' },
            { label: 'Adapter', info: 'The control API level it speaks.', value: g.health.adapter ?? '—' },
            { label: 'Organizations', info: 'Organizations this control plane keeps on it.', value: g.orgs },
          ]} />
          {g.secret.pending && (
            <Alert color="yellow" variant="light" title="Secret rotation pending">
              <Group justify="space-between" gap={8}>
                <Text size="sm">The gateway still answers to the old secret.</Text>
                <ActionButton size="xs" variant="default" onClick={abandon}>Abandon rotation</ActionButton>
              </Group>
            </Alert>
          )}
        </>
      )}
      tabs={g && <PageTabs id="gateway" tabs={DETAIL_TABS} value={tab} onChange={setTab} />}>
      {!g && <Loading />}
      {g && (
        <TabPanel id="gateway" value={tab}>
          {tab === 'status' && (
            <Section title="Health" description="What the gateway said on its last poll.">
              <Facts items={[
                ['Reachable', up ? 'Yes' : 'No'],
                ['Connected', g.health.connected ? 'Yes, it takes orders from here' : 'No'],
                ['Last poll', g.health.at ? <TimeAgo iso={g.health.at} /> : '—'],
                ['Tenants', g.tenants],
                ...(g.health.error
                  ? [['Last error', <span key="e" className="mono">{g.health.error}</span>] as Fact] : []),
              ]} />
            </Section>
          )}
          {tab === 'settings' && (
            <div className="split-form">
              <Section split title="Gateway" description="Its name, address and region, editable here.">
                <FormGrid>
                  <TextInput label="Name" value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })} />
                  <TextInput label="Region" value={draft.region}
                    onChange={(e) => setDraft({ ...draft, region: e.currentTarget.value })} />
                  <TextInput label="Address" value={draft.url}
                    onChange={(e) => setDraft({ ...draft, url: e.currentTarget.value })}
                    error={draft.url && !/^https?:\/\//.test(draft.url) ? 'Starts with https://' : undefined} />
                  <Checkbox mt={30} label="Save even if it does not answer" checked={force}
                    onChange={(e) => setForce(e.currentTarget.checked)} />
                </FormGrid>
                <Group justify="flex-end" mt="md" gap={8}>
                  <Button variant="default" disabled={!changed}
                    onClick={() => setDraft({ name: g.name, url: g.url, region: g.region })}>Reset</Button>
                  <ActionButton onClick={save}
                    disabled={!changed || !draft.name.trim() || !/^https?:\/\//.test(draft.url)}>
                    Save
                  </ActionButton>
                </Group>
              </Section>
            </div>
          )}
          {tab === 'secret' && (
            <Section title="Control secret" description="Signs every call to the gateway."
              actions={(
                <Button variant="default" leftSection={<KeyRound size={14} />} onClick={() => setRotating(true)}>
                  Rotate secret
                </Button>
              )}>
              <Facts items={[
                ['Secret', g.secret.set ? 'Set, and never shown again' : 'Not set'],
                ['Rotated', g.secret.rotated_at ? <TimeAgo iso={g.secret.rotated_at} /> : 'Never'],
                ['Rotation', g.secret.pending ? 'Waiting for the gateway to switch' : 'None in progress'],
              ]} />
            </Section>
          )}
        </TabPanel>
      )}
      <Rotate gid={gid} opened={rotating} onClose={() => setRotating(false)} onDone={view.refresh} />
    </Page>
  );
}

export default function Gateways({ id }: { id?: string }) {
  const go = useGo();
  const view = useApi<Overview>(id ? null : '/overview');
  if (id === 'new') return <Register />;
  if (id) return <Detail gid={id} />;
  return (
    <Page title="Gateways" description="Deployments this control plane manages."
      actions={<Button leftSection={<Plus size={14} />} onClick={() => go('gateways', 'new')}>Register gateway</Button>}>
      {view.error ? <ErrorBlock error={view.error} /> : !view.data ? <Loading /> : (
        <Section><GatewayTable rows={view.data.gateways} /></Section>
      )}
    </Page>
  );
}
