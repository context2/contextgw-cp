// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { type Overview, useApi } from '../api';
import { ErrorBlock, Page, Section } from '../ui';
import { Loading } from '../ui/Loading';
import { AuditTable } from './shared';

export default function AuditLog() {
  const view = useApi<Overview>('/overview?audit=500');
  return (
    <Page title="Audit Log" description="Every change made from this console, and who made it.">
      {view.error ? <ErrorBlock error={view.error} /> : !view.data ? <Loading compact /> : (
        <Section><AuditTable rows={view.data.audit} /></Section>
      )}
    </Page>
  );
}
