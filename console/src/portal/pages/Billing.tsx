// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button } from '@mantine/core';
import { useApi } from '../../api';
import { ActionButton, EmptyBlock, ErrorBlock, Page, Section, notify, useGo } from '../../ui';
import { TableLoading } from '../../ui/Loading';
import { InvoiceTable, TestBanner, openBilling, useAccount } from '../shared';
import type { Invoice } from '../types';

export default function Billing() {
  const go = useGo();
  const { account } = useAccount();
  const owner = account.orgs.some((o) => o.relation === 'owner');
  const { data, error } = useApi<{ invoices: Invoice[] }>(owner ? '/account/invoices' : null);
  const manage = owner && account.billing.enabled && (
    <ActionButton onClick={() => notify(openBilling(), 'Opening billing')}>Manage billing</ActionButton>
  );
  return (
    <Page title="Billing" description="Your card, invoices and cancellations." actions={manage}>
      <TestBanner />
      {!owner && <Alert variant="light" title="Only the owner handles billing.">Ask them about invoices.</Alert>}
      {owner && (
        <Section title="Invoices">
          {error ? <ErrorBlock error={error} /> : !data ? <TableLoading /> : data.invoices.length === 0
            ? <EmptyBlock art="documents" title="No invoices yet" description="Invoices appear after a payment." action={<Button onClick={() => go('plans')}>See plans</Button>} />
            : <InvoiceTable invoices={data.invoices} />}
        </Section>
      )}
    </Page>
  );
}
