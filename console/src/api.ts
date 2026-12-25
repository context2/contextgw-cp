// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { useCallback, useEffect, useRef, useState } from 'react';
import { topicsFor, useLive } from './live';

// What a person reads when the server gives no message of its own; never a status code or a parser error
const FALLBACK: Record<number, string> = {
  400: 'That request was not valid.', 403: 'You do not have access to this.', 404: 'This was not found.',
  409: 'This changed meanwhile. Reload and try again.', 413: 'That is too large.',
  422: 'Some fields are not valid. Check them and try again.', 429: 'Too many requests. Wait a moment and try again.',
};
const failed = (status: number) => FALLBACK[status]
  ?? (status >= 500 ? 'The service is busy. Try again shortly.' : 'That did not work. Try again.');

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  // A demo build answers from fixtures; the branch and the fixtures are left out of every other build
  if (import.meta.env.VITE_DEMO) return (await import('./demo')).demoApi(path, method, body) as Promise<T>;
  let reply: Response;
  try {
    reply = await fetch(`/api${path}`, {
      method, headers: { 'content-type': 'application/json', 'x-cp-console': '1' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('No connection. Check your network and try again.');
  }
  if (reply.status === 401) {
    window.location.assign('/auth/login');
    throw new Error('Sign in again');
  }
  const text = await reply.text();
  let data: { detail?: unknown } = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    if (reply.ok) throw new Error('The reply could not be read. Reload the page.');
  }
  if (!reply.ok) throw new Error(typeof data.detail === 'string' && data.detail ? data.detail : failed(reply.status));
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
    const silent = quiet.current;
    if (!silent) setState((s) => ({ ...s, loading: true }));
    quiet.current = false;
    api<T>(path).then(
      // A quiet read that found nothing new keeps the same object, so drafts seeded from it stay
      (data) => current && setState((s) => (silent && !s.error && JSON.stringify(s.data) === JSON.stringify(data) ? s : { data, loading: false })),
      (e: Error) => current && setState({ error: e.message, loading: false }),
    );
    return () => { current = false; };
  }, [path, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const refresh = useCallback(() => {
    quiet.current = true;
    setVersion((v) => v + 1);
  }, []);
  useLive(path === null ? [] : topicsFor(path), refresh);
  return { ...state, reload, refresh };
}

interface Me { sub?: string; name?: string; email?: string; role?: string; auth: boolean; stripe: boolean }

// Who is signed in, for the account menu; the server owns the session cookie
let me: Me = { auth: false, stripe: false };
export const session = {
  async load(): Promise<boolean> {
    me = await api<Me>('/me');
    return true;
  },
  claims: () => ({ name: me.name || me.email, email: me.email, sub: me.sub, role: me.role, act: undefined as { sub: string } | undefined }),
  admin: () => me.role === 'admin',
  stripe: () => me.stripe,
  signOut: () => { if (!import.meta.env.VITE_DEMO) window.location.assign('/auth/logout'); },
};

export interface Gateway {
  gateway_id: string; name: string; url: string; region: string; up: boolean; connected: boolean; version?: string; orgs: number;
  error?: string; adapter?: number;
}
export interface Secret { set: boolean; rotated_at: string | null; pending: boolean }
export interface GatewayDetail {
  gateway_id: string; name: string; url: string; region: string; secret: Secret; orgs: number; tenants: number;
  health: { up: boolean; connected: boolean; version?: string; adapter?: number; error?: string; at?: string };
}
export interface Audit { at: string; actor: string; action: string; subject: string; detail: string }
export interface Overview {
  gateways: Gateway[]; tenants: number; orgs: number; suspended: number; mrr: number; unsynced: number;
  tenants_unbilled: number; adopted: number; subscriptions: number;
  plans_mix: { plan_id: string; name: string; price: number; orgs: number; share: number; mrr: number }[];
  growth: { new_this_month: number; new_last_month: number; paid: number; cancellations: number };
  today: {
    searches: number; tokens: number; near_limit: number; at_limit: number;
    busiest: { key: string; tenant: string; org_id: string; name: string; plan_name: string; searches: number; tokens: number }[];
  };
  invoices: { open: number; open_amount: number; paid_month: number; failed: number };
}
export interface Plan {
  name: string; price: number; searches_per_1k_cents: number; limits: Record<string, number>;
  features: { intelligence: boolean; memory: boolean; skills?: boolean; connectors: string[] | '*'; intelligence_features?: Record<string, boolean> };
  models: Record<string, string>; enabled: boolean; public: boolean; description: string; highlights: string[]; order: number;
  currency: string;
}
export interface Catalog { plans: Record<string, Plan>; models: Record<string, string[]>; limits: string[] }
export interface Org {
  gateway: string; org_id: string; tenant: string; tenant_name?: string; name: string; parent: string | null;
  status: 'active' | 'suspended';
  plan_id: string; plan_name: string;
  plan: { limits: Record<string, number>; models: Record<string, string>; features: Plan['features'] };
  synced: boolean; error: string | null; origin?: 'gateway' | 'control';
  features?: { intelligence?: boolean; intelligence_features?: Record<string, boolean> };
  billing?: { status?: string; renews_at?: string | null; cancel_at?: string | null };
}
export interface TenantRow {
  tenant_id: string; name: string; gateway: string; email?: string; origin: 'gateway' | 'control'; created_at?: string | null;
  owner?: { sub?: string; name?: string | null }; orgs: number; orgs_cap: number | null; status: string;
  plans: string; synced: boolean; usage_month: Record<string, number>;
}
export interface Agent {
  key: string; id: string; name: string; sources: ('identity' | 'gateway')[]; tenant: string | null; org: string | null;
  gateway: string | null; status: string; tokens_active: number | null; tokens_total?: number | null;
  last_active: string | null; type: string | null; kind: string | null; owner: string | null; identity_id?: string;
}
export interface Agents {
  sources: { identity: { configured: boolean; allowed: boolean; error: string | null;
    sync: 'off' | 'pending' | 'synced' | 'read-only' | 'error'; write: boolean | null; message: string | null };
    gateways: Record<string, { ok: boolean; error: string | null }> };
  agents: Agent[]; types: unknown[];
}
export interface OrgDetail extends Org {
  live: { gauges?: Record<string, number>; today?: Record<string, number>; error?: string }; children: string[];
}
