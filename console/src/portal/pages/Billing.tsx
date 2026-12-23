// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button } from '@mantine/core';
import { useApi } from '../../api';
import { EmptyBlock, ErrorBlock, Page, Section, notify, useGo } from '../../ui';
import { Loading } from '../../ui/Loading';
import { InvoiceTable, TestBanner, openBilling, useAccount } from '../shared';
import type { Invoice } from '../types';

export default function Billing() {
  const go = useGo();
  const { account } = useAccount();
  const owner = account.orgs.some((o) => o.relation === 'owner');
  const { data, error, loading } = useApi<{ invoices: Invoice[] }>(owner ? '/account/invoices' : null);
  const manage = owner && account.billing.enabled && (
    <Button onClick={() => void notify(openBilling(), 'Opening billing')}>Manage billing</Button>
  );
  return (
    <Page title="Billing" description="Payment method, invoices and cancellations." actions={manage}>
      <TestBanner />
      {!owner && <Alert variant="light" title="Billing is managed by the owner.">Ask them about invoices.</Alert>}
      {owner && (
        <Section title="Invoices">
          {error ? <ErrorBlock error={error} /> : loading || !data ? <Loading compact /> : data.invoices.length === 0
            ? <EmptyBlock art="documents" title="No invoices yet" description="Invoices appear after a payment." action={<Button onClick={() => go('plans')}>See plans</Button>} />
            : <InvoiceTable invoices={data.invoices} />}
        </Section>
      )}
    </Page>
  );
}
