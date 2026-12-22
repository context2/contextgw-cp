// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, PasswordInput, TextInput } from '@mantine/core';
import { useState } from 'react';
import { type Overview, api, useApi } from '../api';
import { Plus } from '../icons';
import { ErrorBlock, FormGrid, Page, Section, notify, useGo } from '../ui';
import { Loading } from '../ui/Loading';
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
      description="A gateway is a deployment this control plane manages. Registering it stores how to reach it; connecting it turns managed mode on.">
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
        <Section split title="Connection" description="Where the gateway is and the secret that signs the calls to it.">
          <FormGrid>
            <TextInput label="Address" placeholder="https://gateway.example.com" value={draft.url}
              onChange={(e) => setDraft({ ...draft, url: e.currentTarget.value })} />
            <PasswordInput label="Control secret" description="The gateway’s control secret, 32 or more characters. It is stored encrypted when a key is set."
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

export default function Gateways({ id }: { id?: string }) {
  const go = useGo();
  const view = useApi<Overview>('/overview');
  if (id === 'new') return <Register />;
  return (
    <Page title="Gateways" description="Each gateway is a deployment this control plane manages. Connect one to turn managed mode on."
      actions={<Button leftSection={<Plus size={14} />} onClick={() => go('gateways', 'new')}>Register gateway</Button>}>
      {view.error ? <ErrorBlock error={view.error} /> : !view.data ? <Loading compact /> : (
        <Section><GatewayTable rows={view.data.gateways} onChange={view.reload} /></Section>
      )}
    </Page>
  );
}
