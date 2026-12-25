// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import type { Audit, Org } from '../api';
import { StatusBadge } from '../ui/status';

export const num = (n?: number | null) => (n ?? 0).toLocaleString();
export const money = (n: number) => `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
export const short = (model?: string) => (model ?? '').split('/').pop() ?? '';
export const label = (key: string) => (key.charAt(0).toUpperCase() + key.slice(1)).replaceAll('_', ' ');
export const HANDLE = /^[a-z0-9][a-z0-9-]{0,39}$/;
// Organizations to pick from, named 'Name (handle)' and grouped under the tenant that owns them; never a tenant
export const orgOptions = (orgs: Org[]) => {
  const owner = (o: Org) => o.tenant_name ?? o.tenant;
  const groups = new Map<string, { value: string; label: string }[]>();
  orgs.forEach((o) => {
    const item = { value: `${o.gateway}:${o.org_id}`, label: `${o.name} (${o.org_id})` };
    groups.set(owner(o), [...(groups.get(owner(o)) ?? []), item]);
  });
  return [...groups].map(([group, items]) => ({ group, items }));
};

export const statusOf = (status: string) => (
  <StatusBadge tone={status === 'active' ? 'success' : 'warning'}>{status}</StatusBadge>
);

// A subscription's state as Stripe names it, as a neutral status
export const billingStatus = (s: string) => {
  const tone = s === 'active' || s === 'trialing' ? 'success' : s === 'past_due' ? 'warning' : 'danger';
  return <StatusBadge tone={tone}>{s.replaceAll('_', ' ')}</StatusBadge>;
};

// Older identity records hold a bare identity provider id as their detail: name it, so it never reads as a stray UUID
const bareId = (a: Audit) => a.action.startsWith('agent.identity.') && !!a.detail && !a.detail.startsWith('identity ');
export const auditDetail = (a: Audit) => (bareId(a) ? `identity ${a.detail}` : a.detail);
