// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
export interface PlanRef { id: string; name: string; price: number; currency: string }
export interface OrgCard {
  key: string; org_id: string; name: string; tenant: string; relation: 'owner' | 'member'; role: string;
  status: string; plan: PlanRef; offered: boolean;
  billing: { status: string; renews_at: string | null; cancel_at: string | null; manager_email: string | null;
    owner_name?: string | null };
  usage_hint: Record<string, [number | null, number | null]>;
}
export interface Account {
  person: { name: string | null; email: string | null };
  tenant: { tenant_id: string | null; status: 'ready' | 'setting_up' };
  orgs: OrgCard[]; invitations: number; console_url: string;
  billing: { enabled: boolean; test_mode: boolean };
}
export interface Limit { key: string; label: string; value: number }
export interface CustomerPlan extends PlanRef {
  interval: string; order: number; description: string; highlights: string[]; limits: Limit[];
  features: { key: string; label: string; on: boolean }[];
}
export interface Invoice {
  id: string; number: string | null; org_key: string; org_name: string; amount: number; currency: string; status: string;
  url: string | null; period_start: string | null; period_end: string | null; created: string;
}
export interface Member { name: string | null; email: string | null; role: string | null; relation: string | null; joined_at: string | null }
export interface OrgDetail extends OrgCard {
  usage: { today: Record<string, number>; month: Record<string, number>; gauges: Record<string, number> };
  limits: Limit[]; members: Member[]; invoices: Invoice[];
}
