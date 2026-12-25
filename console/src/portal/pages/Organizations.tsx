// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { useMemo } from 'react';
import { ListShell, Page, useListing } from '../../ui';
import { OpenConsole, OrgTable, useAccount } from '../shared';
import type { OrgCard } from '../types';

export default function Organizations() {
  const { account } = useAccount();
  const options = useMemo(() => ({
    search: (o: OrgCard) => [o.name, o.org_id, o.plan.name],
    sorts: { name: (o: OrgCard) => o.name.toLowerCase(), plan: (o: OrgCard) => o.plan.price },
    sort: ['name', 'asc'] as [string, 'asc'],
  }), []);
  const listing = useListing(account.orgs, options);
  return (
    <Page title="Organizations" description="Every organization you own or belong to." actions={<OpenConsole />}>
      <ListShell state={{ loading: false, count: account.orgs.length, filtered: listing.filtered.length }} search={listing.search}
        onSearch={listing.setSearch} placeholder="Search organizations"
        empty={{ art: 'orgs', title: 'No organizations yet', description: 'Create one in the console.', action: <OpenConsole variant="filled" /> }}>
        <OrgTable orgs={account.orgs} listing={listing} />
      </ListShell>
    </Page>
  );
}
