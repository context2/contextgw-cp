// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button, Group, List, Text, TextInput } from '../../ui/kit';
import { useState } from 'react';
import { api, session } from '../../api';
import { ExternalLink, LogOut } from '../../icons';
import { Facts, Page, Section, useGo } from '../../ui';
import { PageTabs, TabPanel, useTab } from '../../ui/Tabs';
import { useAccount } from '../shared';

const LIVE = ['active', 'trialing', 'past_due'];
const WORD = 'DELETE';

function DeleteAccount({ confirmWith }: { confirmWith: string }) {
  const go = useGo();
  const { account } = useAccount();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const paying = account.orgs.filter((o) => o.relation === 'owner' && o.plan.price > 0
    && LIVE.includes(o.billing.status));
  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      await api('/account', 'DELETE', { confirm: confirmWith });  // the person types the word; the account is named here
      window.location.assign(account.console_url);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Section title="Delete account" description="This removes every organization you own, for good.">
      <div id="delete" style={{ display: 'grid', gap: 16 }}>
        {paying.length > 0 && (
          <Alert color="yellow" title="Cancel paid plans first.">
            <List size="sm" spacing={2}>
              {paying.map((o) => <List.Item key={o.key}>{o.name}, {o.plan.name}</List.Item>)}
            </List>
            <Button mt="sm" size="xs" variant="default" onClick={() => go('billing')}>Open billing</Button>
          </Alert>
        )}
        <Text size="sm">Type <b className="mono">{WORD}</b> to confirm. This cannot be undone.</Text>
        <Group align="flex-start">
          <TextInput aria-label={`Type ${WORD} to confirm`} value={typed} onChange={(e) => setTyped(e.currentTarget.value)}
            w={260} maw="100%" error={error || undefined} autoComplete="off" />
          <Button color="red" disabled={typed !== WORD} loading={busy} onClick={() => void remove()}>
            Delete account
          </Button>
        </Group>
      </div>
    </Section>
  );
}

export default function Profile() {
  const { account } = useAccount();
  const owner = account.tenant.tenant_id;
  const tabs = [{ id: 'profile', label: 'Profile' }, { id: 'security', label: 'Security' },
    ...(owner ? [{ id: 'danger', label: 'Danger Zone' }] : [])];
  const [tab, setTab] = useTab(tabs);
  return (
    <Page title="Profile" description="Your name, email, password and account settings."
      tabs={<PageTabs id="profile" tabs={tabs} value={tab} onChange={setTab} />}>
      <TabPanel id="profile" value={tab}>
        {tab === 'profile' && (
          <Section title="You" description="The name and email you sign in with.">
            <Facts items={[['Name', account.person.name || 'Not set'], ['Email', account.person.email || 'Not set']]} />
          </Section>
        )}
        {tab === 'security' && (
          <>
            <Section title="Password" description="Set a new password for signing in."
              actions={(
                <Button variant="default" component="a" href={`${account.console_url}/gate/recovery?app=console`}
                  rightSection={<ExternalLink size={16} />}>
                  Change password
                </Button>
              )}>
              <Text size="sm" c="dimmed">The change opens in a new step.</Text>
            </Section>
            <Section title="Session" description="End your session in this browser now."
              actions={(
                <Button variant="default" leftSection={<LogOut size={16} />} onClick={session.signOut}>Sign out</Button>
              )}>
              <Text size="sm" c="dimmed">Sign in again any time.</Text>
            </Section>
          </>
        )}
        {tab === 'danger' && owner && <DeleteAccount confirmWith={owner} />}
      </TabPanel>
    </Page>
  );
}
