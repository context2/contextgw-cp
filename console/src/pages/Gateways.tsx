// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { type ReactNode, useEffect, useState } from 'react';
import { type GatewayDetail, type Overview, api, useApi } from '../api';
import { type Problem, describe } from '../errors';
import { KeyRound, Plus } from '../icons';
import {
  ActionButton, CodeBlock, Dialog, ErrorBlock, Facts, Page, Section, Stamp, Summary, notify, useGo, useSaving,
} from '../ui';
import { Inline, Row, Rows } from '../ui/FormRows';
import { Alert, Button, Checkbox, Group, PasswordInput, Stack, Text, TextInput } from '../ui/kit';
import { SectionSkeleton, SummarySkeleton, TableSkeleton, useSettled } from '../ui/Loading';
import { StatusBadge } from '../ui/status';
import { PageTabs, TabPanel, useTab } from '../ui/Tabs';
import { GatewayTable } from './Overview';
import { HANDLE } from './shared';

const EMPTY = { gateway_id: '', name: '', url: '', region: '', secret: '' };
const URL_OK = /^https?:\/\//;

function Register() {
  const go = useGo();
  const [draft, setDraft] = useState(EMPTY);
  const [saving, save] = useSaving();
  const valid = HANDLE.test(draft.gateway_id) && !!draft.name.trim() && URL_OK.test(draft.url) && draft.secret.length >= 32;
  const register = async () => { if (await save(() => api('/gateways', 'POST', draft), `Registered ${draft.name}`)) go('gateways'); };
  const set = (patch: Partial<typeof EMPTY>) => setDraft({ ...draft, ...patch });
  return (
    <Page title="Register a gateway" crumbs={[{ label: 'Gateways', to: ['gateways'] }, { label: 'Register a gateway' }]}
      description="A deployment this control plane will manage." create saveLabel="Register gateway" onSave={register}
      onDiscard={() => go('gateways')} saving={saving} saveReady={valid}>
      <Section title="Gateway" description="How people recognise it.">
        <Rows>
          <Row label="Handle" description="Lowercase letters, digits and hyphens." htmlFor="g-handle" required>
            <TextInput id="g-handle" aria-label="Handle" value={draft.gateway_id} autoFocus
              error={draft.gateway_id && !HANDLE.test(draft.gateway_id) ? 'Not a valid handle' : undefined}
              onChange={(e) => set({ gateway_id: e.currentTarget.value })} />
          </Row>
          <Row label="Name" htmlFor="g-name" required>
            <TextInput id="g-name" aria-label="Name" value={draft.name} onChange={(e) => set({ name: e.currentTarget.value })} />
          </Row>
          <Row label="Region" description="Where it runs, for people to read." htmlFor="g-region">
            <TextInput id="g-region" aria-label="Region" value={draft.region} placeholder="Optional" onChange={(e) => set({ region: e.currentTarget.value })} />
          </Row>
        </Rows>
      </Section>
      <Section title="Connection" description="Its address and control secret.">
        <Rows>
          <Row label="Address" description="Where the control plane reaches it." htmlFor="g-url" required>
            <TextInput id="g-url" aria-label="Address" placeholder="https://gateway.example.com" value={draft.url}
              error={draft.url && !URL_OK.test(draft.url) ? 'Starts with https://' : undefined} onChange={(e) => set({ url: e.currentTarget.value })} />
          </Row>
          <Row label="Control secret" description="32 or more characters. Stored encrypted." htmlFor="g-secret" required>
            <PasswordInput id="g-secret" aria-label="Control secret" value={draft.secret} onChange={(e) => set({ secret: e.currentTarget.value })} />
          </Row>
        </Rows>
      </Section>
    </Page>
  );
}

// The last poll's failure: its title as a neutral badge, the moment it happened, then the sentence that says what to do
function LastError({ title, text, at }: { title?: string; text: string; at?: string }) {
  return (
    <Stack gap={4} align="flex-end" sx={{ maxWidth: 400, textAlign: 'right' }}>
      <Group gap={8} wrap="nowrap"><StatusBadge tone="neutral">{title ?? 'Poll failed'}</StatusBadge><Stamp iso={at} /></Group>
      <Text size="sm">{text}</Text>
    </Stack>
  );
}

// Step one of a rotation: the new secret is shown once, then the gateway takes it on its own time
function Rotate({ gid, opened, onClose, onDone }: { gid: string; opened: boolean; onClose: () => void; onDone: () => void }) {
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Problem | null>(null);
  useEffect(() => { if (opened) { setSecret(''); setError(null); } }, [opened]);
  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      setSecret((await api<{ secret: string }>(`/gateways/${gid}/secret`, 'POST')).secret);
      onDone();
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog opened={opened} onClose={onClose} busy={busy} error={error ?? undefined} icon={<KeyRound size={20} />} title="Rotate secret"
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

const DETAIL_TABS = [{ id: 'status', label: 'Status' }, { id: 'settings', label: 'Settings' }, { id: 'secret', label: 'Secret' }];

function Detail({ gid }: { gid: string }) {
  const view = useApi<GatewayDetail>(`/gateways/${gid}`);
  const [draft, setDraft] = useState({ name: '', url: '', region: '' });
  const [force, setForce] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [saving, save] = useSaving();
  const [tab, setTab] = useTab(DETAIL_TABS);
  const ready = useSettled(!!(view.data || view.error));
  const g = ready ? view.data : undefined;
  useEffect(() => { if (g) setDraft({ name: g.name, url: g.url, region: g.region }); }, [g]);
  const changed = !!g && (draft.name !== g.name || draft.url !== g.url || draft.region !== g.region);
  const apply = async () => {
    if (await save(() => api(`/gateways/${gid}`, 'PATCH', { ...draft, force }), `Saved ${draft.name}`)) { setForce(false); view.refresh(); }
  };
  const toggle = async () => {
    if (!g) return;
    const on = !g.health.connected;
    await notify(api(`/gateways/${gid}/connect?on=${on}`, 'POST'), on ? `Connected ${g.name}` : `Disconnected ${g.name}`);
    view.refresh();
  };
  const abandon = async () => { if (await notify(api(`/gateways/${gid}/secret/next`, 'DELETE'), 'Rotation abandoned')) view.refresh(); };
  if (view.error) return <Page title="Gateway"><ErrorBlock error={view.error} onRetry={view.reload} /></Page>;
  if (!g) {
    return (
      <Page title="" crumbs={[{ label: 'Gateways', to: ['gateways'] }, { label: '' }]}
        tabs={<PageTabs id="gateway" tabs={DETAIL_TABS} value={tab} onChange={setTab} />}>
        <SectionSkeleton rows={10} cols />
      </Page>
    );
  }
  const up = g.health.up;
  const editing = tab === 'settings';
  return (
    <Page title={g.name} crumbs={[{ label: 'Gateways', to: ['gateways'] }, { label: g.name }]}
      description="Its health, address and control secret."
      actions={!editing && up && <ActionButton variant="default" onClick={toggle}>{g.health.connected ? 'Disconnect' : 'Connect'}</ActionButton>}
      onSave={editing ? apply : undefined} dirty={changed} saving={saving}
      saveReady={!!draft.name.trim() && URL_OK.test(draft.url)} onDiscard={() => setDraft({ name: g.name, url: g.url, region: g.region })}
      lead={g.secret.pending && (
        <Alert color="yellow" title="Secret rotation pending"
          action={<ActionButton size="xs" variant="default" onClick={abandon}>Abandon rotation</ActionButton>}>
          The gateway still answers to the old secret.
        </Alert>
      )}
      tabs={<PageTabs id="gateway" tabs={DETAIL_TABS} value={tab} onChange={setTab} />}>
      <TabPanel id="gateway" value={tab}>
        {tab === 'status' && (
          <Section title="Details" description="What the gateway said on its last poll.">
            <Facts cols items={[
              ['Handle', <span key="h" className="mono">{g.gateway_id}</span>],
              ['Address', <span key="u" className="mono">{g.url}</span>],
              ['Status', <StatusBadge key="s" tone={up ? 'success' : 'danger'}>{up ? 'Up' : 'Down'}</StatusBadge>],
              ['Connected', g.health.connected ? 'Yes, it takes orders from here' : 'No'],
              ['Version', g.health.version ?? '—'],
              ['Control API level', g.health.adapter ?? '—'],
              ['Organizations', g.orgs],
              ['Tenants', g.tenants],
              ['Last poll', <Stamp key="p" iso={g.health.at} />],
              ...(g.health.error
                ? [['Last error', <LastError key="e" title={g.health.error_title} text={g.health.error} at={g.health.at} />] as [string, ReactNode]]
                : []),
            ]} />
          </Section>
        )}
        {editing && (
          <Section title="Settings" description="Its name, address and region.">
            <Rows>
              <Row label="Name" htmlFor="gd-name" required>
                <TextInput id="gd-name" aria-label="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })} />
              </Row>
              <Row label="Region" description="Where it runs, for people to read." htmlFor="gd-region">
                <TextInput id="gd-region" aria-label="Region" value={draft.region} onChange={(e) => setDraft({ ...draft, region: e.currentTarget.value })} />
              </Row>
              <Row label="Address" description="Where the control plane reaches it." htmlFor="gd-url" required>
                <TextInput id="gd-url" aria-label="Address" value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.currentTarget.value })}
                  error={draft.url && !URL_OK.test(draft.url) ? 'Starts with https://' : undefined} />
              </Row>
              <Row label="Save even if it does not answer" description="Skips the check that the new address answers.">
                <Inline><Checkbox aria-label="Save even if it does not answer" checked={force} onChange={(e) => setForce(e.currentTarget.checked)} /></Inline>
              </Row>
            </Rows>
          </Section>
        )}
        {tab === 'secret' && (
          <Section title="Control secret" description="Signs every call to the gateway."
            actions={<Button variant="default" leftSection={<KeyRound size={16} />} onClick={() => setRotating(true)}>Rotate secret</Button>}>
            <Facts items={[
              ['Secret', g.secret.set ? 'Set, and never shown again' : 'Not set'],
              ['Rotated', <Stamp key="r" iso={g.secret.rotated_at} />],
              ['Rotation', g.secret.pending ? 'Waiting for the gateway to switch' : 'None in progress'],
            ]} />
          </Section>
        )}
      </TabPanel>
      <Rotate gid={gid} opened={rotating} onClose={() => setRotating(false)} onDone={view.refresh} />
    </Page>
  );
}

export default function Gateways({ id }: { id?: string }) {
  const go = useGo();
  const view = useApi<Overview>(id ? null : '/overview');
  const ready = useSettled(!!(view.data || view.error));
  if (id === 'new') return <Register />;
  if (id) return <Detail gid={id} />;
  const rows = view.data?.gateways ?? [];
  return (
    <Page title="Gateways" description="Deployments this control plane manages and signs."
      actions={<Button leftSection={<Plus size={16} />} onClick={() => go('gateways', 'new')}>Register gateway</Button>}>
      {view.error ? <ErrorBlock error={view.error} onRetry={view.reload} /> : !ready || !view.data ? <><SummarySkeleton /><TableSkeleton toolbar={false} rows={3} columns={['two', 'text', 'badge', 'text', 'num']} /></> : (
        <>
          <Summary icon="gateways" items={[
            { label: 'Gateways', info: 'Deployments registered here.', value: rows.length },
            { label: 'Up', info: 'Gateways that answered the last poll.', value: rows.filter((g) => g.up).length },
            { label: 'Not connected', info: 'Gateways that take no orders from here.', value: rows.filter((g) => !g.connected).length },
            { label: 'Organizations', info: 'Organizations kept on every gateway.', value: rows.reduce((n, g) => n + g.orgs, 0) },
          ]} />
          <GatewayTable rows={rows} />
        </>
      )}
    </Page>
  );
}
