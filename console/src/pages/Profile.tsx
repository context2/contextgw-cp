// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { session } from '../api';
import { LogOut } from '../icons';
import { Facts, Page, Section } from '../ui';
import { Button, Group, Text } from '../ui/kit';
import { NameAvatar } from '../ui/NameAvatar';

const ROLES: Record<string, string> = { admin: 'Administrator', operator: 'Operator', viewer: 'Viewer' };

// The signed-in operator: who they are and how to leave; the account itself lives with the identity provider
export default function Profile() {
  const claims = session.claims();
  const name = claims.name || claims.email || 'Administrator';
  return (
    <Page title="Profile" description="Who is signed in to this console."
      actions={<Button variant="default" leftSection={<LogOut size={16} />} onClick={session.signOut}>Sign out</Button>}>
      <Section title="Account">
        <Group gap={16} wrap="nowrap">
          <NameAvatar name={claims.email ?? name} size={48} />
          <div style={{ minWidth: 0 }}>
            <Text size="lg" fw={600}>{name}</Text>
            {claims.email && <Text size="sm" c="dimmed" style={{ overflowWrap: 'anywhere' }}>{claims.email}</Text>}
          </div>
        </Group>
        <Facts items={[
          ['Name', claims.name || '—'],
          ['Email', claims.email || '—'],
          ['Role', ROLES[claims.role ?? ''] ?? 'Operator'],
        ]} />
      </Section>
    </Page>
  );
}
