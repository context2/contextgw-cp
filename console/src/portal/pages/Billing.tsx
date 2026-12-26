// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Select, Text } from '../../ui/kit';
import { useState } from 'react';
import { useApi } from '../../api';
import { ActionButton, EmptyBlock, ErrorBlock, Page, Section, notify, useGo } from '../../ui';
import { TableSkeleton, useSettled } from '../../ui/Loading';
import { InvoiceTable, TestBanner, openBilling, useAccount } from '../shared';
import type { Invoice } from '../types';

// The organization picked first, kept in ?org= so a reload or a shared link keeps it
function usePicked(keys: string[]) {
  const wanted = new URLSearchParams(window.location.search).get('org');
  const [key, setKey] = useState<string | null>(() => (wanted && keys.includes(wanted) ? wanted : keys[0]) ?? null);
  const pick = (next: string | null) => {
    setKey(next);
    const url = new URL(window.location.href);
    if (next) url.searchParams.set('org', next); else url.searchParams.delete('org');
    window.history.replaceState(window.history.state, '', url);
  };
  return [key && keys.includes(key) ? key : keys[0] ?? null, pick] as const;
}

export default function Billing() {
  const go = useGo();
  const { account } = useAccount();
  const owned = account.orgs.filter((o) => o.relation === 'owner');
  const [key, pick] = usePicked(owned.map((o) => o.key));
  const path = key ? `/account/invoices?org=${encodeURIComponent(key)}` : null;
  const { data, error, reload } = useApi<{ invoices: Invoice[] }>(path);
  const ready = useSettled(!!(data || error));
  if (!owned.length) {
    const owner = account.orgs.find((o) => o.billing.owner_name)?.billing.owner_name;
    return (
      <Page title="Billing" description="Your card, invoices and cancellations in one place.">
        <Section title="Billing"><Text size="sm" c="dimmed">Only the owner manages billing.{owner ? ` Ask ${owner}.` : ''}</Text></Section>
      </Page>
    );
  }
  const manage = key && account.billing.enabled && (
    <ActionButton onClick={() => notify(openBilling(`/account/billing?org=${key}`, key), 'Opening billing')}>
      Manage billing
    </ActionButton>
  );
  return (
    <Page title="Billing" description="Your card, invoices and cancellations in one place."
      actions={(
        <>
          {owned.length > 1 && <Select aria-label="Organization" value={key} w={240} maw="100%"
            data={owned.map((o) => ({ value: o.key, label: o.name }))} onChange={pick} />}
          {manage}
        </>
      )}>
      <TestBanner />
      <Section title="Invoices" description={owned.length === 1 ? owned[0].name : owned.find((o) => o.key === key)?.name}>
        {error ? <ErrorBlock error={error} onRetry={reload} /> : !ready || !data ? <TableSkeleton toolbar={false} rows={3} columns={['text', 'text', 'num', 'badge', 'text']} /> : data.invoices.length === 0
          ? <EmptyBlock art="invoices" title="No invoices yet" description="Invoices appear after a payment."
            action={<Button onClick={() => go('plans')}>See plans</Button>} />
          : <InvoiceTable invoices={data.invoices} />}
      </Section>
    </Page>
  );
}
