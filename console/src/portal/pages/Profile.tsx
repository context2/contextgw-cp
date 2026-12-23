// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { api } from '../../api';
import { ExternalLink } from '../../icons';
import { Facts, Page, Section } from '../../ui';
import { useAccount } from '../shared';

export default function Profile() {
  const { account } = useAccount();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const tenant = account.tenant.tenant_id;
  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      await api('/account', 'DELETE', { confirm: typed });
      window.location.assign(account.console_url);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Page title="Profile" description="Your sign-in and your account.">
      <Section title="You" actions={(
        <Button variant="default" component="a" href={`${account.console_url}/gate/recovery?app=console`} rightSection={<ExternalLink size={14} />}>
          Change password
        </Button>
      )}>
        <Facts items={[['Name', account.person.name || '—'], ['Email', account.person.email || '—'], ['Signed in with', 'ThunderID']]} />
      </Section>
      {tenant && (
        <Section title="Delete account" description="This removes every organization you own.">
          <div id="delete">
            <Text size="sm" mb="sm">Cancel paid plans first. Type <b className="mono">{tenant}</b> to confirm.</Text>
            <Group align="flex-end">
              <TextInput aria-label="Tenant handle" value={typed} onChange={(e) => setTyped(e.currentTarget.value)} w={260} error={error || undefined} />
              <Button color="red" disabled={typed !== tenant} loading={busy} onClick={() => void remove()}>Delete account</Button>
            </Group>
          </div>
        </Section>
      )}
    </Page>
  );
}
