// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionButton, EmptyBlock, Facts, Page, Section, Summary, notify, useGo } from '../../ui';
import { Alert, Group, Text } from '../../ui/kit';
import { BillingStatus, OpenConsole, OrgTable, TestBanner, date, openBilling, price, useAccount } from '../shared';

export default function Overview() {
  const go = useGo();
  const { account } = useAccount();
  const first = (account.person.name || '').split(' ')[0];
  const owned = account.orgs.filter((o) => o.relation === 'owner');
  const failed = owned.filter((o) => o.billing.status === 'past_due');
  const paid = owned.filter((o) => o.plan.price > 0);
  const manage = account.billing.enabled && owned.length > 0
    && <ActionButton variant="default" onClick={() => notify(openBilling('/account'), 'Opening billing')}>Manage billing</ActionButton>;
  return (
    <Page title="Overview" description={first ? `Hello ${first}, here is your account.` : 'Your organizations, plans and billing at once.'}
      actions={<OpenConsole />}>
      <TestBanner />
      {failed.length > 0 && (
        <Alert color="red" title="Payment failed. Update your card."
          action={<ActionButton size="xs" color="red" onClick={() => notify(openBilling('/account'), 'Opening billing')}>Update card</ActionButton>}>
          {failed.map((o) => o.name).join(', ')} keep their plan for now.
        </Alert>
      )}
      {account.orgs.length === 0
        ? <EmptyBlock art="orgs" title="No organizations yet" description="Create one in the console." action={<OpenConsole variant="filled" />} />
        : (
          <>
            <Summary items={[
              { label: 'Organizations', info: 'Organizations you own or belong to.', value: account.orgs.length, onClick: () => go('organizations') },
              { label: 'You own', info: 'Organizations whose plan and billing you manage.', value: owned.length },
              { label: 'On a paid plan', info: 'Organizations you own on Standard or Ultimate.', value: paid.length, onClick: () => go('billing') },
            ]} />
            <Section title="Organizations"><OrgTable orgs={account.orgs} /></Section>
          </>
        )}
      {owned.length > 0 && (
        <Section title="Billing" description="Plans you pay for, and when they renew." actions={manage}>
          {paid.length === 0 ? <Text size="sm" c="dimmed">No organization is on a paid plan.</Text> : (
            <Facts items={paid.map((o) => [o.name, (
              <Group key={o.key} gap={8}>
                <span>{o.plan.name}, {price(o.plan.price, o.plan.currency)}</span>
                <BillingStatus org={o} />
                {o.billing.renews_at && <Text size="xs" c="dimmed" component="span">Renews {date(o.billing.renews_at)}</Text>}
              </Group>
            )])} />
          )}
        </Section>
      )}
    </Page>
  );
}
