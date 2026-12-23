// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { useCallback, useEffect, useRef, useState } from 'react';

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const reply = await fetch(`/api${path}`, {
    method, headers: { 'content-type': 'application/json', 'x-cp-console': '1' }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (reply.status === 401) {
    window.location.assign('/auth/login');
    throw new Error('Sign in again');
  }
  const text = await reply.text();
  const data = text ? JSON.parse(text) : {};
  if (!reply.ok) throw new Error(typeof data.detail === 'string' ? data.detail : reply.statusText);
  return data as T;
}

export function useApi<T>(path: string | null) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [version, setVersion] = useState(0);
  const quiet = useRef(false);
  useEffect(() => {
    let current = true;
    if (path === null) {
      setState({ loading: false });
      return;
    }
    if (!quiet.current) setState((s) => ({ ...s, loading: true }));
    quiet.current = false;
    api<T>(path).then(
      (data) => current && setState({ data, loading: false }),
      (e: Error) => current && setState({ error: e.message, loading: false }),
    );
    return () => { current = false; };
  }, [path, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const refresh = useCallback(() => {
    quiet.current = true;
    setVersion((v) => v + 1);
  }, []);
  return { ...state, reload, refresh };
}

export interface Me { sub?: string; role?: string; auth: boolean; stripe: boolean }

// Who is signed in, for the account menu; the server owns the session cookie
let me: Me = { auth: false, stripe: false };
export const session = {
  async load(): Promise<boolean> {
    me = await api<Me>('/me');
    return true;
  },
  claims: () => ({ name: me.sub, email: me.sub, sub: me.sub, role: me.role, act: undefined as { sub: string } | undefined }),
  admin: () => me.role === 'admin',
  stripe: () => me.stripe,
  signOut: () => window.location.assign('/auth/logout'),
};

export interface Gateway {
  gateway_id: string; name: string; url: string; region: string; up: boolean; connected: boolean; version?: string; orgs: number;
  error?: string;
}
export interface Audit { at: string; actor: string; action: string; subject: string; detail: string }
export interface Overview {
  gateways: Gateway[]; tenants: number; orgs: number; suspended: number; mrr: number; unsynced: number; audit: Audit[];
  tenants_unbilled: number; adopted: number;
}
export interface Plan {
  name: string; price: number; searches_per_1k_cents: number; limits: Record<string, number>;
  features: { intelligence: boolean; memory: boolean; connectors: string[] | '*' }; models: Record<string, string>;
}
export interface Catalog { plans: Record<string, Plan>; models: Record<string, string[]>; limits: string[] }
export interface Org {
  gateway: string; org_id: string; tenant: string; name: string; parent: string | null; status: 'active' | 'suspended';
  plan_id: string; plan_name: string; plan: { limits: Record<string, number>; models: Record<string, string> };
  synced: boolean; error: string | null; origin?: 'gateway' | 'control';
}
export interface TenantRow {
  tenant_id: string; name: string; gateway: string; email?: string; origin: 'gateway' | 'control'; created_at?: string | null;
  owner?: { sub?: string; name?: string | null }; orgs: number; orgs_cap: number | null; status: string; plan_id: string;
  plan_name: string; synced: boolean; usage_month: Record<string, number>;
}
export interface Agent {
  id: string; name: string; type: string | null; kind: string | null; client_id: string | null; status: string;
  owner_id: string | null; ou: string | null; last_login: string | null; tenant: string | null; org: string | null;
  gateway: string | null; seen: { gateways: string[]; orgs: string[]; last_seen: string | null } | null;
}
export interface Agents { configured: boolean; allowed: boolean; detail?: string; agents: Agent[]; types: unknown[] }
export interface OrgDetail extends Org {
  live: { gauges?: Record<string, number>; today?: Record<string, number>; error?: string }; children: string[];
}
