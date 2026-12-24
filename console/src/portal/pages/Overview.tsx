// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Group, Text } from '@mantine/core';
import { ActionButton, EmptyBlock, Page, Panel, notify } from '../../ui';
import { BillingStatus, OpenConsole, OrgTable, TestBanner, date, openBilling, price, useAccount } from '../shared';

export default function Overview() {
  const { account } = useAccount();
  const first = (account.person.name || '').split(' ')[0];
  const owned = account.orgs.filter((o) => o.relation === 'owner');
  const failed = owned.filter((o) => o.billing.status === 'past_due');
  const paid = owned.filter((o) => o.plan.price > 0);
  return (
    <Page title="Overview" description={first ? `Hello, ${first}.` : 'Hello.'}>
      <TestBanner />
      {failed.length > 0 && (
        <Alert color="red" variant="light" title="Payment failed. Update your card.">
          <Group justify="space-between">
            <Text size="sm">{failed.map((o) => o.name).join(', ')} keep their plan for now.</Text>
            <ActionButton color="red" onClick={() => notify(openBilling('/account'), 'Opening billing')}>Update card</ActionButton>
          </Group>
        </Alert>
      )}
      {account.orgs.length === 0
        ? <EmptyBlock art="orgs" title="No organizations yet" description="Create one in the console." action={<OpenConsole variant="filled" />} />
        : <OrgTable orgs={account.orgs} />}
      {owned.length > 0 && (
        <Panel title="Billing" aside={account.billing.enabled && <ActionButton variant="default" onClick={() => notify(openBilling('/account'), 'Opening billing')}>Manage billing</ActionButton>}>
          {paid.length === 0 ? <Text size="sm" c="dimmed">No organization is on a paid plan.</Text> : paid.map((o) => (
            <Group key={o.key} justify="space-between" py={4}>
              <Group gap={12}><Text size="sm" fw={600}>{o.name}</Text><Text size="sm" c="dimmed">{o.plan.name}</Text><Text size="sm" c="dimmed">{price(o.plan.price, o.plan.currency)}</Text></Group>
              <Group gap={8}><BillingStatus org={o} /><Text size="xs" c="dimmed">{o.billing.renews_at ? `Renews ${date(o.billing.renews_at)}` : ''}</Text></Group>
            </Group>
          ))}
        </Panel>
      )}
    </Page>
  );
}
