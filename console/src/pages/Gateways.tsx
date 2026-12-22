// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, PasswordInput, TextInput } from '@mantine/core';
import { useState } from 'react';
import { type Overview, api, useApi } from '../api';
import { Plus } from '../icons';
import { Dialog, ErrorBlock, FormGrid, Page, Section, notify } from '../ui';
import { Loading } from '../ui/Loading';
import { HANDLE } from './shared';
import { GatewayTable } from './Overview';

const EMPTY = { gateway_id: '', name: '', url: '', region: '', secret: '' };

export default function Gateways() {
  const view = useApi<Overview>('/overview');
  const [draft, setDraft] = useState<typeof EMPTY | null>(null);
  const save = async () => {
    if (!draft) return;
    if (await notify(api('/gateways', 'POST', draft), `Registered ${draft.name}`)) {
      setDraft(null);
      view.reload();
    }
  };
  const valid = draft && HANDLE.test(draft.gateway_id) && draft.name.trim() && /^https?:\/\//.test(draft.url) && draft.secret.length >= 32;
  return (
    <Page title="Gateways" description="Each gateway is a deployment this control plane manages. Connect one to turn managed mode on."
      actions={<Button leftSection={<Plus size={14} />} onClick={() => setDraft(EMPTY)}>Register gateway</Button>}>
      {view.error ? <ErrorBlock error={view.error} /> : !view.data ? <Loading compact /> : (
        <Section><GatewayTable rows={view.data.gateways} onChange={view.reload} /></Section>
      )}
      <Dialog opened={draft !== null} onClose={() => setDraft(null)} title="Register a gateway"
        subtitle="The secret is the gateway’s control secret and is stored encrypted when a key is set."
        footer={(<><Button variant="default" onClick={() => setDraft(null)}>Cancel</Button><Button disabled={!valid} onClick={save}>Register</Button></>)}>
        {draft && (
          <FormGrid>
            <TextInput label="Handle" description="Lower case letters, digits and hyphens" value={draft.gateway_id}
              error={draft.gateway_id && !HANDLE.test(draft.gateway_id) ? 'Not a valid handle' : undefined}
              onChange={(e) => setDraft({ ...draft, gateway_id: e.currentTarget.value })} data-autofocus />
            <TextInput label="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })} />
            <TextInput label="Address" placeholder="https://gateway.example.com" value={draft.url}
              onChange={(e) => setDraft({ ...draft, url: e.currentTarget.value })} />
            <TextInput label="Region" value={draft.region} onChange={(e) => setDraft({ ...draft, region: e.currentTarget.value })} />
            <PasswordInput label="Control secret" description="32 or more characters" value={draft.secret}
              onChange={(e) => setDraft({ ...draft, secret: e.currentTarget.value })} />
          </FormGrid>
        )}
      </Dialog>
    </Page>
  );
}
