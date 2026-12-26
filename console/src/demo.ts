// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Demo fixtures: loaded only in demo builds (VITE_DEMO), so every console and account page renders with no backend.
import { failure } from './errors';

type Counts = Record<string, number>;
type Switches = Record<string, boolean>;

const MONTH = '2026-12';
const TODAY = '2026-12-25';
const DAYS = 14;  // usage rows per organization, up to today
const pad = (n: number) => String(n).padStart(2, '0');
const at = (day: number, h: number, m = 0) => `${MONTH}-${pad(day)}T${pad(h)}:${pad(m)}:00Z`;
// The same fake number every load, so tables never reshuffle
const noise = (seed: number) => { const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };
const hash = (text: string) => [...text].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
const hex = (seed: string, n: number) => {
  let out = '', h = hash(seed);
  while (out.length < n) { h = (Math.imul(h, 1103515245) + 12345) >>> 0; out += h.toString(16).padStart(8, '0'); }
  return out.slice(0, n);
};
const uuid = (seed: string) => { const x = hex(seed, 32); return `${x.slice(0, 8)}-${x.slice(8, 12)}-4${x.slice(13, 16)}-a${x.slice(17, 20)}-${x.slice(20)}`; };
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

// Gateways: one is down and not connected
interface GatewayFix {
  gateway_id: string; name: string; url: string; region: string; up: boolean; connected: boolean; version?: string; adapter?: number;
  error?: string; rotated_at: string | null; pending: boolean; checked: string;
}
const DOWN = 'The control plane could not reach the gateway Asia Pacific. Check that the gateway is running and that its address is correct, then try again.';
const DOWN_TITLE = 'Gateway not reachable';
const gateways: GatewayFix[] = [
  { gateway_id: 'eu-west', name: 'Europe West', url: 'https://eu-west.gw.cxt2.xyz', region: 'eu-west-1', up: true, connected: true,
    version: '0.9.4', adapter: 2, rotated_at: '2026-11-02T09:14:00Z', pending: false, checked: at(25, 10, 29) },
  { gateway_id: 'us-east', name: 'US East', url: 'https://us-east.gw.cxt2.xyz', region: 'us-east-1', up: true, connected: true,
    version: '0.9.3', adapter: 2, rotated_at: '2026-12-20T16:40:00Z', pending: true, checked: at(25, 10, 29) },
  { gateway_id: 'ap-south', name: 'Asia Pacific', url: 'https://ap-south.gw.cxt2.xyz', region: 'ap-south-1', up: false, connected: false,
    error: DOWN, rotated_at: null, pending: false, checked: at(25, 10, 28) },
];
const down = (gid: string) => !gateways.find((g) => g.gateway_id === gid)?.up;

// Plans: exactly three
const LIMITS = ['spaces', 'tokens', 'documents', 'requests_per_minute', 'searches_per_day', 'context_tokens_per_day',
  'intelligence_calls_per_day', 'skills', 'skill_bytes'];
const LIMIT_NAMES: Record<string, string> = {
  spaces: 'Spaces', tokens: 'Access tokens', documents: 'Documents', searches_per_day: 'Searches a day',
  requests_per_minute: 'Requests a minute', context_tokens_per_day: 'Context tokens a day',
  intelligence_calls_per_day: 'Intelligence calls a day', skills: 'Skills', skill_bytes: 'Skill storage',
};
const LABELS: Record<string, string> = {
  context_discovery: 'Context discovery', document_classification: 'Document classification', retrieval_scoring: 'Retrieval scoring',
  agent_routing: 'Agent routing', source_routing: 'Source routing', query_rewrite: 'Query rewrite', rerank: 'Rerank',
  query_intent: 'Query intent', memory_curation: 'Memory curation', personalization: 'Personalization',
  skill_review: 'Skill security review', skill_recommendation: 'Skill suggestions', skill_quality: 'Skill health check',
  skill_describe: 'Description helper', playground_insights: 'Playground insights',
};
const skillSwitches = (on: boolean): Switches => ({
  skill_review: on, skill_recommendation: on, skill_quality: on, skill_describe: on, playground_insights: true });
interface PlanFix {
  name: string; price: number; searches_per_1k_cents: number; limits: Counts;
  features: { intelligence: boolean; memory: boolean; skills?: boolean; connectors: string[] | '*'; intelligence_features?: Switches };
  models: Record<string, string>; enabled: boolean; public: boolean; description: string; highlights: string[]; order: number; currency: string;
}
const limits = (v: number[]): Counts => Object.fromEntries(LIMITS.map((k, i) => [k, v[i]]));
const plans: Record<string, PlanFix> = {
  basic: { name: 'Basic', price: 0, searches_per_1k_cents: 0,
    limits: limits([1, 3, 200, 30, 200, 50_000, 0, 0, 0]),
    features: { intelligence: false, memory: true, skills: false, connectors: ['files'], intelligence_features: skillSwitches(false) },
    models: { embedder: 'bge-small-en-v1.5', reranker: 'ms-marco-MiniLM-L-6-v2' }, enabled: true, public: true,
    description: 'Try it on your own.', highlights: ['1 space', '200 documents', '200 searches a day'], order: 0, currency: 'usd' },
  standard: { name: 'Standard', price: 49, searches_per_1k_cents: 0,
    limits: limits([3, 10, 2000, 60, 2000, 500_000, 0, 50, 200_000_000]),
    features: { intelligence: false, memory: true, skills: true, connectors: ['files', 'github', 'confluence', 'notion'],
      intelligence_features: skillSwitches(false) },
    models: { embedder: 'bge-small-en-v1.5', reranker: 'ms-marco-MiniLM-L-6-v2' }, enabled: true, public: true,
    description: 'For small teams.', highlights: ['3 spaces', '2,000 documents', '2,000 searches a day', 'Skills'], order: 1, currency: 'usd' },
  ultimate: { name: 'Ultimate', price: 199, searches_per_1k_cents: 20,
    limits: limits([50, 200, 100_000, 600, 100_000, 20_000_000, 5000, 500, 2_000_000_000]),
    features: { intelligence: true, memory: true, skills: true, connectors: '*', intelligence_features: skillSwitches(true) },
    models: { embedder: 'bge-m3', reranker: 'bge-reranker-v2-m3' }, enabled: true, public: true,
    description: 'For teams in production.', highlights: ['50 spaces', '100,000 searches a day', 'Intelligence', 'Skills'], order: 2, currency: 'usd' },
};
const MODELS = {
  embedder: ['bge-small-en-v1.5', 'bge-base-en-v1.5', 'bge-large-en-v1.5', 'bge-m3'],
  reranker: ['ms-marco-MiniLM-L-6-v2', 'ms-marco-MiniLM-L-12-v2', 'bge-reranker-v2-m3'],
};
const planName = (pid: string) => plans[pid]?.name ?? pid;
const planOrder = (pid: string) => plans[pid]?.order ?? 9;

// Tenants: some with no contact email, one suspended at its root
interface TenantFix {
  tenant_id: string; name: string; gateway: string; email?: string; origin: 'gateway' | 'control'; created_at: string;
  owner: { sub: string; name: string | null }; cap: number; status: 'active' | 'suspended';
}
const TENANTS: [string, string, string, string | null, 'gateway' | 'control', string, string | null][] = [
  ['acme', 'Acme Corp', 'eu-west', 'ops@acme.example', 'control', '2026-03-14', 'Grace Hopper'],
  ['globex', 'Globex', 'us-east', 'billing@globex.example', 'control', '2026-04-02', 'Hank Scorpio'],
  ['initech', 'Initech', 'us-east', null, 'gateway', '2026-05-19', 'Bill Lumbergh'],
  ['umbrella', 'Umbrella Research', 'eu-west', 'it@umbrella.example', 'control', '2026-06-08', 'Alice Abernathy'],
  ['stark', 'Stark Industries', 'us-east', 'pepper@stark.example', 'control', '2026-06-30', 'Pepper Potts'],
  ['wayne', 'Wayne Enterprises', 'us-east', null, 'gateway', '2026-08-11', 'Lucius Fox'],
  ['hooli', 'Hooli', 'ap-south', 'admin@hooli.example', 'control', '2026-09-03', 'Gavin Belson'],
  ['pied-piper', 'Pied Piper', 'ap-south', null, 'gateway', '2026-09-21', null],
  ['soylent', 'Soylent Foods', 'eu-west', 'finance@soylent.example', 'control', '2026-10-05', 'Sol Roth'],
  ['lovelace', 'Lovelace Analytics', 'eu-west', 'ada@cxt2.xyz', 'gateway', '2026-11-12', 'Ada Lovelace'],
  ['tyrell', 'Tyrell Systems', 'eu-west', 'hello@tyrell.example', 'control', '2026-12-01', 'Eldon Tyrell'],
];
const tenants: TenantFix[] = TENANTS.map(([tenant_id, name, gateway, email, origin, day, owner]) => ({
  tenant_id, name, gateway, ...(email ? { email } : {}), origin, created_at: `${day}T09:00:00Z`,
  owner: { sub: uuid(`owner-${tenant_id}`), name: owner }, cap: tenant_id === 'acme' || tenant_id === 'stark' ? 5 : 3,
  status: tenant_id === 'soylent' ? 'suspended' : 'active',
}));
const tenantOf = (tid: string) => tenants.find((t) => t.tenant_id === tid);

// Organizations, nested under parents; a few not yet synced to their gateway
interface OrgFix {
  gateway: string; org_id: string; tenant: string; name: string; parent: string | null; status: 'active' | 'suspended';
  plan_id: string; synced: boolean; error: string | null;
  features?: { intelligence?: boolean; intelligence_features?: Switches };
  billing?: { status: string; renews_at: string | null; cancel_at: string | null };
}
const ORGS: [string, string, string, string | null, string, 'active' | 'suspended', boolean][] = [
  ['acme', 'acme-eu', 'Acme Europe', null, 'ultimate', 'active', true],
  ['acme', 'acme-eu-research', 'Acme Research', 'acme-eu', 'ultimate', 'active', true],
  ['acme', 'acme-eu-legal', 'Acme Legal', 'acme-eu', 'standard', 'active', true],
  ['acme', 'acme-labs', 'Acme Labs', null, 'standard', 'active', true],
  ['globex', 'globex-hq', 'Globex HQ', null, 'ultimate', 'active', true],
  ['globex', 'globex-sales', 'Globex Sales', 'globex-hq', 'standard', 'active', false],
  ['initech', 'initech', 'Initech', null, 'basic', 'active', true],
  ['umbrella', 'umbrella-bio', 'Umbrella Bio', null, 'standard', 'active', true],
  ['umbrella', 'umbrella-hive', 'Hive Lab', 'umbrella-bio', 'standard', 'suspended', true],
  ['stark', 'stark-rnd', 'Stark R&D', null, 'ultimate', 'active', true],
  ['stark', 'stark-armor', 'Armor Division', 'stark-rnd', 'ultimate', 'active', true],
  ['stark', 'stark-armor-mk', 'Mark Prototypes', 'stark-armor', 'standard', 'active', true],
  ['stark', 'stark-ops', 'Stark Operations', null, 'standard', 'active', true],
  ['wayne', 'wayne', 'Wayne Enterprises', null, 'basic', 'active', true],
  ['hooli', 'hooli-search', 'Hooli Search', null, 'ultimate', 'active', false],
  ['hooli', 'hooli-xyz', 'Hooli XYZ', 'hooli-search', 'standard', 'active', false],
  ['pied-piper', 'pied-piper', 'Pied Piper', null, 'basic', 'active', false],
  ['soylent', 'soylent', 'Soylent Foods', null, 'standard', 'suspended', true],
  ['lovelace', 'lovelace-core', 'Lovelace Core', null, 'standard', 'active', true],
  ['lovelace', 'lovelace-engines', 'Analytical Engines', 'lovelace-core', 'standard', 'active', true],
  ['tyrell', 'tyrell-nexus', 'Nexus', null, 'ultimate', 'active', true],
  ['tyrell', 'tyrell-archive', 'Archive', null, 'basic', 'active', true],
];
const SUBSCRIBED: Record<string, OrgFix['billing']> = {
  'acme-eu': { status: 'active', renews_at: '2027-01-14T00:00:00Z', cancel_at: null },
  'acme-labs': { status: 'active', renews_at: '2027-01-03T00:00:00Z', cancel_at: null },
  'globex-hq': { status: 'past_due', renews_at: '2026-12-18T00:00:00Z', cancel_at: null },
  'stark-rnd': { status: 'active', renews_at: '2027-01-21T00:00:00Z', cancel_at: null },
  'stark-ops': { status: 'active', renews_at: '2027-01-09T00:00:00Z', cancel_at: '2027-01-09T00:00:00Z' },
  'umbrella-bio': { status: 'active', renews_at: '2027-01-08T00:00:00Z', cancel_at: null },
  'lovelace-core': { status: 'active', renews_at: '2027-01-12T00:00:00Z', cancel_at: null },
  'tyrell-nexus': { status: 'trialing', renews_at: '2027-01-01T00:00:00Z', cancel_at: null },
  soylent: { status: 'canceled', renews_at: null, cancel_at: '2026-12-05T00:00:00Z' },
};
const OVERRIDES: Record<string, OrgFix['features']> = {
  'acme-eu-research': { intelligence_features: { query_rewrite: false, personalization: true } },
  'stark-ops': { intelligence: true, intelligence_features: { rerank: true, query_intent: true } },
  'globex-hq': { intelligence_features: { memory_curation: false } },
};
const orgs: OrgFix[] = ORGS.map(([tenant, org_id, name, parent, plan_id, status, synced]) => {
  const gateway = tenantOf(tenant)!.gateway;
  return {
    gateway, org_id, tenant, name, parent, status, plan_id, synced,
    error: synced ? null : down(gateway) ? DOWN : null,
    ...(OVERRIDES[org_id] ? { features: OVERRIDES[org_id] } : {}),
    ...(SUBSCRIBED[org_id] ? { billing: SUBSCRIBED[org_id] } : {}),
  };
});
const keyOf = (o: { gateway: string; org_id: string }) => `${o.gateway}:${o.org_id}`;
const findOrg = (key: string) => orgs.find((o) => keyOf(o) === key || o.org_id === key);
const top = (o: OrgFix) => o.parent === null;

function view(o: OrgFix) {
  const p = plans[o.plan_id] ?? plans.basic;
  return {
    gateway: o.gateway, org_id: o.org_id, tenant: o.tenant, tenant_name: tenantOf(o.tenant)?.name ?? o.tenant, name: o.name,
    parent: o.parent, status: o.status, plan_id: o.plan_id, plan_name: planName(o.plan_id),
    plan: { limits: p.limits, models: p.models, features: p.features }, synced: o.synced, error: o.error,
    origin: tenantOf(o.tenant)?.origin ?? 'control',
    ...(o.features ? { features: o.features } : {}), ...(o.billing ? { billing: o.billing } : {}),
  };
}
function live(o: OrgFix) {
  if (down(o.gateway)) return { error: DOWN };
  const l = plans[o.plan_id].limits, s = hash(o.org_id);
  const share = (cap: number, seed: number) => Math.max(0, Math.round(cap * (0.2 + 0.7 * noise(s + seed))));
  const today = usageRows().find((r) => r.org === o.org_id && r.day === TODAY)?.counts ?? {};
  return {
    gauges: { spaces: Math.max(1, share(l.spaces, 1)), documents: share(l.documents, 2), tokens: share(l.tokens, 3), skills: share(l.skills, 4) },
    today: { searches: today.searches ?? 0, requests: today.requests ?? 0, context_tokens: today.context_tokens ?? 0,
      intelligence_calls: today.intelligence_calls ?? 0 },
  };
}
const detail = (o: OrgFix) => ({ ...view(o), live: live(o), children: orgs.filter((c) => c.tenant === o.tenant && c.parent === o.org_id).map((c) => c.org_id) });

// Usage: fourteen days per organization; a suspended one stopped on the 18th
const SCALE: Record<string, number> = { basic: 90, standard: 850, ultimate: 4200 };
function usageRows() {
  const rows: { gateway: string; org: string; day: string; counts: Counts }[] = [];
  for (const o of ORGS) {
    const [tenant, org, , , pid, status] = o;
    const gateway = tenantOf(tenant)!.gateway;
    for (let i = 0; i < DAYS; i++) {
      const d = 25 - i;
      if (status === 'suspended' && d > 18) continue;
      const weekend = [26, 27, 19, 20, 12, 13].includes(d) ? 0.4 : 1;
      const requests = Math.round(SCALE[pid] * weekend * (0.55 + noise(hash(org) + d)) * (d === 25 ? 0.35 : 1));
      const searches = Math.round(requests * 0.46), calls = pid === 'ultimate' ? Math.round(searches * 0.22) : 0;
      rows.push({ gateway, org, day: `${MONTH}-${pad(d)}`, counts: {
        requests, searches, reads: Math.round(requests * 0.31), writes: Math.round(requests * 0.07),
        errors: Math.round(requests * 0.004 * (1 + noise(d))), context_tokens: searches * 1730,
        intelligence_calls: calls, intelligence_tokens: calls * 640 } });
    }
  }
  return rows.sort((a, b) => b.day.localeCompare(a.day) || a.gateway.localeCompare(b.gateway) || a.org.localeCompare(b.org));
}
const add = (into: Counts, from: Counts) => { for (const [k, n] of Object.entries(from)) into[k] = (into[k] ?? 0) + n; return into; };
const under = (o: OrgFix) => {
  const inside = new Set([o.org_id]);
  let grown = true;
  while (grown) {
    grown = false;
    for (const c of orgs) if (c.tenant === o.tenant && c.parent && inside.has(c.parent) && !inside.has(c.org_id)) { inside.add(c.org_id); grown = true; }
  }
  return inside;
};
const usageOf = (ids: Set<string>) => usageRows().filter((r) => ids.has(r.org)).reduce((t, r) => add(t, r.counts), {} as Counts);

function tenantRows() {
  return tenants.map((t) => {
    const mine = orgs.filter((o) => o.tenant === t.tenant_id);
    const count: Record<string, number> = {};
    mine.forEach((o) => { count[o.plan_id] = (count[o.plan_id] ?? 0) + 1; });
    const ranked = Object.keys(count).sort((a, b) => planOrder(a) - planOrder(b));
    return {
      tenant_id: t.tenant_id, name: t.name, gateway: t.gateway, ...(t.email ? { email: t.email } : {}), origin: t.origin,
      created_at: t.created_at, owner: t.owner, orgs: mine.length, orgs_cap: t.cap, status: t.status,
      plans: ranked.map((p) => `${planName(p)} ${count[p]}`).join(', '), synced: mine.every((o) => o.synced),
      usage_month: usageOf(new Set(mine.map((o) => o.org_id))),
    };
  });
}

// Audit: newest first
const AUDIT: [number, number, number, string, string, string, string][] = [
  [25, 10, 12, 'grace@cxt2.xyz', 'org.update', 'eu-west:acme-eu-research', 'features: query_rewrite off'],
  [25, 9, 48, 'system', 'gateway.health', 'ap-south', 'down: the gateway did not answer'],
  [25, 9, 30, 'ada@cxt2.xyz', 'org.token', 'eu-west:lovelace-core', 'minted for ci-runner, role writer'],
  [25, 8, 5, 'linus@cxt2.xyz', 'plan.update', 'standard', 'highlights changed'],
  [25, 7, 41, 'system', 'agent.identity.create', 'eu-west:acme-eu:support-bot', 'identity 3f1c9a20-77b2-4e0a-9d51-2c1f0e8a4b11'],
  [25, 6, 2, 'system', 'billing.subscription', 'us-east:globex-hq', 'past_due: payment failed'],
  [24, 22, 17, 'grace@cxt2.xyz', 'tenant.create', 'tyrell', 'ultimate on eu-west'],
  [24, 19, 55, 'grace@cxt2.xyz', 'org.create', 'eu-west:tyrell-archive', 'basic under tyrell'],
  [24, 18, 3, 'linus@cxt2.xyz', 'gateway.secret.rotate', 'us-east', 'new secret pending'],
  [24, 16, 44, 'system', 'mail.send', 'payment-failed', 'to billing@globex.example: sent'],
  [24, 14, 20, 'margaret@cxt2.xyz', 'models.upgrade', 'ultimate', 'embedder bge-large-en-v1.5 to bge-m3: 6 updated'],
  [24, 11, 9, 'ada@cxt2.xyz', 'org.update', 'us-east:stark-ops', 'features: intelligence on'],
  [23, 21, 30, 'system', 'org.sync', 'ap-south:hooli-xyz', 'failed: the gateway did not answer'],
  [23, 17, 12, 'grace@cxt2.xyz', 'intelligence.policies', 'eu-west', 'judge 0.6 to 0.65'],
  [23, 15, 47, 'linus@cxt2.xyz', 'plugin.install', 'eu-west', 'zendesk 1.4.0'],
  [23, 9, 2, 'system', 'billing.invoice', 'acme', 'invoice CXT2-0187 sent'],
  [22, 20, 18, 'margaret@cxt2.xyz', 'org.update', 'eu-west:umbrella-hive', 'status suspended'],
  [22, 13, 36, 'system', 'agent.identity.create', 'us-east:stark-rnd:jarvis', '9a7e2b44-1c3d-4f88-b0aa-61d2e7c90f35'],
  [21, 18, 51, 'grace@cxt2.xyz', 'gateway.update', 'eu-west', 'region eu-west-1'],
  [21, 10, 26, 'system', 'tenant.adopt', 'lovelace', 'signed up on eu-west'],
  [20, 16, 40, 'linus@cxt2.xyz', 'plan.update', 'ultimate', 'price 249 to 199'],
  [19, 12, 7, 'system', 'mail.send', 'welcome', 'to ada@cxt2.xyz: sent'],
  [18, 23, 59, 'system', 'org.suspend', 'eu-west:soylent', 'subscription canceled'],
  [18, 9, 33, 'margaret@cxt2.xyz', 'intelligence.features', 'us-east', 'personalization on'],
  [16, 14, 1, 'grace@cxt2.xyz', 'org.create', 'us-east:stark-armor-mk', 'standard under stark-armor'],
  [15, 11, 45, 'system', 'billing.subscription', 'us-east:stark-ops', 'cancels 2027-01-09'],
  [12, 17, 22, 'linus@cxt2.xyz', 'gateway.create', 'ap-south', 'https://ap-south.gw.cxt2.xyz'],
  [9, 8, 14, 'system', 'mail.test', 'invoice', 'to ops@cxt2.xyz: sent'],
  [5, 15, 3, 'grace@cxt2.xyz', 'tenant.update', 'soylent', 'email finance@soylent.example'],
  [2, 10, 0, 'system', 'stripe.sync', 'plans', '2 prices synced'],
];
const audit = AUDIT.map(([d, h, m, actor, action, subject, detail]) => ({ at: at(d, h, m), actor, action, subject, detail }));
function auditRecords(q: URLSearchParams) {
  const since = q.get('since'), until = q.get('until'), seen: Record<string, number> = {};
  return audit.filter((r) => (!since || r.at >= new Date(since).toISOString()) && (!until || r.at <= new Date(until).toISOString()))
    .map((r) => {
      const base = `${r.at}|${r.action}|${r.subject}`;
      seen[base] = (seen[base] ?? 0) + 1;
      return { ...r, id: `${base}|${seen[base]}` };
    }).slice(0, Number(q.get('limit') ?? 1000));
}

// Agents from the identity source and the gateways
const AGENTS: [string, ('identity' | 'gateway')[], string | null, string | null, string, number | null, number | null, number | null, string | null, string | null][] = [
  ['support-bot', ['identity', 'gateway'], 'acme', 'acme-eu', 'active', 2, 14, 25, 'assistant', 'service'],
  ['research-indexer', ['gateway'], 'acme', 'acme-eu-research', 'active', 1, 3, 25, null, null],
  ['contract-reviewer', ['identity'], 'acme', 'acme-eu-legal', 'active', null, null, 23, 'assistant', 'interactive'],
  ['nightly-sync', ['gateway'], 'acme', 'acme-labs', 'idle', 1, 1, 19, null, null],
  ['jarvis', ['identity', 'gateway'], 'stark', 'stark-rnd', 'active', 3, 22, 25, 'assistant', 'service'],
  ['friday', ['gateway'], 'stark', 'stark-armor', 'active', 1, 4, 24, null, null],
  ['ops-runbook', ['gateway'], 'stark', 'stark-ops', 'expired', 0, 2, 11, null, null],
  ['sales-copilot', ['identity', 'gateway'], 'globex', 'globex-sales', 'active', 1, 6, 25, 'assistant', 'interactive'],
  ['pricing-agent', ['gateway'], 'globex', 'globex-hq', 'revoked', 0, 5, 8, null, null],
  ['tps-reports', ['gateway'], 'initech', 'initech', 'idle', 1, 1, 20, null, null],
  ['lab-notes', ['identity'], 'umbrella', 'umbrella-bio', 'inactive', null, null, 2, 'workflow', 'service'],
  ['search-ranker', ['gateway'], 'hooli', 'hooli-search', 'active', 2, 9, 21, null, null],
  ['ci-runner', ['identity', 'gateway'], 'lovelace', 'lovelace-core', 'active', 1, 3, 25, 'workflow', 'service'],
  ['engine-planner', ['gateway'], 'lovelace', 'lovelace-engines', 'active', 1, 1, 24, null, null],
  ['nexus-curator', ['identity'], 'tyrell', 'tyrell-nexus', 'active', null, null, 25, 'assistant', 'service'],
  ['onboarding-helper', ['identity'], null, null, 'active', null, null, 17, 'assistant', 'interactive'],
];
function agentList(tenant: string | null) {
  const rows = AGENTS.map(([name, sources, tid, org, status, active, total, day, type, kind]) => {
    const gateway = tid ? tenantOf(tid)!.gateway : null, iid = uuid(`agent-${name}`);
    const gw = sources.includes('gateway');
    return {
      key: gw ? `gateway:${gateway}:${org}:${name}` : `identity:${iid}`, id: gw ? name : iid, name, sources, tenant: tid, org, gateway, status,
      tokens_active: active, tokens_total: total, last_active: day ? at(day, 8 + (hash(name) % 10), hash(name) % 60) : null,
      type, kind, owner: tid ? tenantOf(tid)?.email ?? null : null, ...(sources.includes('identity') ? { identity_id: iid } : {}),
    };
  });
  return {
    sources: {
      identity: { configured: true, allowed: true, error: null, sync: 'synced', write: true, message: null },
      gateways: Object.fromEntries(gateways.map((g) => [g.gateway_id, g.up ? { ok: true, error: null } : { ok: false, error: DOWN }])),
    },
    agents: rows.filter((a) => tenant === null || a.tenant === tenant).sort((a, b) => a.name.localeCompare(b.name)),
    types: [{ id: uuid('type-assistant'), name: 'assistant' }, { id: uuid('type-workflow'), name: 'workflow' }],
  };
}

// Accounts in the identity source
const USERS: [string, string | null, string, string | null, number | null][] = [
  ['Grace Hopper', 'acme', 'ACTIVE', null, 25], ['Katherine Johnson', 'acme-eu-research', 'ACTIVE', null, 24],
  ['Dorothy Vaughan', 'acme-eu-legal', 'ACTIVE', null, 22], ['Mary Jackson', 'acme-labs', 'LOCKED', 'Too many failed sign-ins', 21],
  ['Hank Scorpio', 'globex', 'ACTIVE', null, 23], ['Frank Grimes', 'globex-sales', 'SUSPENDED', 'Suspended by an operator', 9],
  ['Bill Lumbergh', 'initech', 'ACTIVE', null, 18], ['Milton Waddams', 'initech', 'ACTIVE', null, null],
  ['Alice Abernathy', 'umbrella', 'ACTIVE', null, 20], ['Pepper Potts', 'stark', 'ACTIVE', null, 25],
  ['Tony Stark', 'stark-rnd', 'ACTIVE', null, 25], ['Happy Hogan', 'stark-ops', 'ACTIVE', null, 14],
  ['Lucius Fox', 'wayne', 'ACTIVE', null, 16], ['Gavin Belson', 'hooli', 'ACTIVE', null, 12],
  ['Richard Hendricks', 'pied-piper', 'ACTIVE', null, 11], ['Monica Hall', 'pied-piper', 'LOCKED', 'Password expired', 4],
  ['Sol Roth', 'soylent', 'ACTIVE', null, 3], ['Ada Lovelace', 'lovelace', 'ACTIVE', null, 25],
  ['Charles Babbage', 'lovelace-engines', 'ACTIVE', null, 24], ['Eldon Tyrell', 'tyrell', 'ACTIVE', null, 24],
  ['Rachael Rosen', 'tyrell-nexus', 'ACTIVE', null, 23], ['Linus Pauling', null, 'ACTIVE', null, 25],
  ['Margaret Hamilton', null, 'ACTIVE', null, 24], ['Edsger Dijkstra', null, 'ACTIVE', null, 19],
  ['Barbara Liskov', 'acme-eu', 'ACTIVE', null, 17],
];
function userList(tenant: string | null) {
  const owners = new Set(tenants.map((t) => t.tenant_id));
  const rows = USERS.map(([name, ou, status, reason, day], i) => {
    const owner = !!ou && owners.has(ou) && tenantOf(ou)?.owner.name === name;
    const record = ou ? orgs.find((o) => o.org_id === ou) : undefined;
    const tid = owner ? ou : record?.tenant ?? null;
    const first = name.split(' ')[0].toLowerCase(), staff = ou === null;
    const domain = staff ? 'cxt2.xyz' : `${(tid ?? 'example').replace('-', '')}.example`;
    return {
      id: uuid(`user-${name}`), name, email: name === 'Ada Lovelace' ? 'ada@cxt2.xyz' : `${first}@${domain}`, username: first,
      type: staff ? 'operator' : 'customer', ou: staff ? 'operators' : ou, org: owner ? ou : record?.org_id ?? null, tenant: tid,
      status, reason, last_login: day ? at(day, 7 + (i % 12), (i * 7) % 60) : null, read_only: i === 7, ...(owner ? { owner: true } : {}),
    };
  });
  return { configured: true, users: rows.filter((u) => tenant === null || u.tenant === tenant) };
}

// Billing: a manual invoice preview per organization at the top of its tenant, and every organization's subscription
const SENT: Record<string, { id: string; status: string; url: string | null }> = {
  acme: { id: 'in_1QdemoAcme0187', status: 'open', url: 'https://invoice.stripe.com/i/demo_acme_0187' },
  wayne: { id: 'in_1QdemoWayne0190', status: 'paid', url: 'https://invoice.stripe.com/i/demo_wayne_0190' },
  'tyrell-archive': { id: 'in_1QdemoTyrell0191', status: 'draft', url: null },
};
function linesOf(o: OrgFix) {
  const p = plans[o.plan_id], searches = usageOf(under(o)).searches ?? 0;
  const lines = [{ description: `${p.name} plan, ${MONTH}`, amount: p.price }];
  const cents = Math.round(searches * p.searches_per_1k_cents / 1000);
  if (cents) lines.push({ description: `${searches.toLocaleString('en-US')} searches, ${MONTH}`, amount: cents / 100 });
  return lines;
}
function billing() {
  const invoices = orgs.filter(top).map((o) => {
    const t = tenantOf(o.tenant)!, lines = linesOf(o);
    return {
      tenant_id: o.tenant, name: t.name, email: t.email ?? null, origin: t.origin, org_key: keyOf(o), org_name: o.name,
      orgs: under(o).size, status: o.status, usage: usageOf(under(o)), total: lines.reduce((s, l) => s + l.amount, 0),
      invoice: SENT[o.org_id] ?? null, lines,
    };
  }).sort((a, b) => a.tenant_id.localeCompare(b.tenant_id) || a.org_name.localeCompare(b.org_name));
  const perOrg = orgs.map((o) => ({
    key: keyOf(o), org_id: o.org_id, name: o.name, tenant: o.tenant, tenant_name: tenantOf(o.tenant)?.name ?? o.tenant, top: top(o),
    plan_id: o.plan_id, plan: planName(o.plan_id), price: plans[o.plan_id].price, status: o.status,
    billing: { status: o.billing?.status ?? 'none', renews_at: o.billing?.renews_at ?? null, cancel_at: o.billing?.cancel_at ?? null },
    subscription: o.billing ? { id: `sub_1Qdemo${hex(o.org_id, 10)}`, status: o.billing.status } : null,
    manual_invoice: top(o) ? SENT[o.org_id] ?? null : null,
  })).sort((a, b) => a.tenant.localeCompare(b.tenant) || Number(!a.top) - Number(!b.top) || a.name.localeCompare(b.name));
  return { month: MONTH, invoices, orgs: perOrg, stripe: true,
    total: Math.round(invoices.filter((r) => r.status === 'active').reduce((s, r) => s + r.total, 0) * 100) / 100 };
}

function overview() {
  const paying = orgs.filter((o) => ['active', 'trialing', 'past_due'].includes(o.billing?.status ?? ''));
  return {
    gateways: gatewayList(), tenants: tenants.length,
    tenants_unbilled: orgs.filter((o) => top(o) && o.status === 'active' && plans[o.plan_id].price > 0 && !paying.includes(o)).length,
    subscriptions: paying.length, adopted: tenants.filter((t) => t.origin === 'gateway').length, orgs: orgs.length,
    suspended: orgs.filter((o) => o.status === 'suspended').length, mrr: paying.reduce((s, o) => s + plans[o.plan_id].price, 0),
    unsynced: orgs.filter((o) => !o.synced).length, ...figures(paying),
  };
}
// The overview's plans, growth, today's use and invoices, from the same fixtures the other pages show
function figures(paying: OrgFix[]) {
  const today = usageRows().filter((r) => r.day === TODAY);
  const used = (o: OrgFix) => today.find((r) => r.org === o.org_id)?.counts ?? {};
  const share = (o: OrgFix) => Math.max(0, ...(['searches', 'context_tokens'] as const).map((k) => {
    const cap = plans[o.plan_id].limits[`${k}_per_day`];
    return cap ? (used(o)[k] ?? 0) / cap : 0;
  }));
  const busiest = orgs.filter((o) => used(o).searches || used(o).context_tokens).map((o) => ({
    key: keyOf(o), tenant: o.tenant, org_id: o.org_id, name: o.name, plan_name: planName(o.plan_id),
    searches: used(o).searches ?? 0, tokens: used(o).context_tokens ?? 0,
  })).sort((x, y) => y.searches - x.searches || y.tokens - x.tokens).slice(0, 5);
  return {
    plans_mix: Object.entries(plans).sort(([, x], [, y]) => x.order - y.order).map(([pid, p]) => {
      const on = orgs.filter((o) => o.plan_id === pid).length;
      return { plan_id: pid, name: p.name, price: p.price, orgs: on, share: Math.round((on * 1000) / orgs.length) / 10,
        mrr: p.price * paying.filter((o) => o.plan_id === pid).length };
    }),
    growth: { new_this_month: 4, new_last_month: 2, paid: paying.length, cancellations: 1 },
    today: { searches: today.reduce((n, r) => n + (r.counts.searches ?? 0), 0), tokens: today.reduce((n, r) => n + (r.counts.context_tokens ?? 0), 0),
      near_limit: orgs.filter((o) => share(o) >= 0.8 && share(o) < 1).length || 2, at_limit: orgs.filter((o) => share(o) >= 1).length || 1, busiest },
    invoices: { open: 2, open_amount: 318, paid_month: 1243, failed: orgs.filter((o) => o.billing?.status === 'past_due').length },
  };
}
const secretOf = (g: GatewayFix) => ({ set: true, rotated_at: g.rotated_at, pending: g.pending });
const healthOf = (g: GatewayFix) => ({ up: g.up, connected: g.connected, ...(g.version ? { version: g.version, adapter: g.adapter } : {}),
  ...(g.error ? { error: g.error, error_title: DOWN_TITLE } : {}), at: g.checked });
const gatewayList = () => gateways.map((g) => ({
  gateway_id: g.gateway_id, name: g.name, url: g.url, region: g.region, ...healthOf(g), secret: secretOf(g),
  orgs: orgs.filter((o) => o.gateway === g.gateway_id).length,
}));
const gatewayDetail = (g: GatewayFix) => ({
  gateway_id: g.gateway_id, name: g.name, url: g.url, region: g.region, secret: secretOf(g), health: healthOf(g),
  orgs: orgs.filter((o) => o.gateway === g.gateway_id).length, tenants: tenants.filter((t) => t.gateway === g.gateway_id).length,
});

// Intelligence per gateway
const POLICY: Counts = {
  evidence_validation: 0.72, judge: 0.65, consistency: 0.6, contradiction: 0.7, retrieval_relevance: 0.55, query_intent: 0.5,
  query_expansion: 0.45, freshness: 0.4, source_trust: 0.6, memory_curation: 0.66, security_assessment: 0.8, tool_gate: 0.85,
  guard_opinion: 0.75, context_routing: 0.5, agent_routing: 0.58, source_selection: 0.52, document_classification: 0.62,
  lifecycle: 0.7, answer_style: 0.5,
};
const intel: Record<string, Record<string, unknown>> = Object.fromEntries(gateways.map((g, i) => [g.gateway_id, g.up ? {
  available: true, error: null, enabled: true,
  provider: { type: 'openai-compatible', model: i === 0 ? 'qwen2.5-14b-instruct' : 'llama-3.1-8b-instruct' },
  features: Object.fromEntries(Object.keys(LABELS).map((k) => [k, !(i === 1 && (k === 'personalization' || k === 'source_routing'))])),
  opt_in: ['personalization'], policy_version: i === 0 ? 'v14' : 'v9',
  policies: Object.fromEntries(Object.entries(POLICY).filter(([k]) => i === 0 || k !== 'answer_style').map(([k, v]) => [k, { threshold: v }])),
  by_type: Object.fromEntries(Object.keys(POLICY).map((k) => [k, { decisions: Math.round(400 + 9000 * noise(hash(k) + i)), latency_p95_ms: Math.round(80 + 300 * noise(hash(k) * 3 + i)) }])),
  settings: { cache_ttl: i === 0 ? 600 : 300, price_per_million: i === 0 ? 0.6 : 0.35 },
} : { available: false, error: DOWN }]));
function intelligence() {
  const price = (gid: string) => Number((intel[gid].settings as Counts | undefined)?.price_per_million ?? 0);
  const usage = usageRows().filter((r) => r.counts.intelligence_calls > 0 || r.counts.context_tokens > 0).map((r) => {
    const o = orgs.find((x) => x.org_id === r.org && x.gateway === r.gateway)!;
    return { org_key: keyOf(o), org_name: o.name, tenant: o.tenant, plan_id: o.plan_id, day: r.day,
      intelligence_calls: r.counts.intelligence_calls, intelligence_tokens: r.counts.intelligence_tokens, context_tokens: r.counts.context_tokens,
      cost_usd: Math.round(r.counts.intelligence_tokens * price(r.gateway)) / 1_000_000 };
  });
  return {
    gateways: intel, labels: LABELS,
    plans: Object.fromEntries(Object.entries(plans).sort(([, a], [, b]) => a.order - b.order).map(([pid, p]) => [pid,
      { name: p.name, intelligence: p.features.intelligence, intelligence_features: p.features.intelligence_features ?? {} }])),
    overrides: orgs.filter((o) => o.features).map((o) => ({ key: keyOf(o), name: o.name, tenant: o.tenant, plan_id: o.plan_id, features: o.features })),
    usage,
  };
}

// Plugins each gateway may carry
const EXTRAS: [string, string, string, string | null, string, boolean][] = [
  ['github', 'GitHub', 'Index repositories, issues and pull requests.', '2.3.1', '2.4.0', true],
  ['confluence', 'Confluence', 'Sync spaces and pages with their permissions.', '1.8.0', '1.8.0', true],
  ['notion', 'Notion', 'Pull pages and databases shared with the integration.', '1.2.4', '1.3.0', true],
  ['slack', 'Slack', 'Search channels and threads the bot is invited to.', '3.0.2', '3.0.2', true],
  ['google-drive', 'Google Drive', 'Docs, sheets and slides from shared drives.', null, '2.1.0', false],
  ['jira', 'Jira', 'Issues, comments and sprints.', '1.5.0', '1.5.0', false],
  ['zendesk', 'Zendesk', 'Tickets and help center articles.', null, '1.4.0', false],
  ['gitlab', 'GitLab', 'Projects, merge requests and wikis.', null, '1.1.2', false],
  ['postgres', 'PostgreSQL', 'Query tables as documents.', '0.9.0', '1.0.0', true],
  ['linear', 'Linear', 'Issues, projects and cycles.', null, '0.7.1', false],
  ['dropbox', 'Dropbox', 'Files and folders from team spaces.', null, '1.0.3', false],
];
function pluginListing(gid: string) {
  const g = gateways.find((x) => x.gateway_id === gid);
  if (!g) return null;
  if (!g.up) return { error: DOWN, error_title: DOWN_TITLE, wanted: {} };
  const west = gid === 'eu-west';
  return {
    install_enabled: west,
    extras: EXTRAS.map(([name, title, description, version, latest, active]) => {
      const installed = version !== null && (west || name !== 'postgres');
      return { name, title, description, installed, version: installed ? version : null, latest, active: installed && active,
        blocked: name === 'dropbox' ? 'Not allowed by this gateway\'s policy.' : null };
    }),
    wanted: west ? {} : { zendesk: { action: 'install' } },
    jobs: west ? [{ job_id: 'job-7f3a', name: 'github', action: 'update', version: '2.4.0', state: 'running', result: null, error: null }] : [],
  };
}

// Mail
const TEMPLATES: [string, string, string, string][] = [
  ['welcome', 'Welcome', 'Account', 'Your Context Gateway account is ready'],
  ['invite', 'Invitation to an organization', 'Organization', 'Grace Hopper invited you to Acme Europe'],
  ['invite-accepted', 'Invitation accepted', 'Organization', 'Linus Torvalds joined Acme Europe'],
  ['role-changed', 'Role changed', 'Organization', 'Your role in Acme Europe changed to admin'],
  ['org-suspended', 'Organization suspended', 'Organization', 'Acme Europe has been suspended'],
  ['org-reactivated', 'Organization reactivated', 'Organization', 'Acme Europe is active again'],
  ['token-created', 'Access token created', 'Security', 'New access token in Acme Europe'],
  ['invoice', 'Invoice', 'Billing', 'Invoice CXT2-0187 from Context Gateway'],
  ['invoice-overdue', 'Invoice overdue', 'Billing', 'Invoice CXT2-0187 is overdue'],
  ['payment-received', 'Payment received', 'Billing', 'Receipt for your payment of $49.00'],
  ['payment-failed', 'Payment failed', 'Billing', 'Your payment didn\'t go through'],
  ['plan-changed', 'Plan changed', 'Billing', 'Acme Corp is now on the Ultimate plan'],
  ['usage-warning', 'Usage warning', 'Usage', 'Acme Europe has used 80% of today\'s searches'],
  ['usage-reached', 'Limit reached', 'Usage', 'Acme Europe reached today\'s search limit'],
  ['monthly-summary', 'Monthly summary', 'Usage', 'Usage in November 2026'],
];
const templateList = TEMPLATES.map(([id, name, group, subject]) => ({ id, name, group, subject }));
const MAIL: [number, number, string, string, string][] = [
  [25, 9, 'token-created', 'ada@cxt2.xyz', 'sent'], [25, 6, 'payment-failed', 'billing@globex.example', 'sent'],
  [24, 22, 'welcome', 'hello@tyrell.example', 'sent'], [24, 16, 'payment-failed', 'billing@globex.example', 'failed'],
  [24, 8, 'usage-warning', 'pepper@stark.example', 'sent'], [23, 9, 'invoice', 'ops@acme.example', 'sent'],
  [22, 20, 'org-suspended', 'it@umbrella.example', 'sent'], [21, 10, 'invite', 'charles@lovelace.example', 'sent'],
  [21, 12, 'invite-accepted', 'ada@cxt2.xyz', 'sent'], [19, 12, 'welcome', 'ada@cxt2.xyz', 'sent'],
  [18, 23, 'org-suspended', 'finance@soylent.example', 'sent'], [15, 11, 'plan-changed', 'pepper@stark.example', 'sent'],
  [9, 8, 'invoice', 'ops@cxt2.xyz', 'sent'], [1, 6, 'monthly-summary', 'ops@acme.example', 'queued'],
];
const mailLog = MAIL.map(([d, h, template, to, state]) => ({
  id: hex(`mail-${d}-${h}-${template}`, 12), at: at(d, h, (d * h) % 60), template, to,
  subject: TEMPLATES.find((t) => t[0] === template)?.[3] ?? null, state,
  error: state === 'failed' ? 'The recipient mailbox is full.' : null, transport: 'api',
}));
const mailStatus = () => ({
  configured: true, transport: 'api', sender: 'Context Gateway <hello@cxt2.xyz>', host: 'api.resend.com', api: true,
  sent: mailLog.filter((m) => m.state === 'sent').length, failed: mailLog.filter((m) => m.state === 'failed').length, templates: templateList,
});
function mailTemplate(id: string) {
  const t = templateList.find((x) => x.id === id);
  if (!t) return null;
  const body = `Hi Ada,\n\n${t.subject}.\n\nOpen your account to see the details.\n\nThe Context Gateway team`;
  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;background:#f6f7f9;padding:32px">`
    + `<table role="presentation" style="max-width:560px;margin:auto;background:#fff;border-radius:12px;padding:32px">`
    + `<tr><td><h1 style="font-size:20px;margin:0 0 16px">${t.subject}</h1><p>Hi Ada,</p><p>${t.subject}.</p>`
    + `<p><a href="https://control.cxt2.xyz/account" style="background:#111;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Open your account</a></p>`
    + `<p style="color:#666;font-size:13px">The Context Gateway team</p></td></tr></table></body></html>`;
  return { ...t, html, text: body };
}

// The customer portal: Ada owns Lovelace Analytics and is a member of Acme Research
const PORTAL: [string, 'owner' | 'member', string][] = [
  ['eu-west:lovelace-core', 'owner', 'owner'], ['eu-west:lovelace-engines', 'owner', 'owner'], ['eu-west:acme-eu-research', 'member', 'editor'],
];
const planCard = (pid: string) => ({ id: pid, name: planName(pid), price: (plans[pid]?.price ?? 0) * 100, currency: plans[pid]?.currency ?? 'usd' });
const masked = (email?: string) => (email ? `${email[0]}•••@${email.split('@')[1]}` : null);
const limitRows = (l: Counts) => Object.entries(LIMIT_NAMES).filter(([k]) => k in l).map(([key, label]) => ({ key, label, value: l[key] }));
function card(key: string) {
  const entry = PORTAL.find((p) => p[0] === key || p[0].endsWith(`:${key}`));
  const o = findOrg(key);
  if (!entry || !o) return null;
  const t = tenantOf(o.tenant)!, l = plans[o.plan_id].limits, g = (live(o).gauges ?? {}) as Counts;
  const today = usageRows().find((r) => r.org === o.org_id && r.day === TODAY)?.counts ?? {};
  return {
    key: keyOf(o), org_id: o.org_id, name: o.name, tenant: o.tenant, relation: entry[1], role: entry[2], status: o.status,
    plan: planCard(o.plan_id), offered: true,
    billing: { status: o.billing?.status ?? 'none', renews_at: o.billing?.renews_at ?? null, cancel_at: o.billing?.cancel_at ?? null,
      manager_email: masked(t.email), owner_name: t.owner.name },
    usage_hint: { spaces: [g.spaces ?? null, l.spaces], documents: [g.documents ?? null, l.documents], skills: [g.skills ?? null, l.skills],
      searches_today: [today.searches ?? 0, l.searches_per_day] },
  };
}
const owned = () => PORTAL.filter((p) => p[1] === 'owner').map((p) => p[0]);
function customerInvoices(keys: string[]) {
  const rows = [];
  for (const key of keys) {
    const o = findOrg(key)!;
    if (!o.billing) continue;
    for (let m = 0; m < (o.org_id === 'lovelace-core' ? 2 : 0); m++) {
      const month = 12 - m;
      rows.push({ id: `in_${hex(`${key}-${month}`, 14)}`, number: `CXT2-${String(212 - m * 17).padStart(4, '0')}`, org_key: key, org_name: o.name,
        amount: plans[o.plan_id].price * 100, currency: 'usd', status: m === 0 ? 'open' : 'paid',
        url: `https://pay.cxt2.xyz/i/${hex(`${key}-${month}-u`, 16)}`,
        period_start: `2026-${pad(month)}-12T00:00:00Z`, period_end: `${month === 12 ? '2027-01' : `2026-${pad(month + 1)}`}-12T00:00:00Z`,
        created: `2026-${pad(month)}-12T06:00:00Z` });
    }
  }
  return rows.sort((a, b) => b.created.localeCompare(a.created));
}
function accountOrg(key: string) {
  const c = card(key), o = findOrg(key);
  if (!c || !o) return null;
  const rows = usageRows().filter((r) => r.org === o.org_id);
  const pick = (x: Counts) => Object.fromEntries(['requests', 'searches', 'reads', 'writes', 'context_tokens', 'intelligence_calls'].map((k) => [k, x[k] ?? 0]));
  const owner = c.relation === 'owner';
  const people: [string, string, string, string][] = o.tenant === 'lovelace'
    ? [['Ada Lovelace', 'ada@cxt2.xyz', 'owner', 'owner'], ['Charles Babbage', 'charles@lovelace.example', 'admin', 'member'],
      ['Mary Somerville', 'mary@lovelace.example', 'editor', 'member'], ['Augustus De Morgan', 'augustus@lovelace.example', 'viewer', 'member']]
    : [['Grace Hopper', 'grace@acme.example', 'owner', 'owner'], ['Katherine Johnson', 'katherine@acme.example', 'admin', 'member'],
      ['Ada Lovelace', 'ada@cxt2.xyz', 'editor', 'member']];
  return {
    ...c,
    usage: { today: pick(rows.find((r) => r.day === TODAY)?.counts ?? {}), month: pick(rows.reduce((t, r) => add(t, r.counts), {} as Counts)),
      gauges: (live(o).gauges ?? {}) as Counts },
    limits: limitRows(plans[o.plan_id].limits),
    members: people.map(([name, email, role, relation], i) => ({ name, email: owner ? email : masked(email), role, relation,
      joined_at: `2026-11-${pad(12 + i * 3)}T10:00:00Z` })),
    invoices: owner ? customerInvoices([c.key]) : [],
  };
}
function customerPlans() {
  return Object.entries(plans).filter(([, p]) => p.enabled && p.public).map(([pid, p]) => ({
    ...planCard(pid), interval: 'month', order: p.order, description: p.description, highlights: p.highlights.slice(0, 6),
    limits: limitRows(p.limits),
    features: [
      { key: 'intelligence', label: 'Intelligence', on: p.features.intelligence }, { key: 'memory', label: 'Memory', on: p.features.memory },
      { key: 'skills', label: 'Skills', on: !!p.features.skills },
      { key: 'playground_insights', label: 'Playground insights', on: p.features.intelligence_features?.playground_insights !== false },
      { key: 'skills_smart', label: 'Skill insights', on: !!p.features.skills && p.features.intelligence },
    ],
  })).sort((a, b) => a.order - b.order || a.price - b.price);
}
const account = () => ({
  person: { name: 'Ada Lovelace', email: 'ada@cxt2.xyz' }, tenant: { tenant_id: 'lovelace', status: 'ready' },
  orgs: PORTAL.map((p) => card(p[0])!).sort((a, b) => Number(a.relation !== 'owner') - Number(b.relation !== 'owner') || a.name.localeCompare(b.name)),
  invitations: 1, console_url: 'https://control.cxt2.xyz', billing: { enabled: true, test_mode: true },
});

const stripe = {
  configured: true,
  plans: { standard: { price: 'price_1QdemoStandard49', synced_at: at(20, 16, 41) }, ultimate: { price: 'price_1QdemoUltimate199', synced_at: at(20, 16, 41) } },
};

function me() {
  const customer = window.location.pathname.startsWith('/account');
  return { sub: uuid('owner-lovelace'), name: 'Ada Lovelace', email: 'ada@cxt2.xyz', role: customer ? 'customer' : 'admin', auth: true, stripe: true };
}

// Reads: one per path the console and the account pages ask for
function read(parts: string[], q: URLSearchParams): unknown {
  const [a, b, c, d, e] = parts;
  const tenant = q.get('tenant');
  switch (a) {
    case 'me': return me();
    case 'overview': return overview();
    case 'catalog': return { plans, models: MODELS, limits: LIMITS };
    case 'tenants': return { tenants: tenantRows(), incomplete: 1 };
    case 'usage': return { usage: usageRows() };
    case 'audit': return { records: auditRecords(q) };
    case 'intelligence': return intelligence();
    case 'agents': return agentList(tenant);
    case 'users': return userList(tenant);
    case 'plugins': return { gateways: Object.fromEntries(gateways.map((g) => [g.gateway_id, pluginListing(g.gateway_id)])) };
    case 'billing':
      if (!b) return billing();
      if (b === 'stripe' && !c) return stripe;
      return undefined;
    case 'orgs': {
      if (b) { const o = findOrg(b); return o ? detail(o) : undefined; }
      const rows = orgs.filter((o) => !tenant || o.tenant === tenant);
      return { orgs: rows.map((o) => (q.get('detail') === 'true' ? detail(o) : view(o))) };
    }
    case 'gateways': {
      if (!b) return { gateways: gatewayList() };
      const g = gateways.find((x) => x.gateway_id === b);
      if (!g) return undefined;
      if (!c) return gatewayDetail(g);
      if (c === 'plugins' && !d) return pluginListing(b);
      if (c === 'plugins' && d === 'jobs' && e) {
        return { job_id: e, name: 'github', action: 'update', version: '2.4.0', state: 'succeeded', result: { restart_required: false, version: '2.4.0' },
          error: null, reachable: true };
      }
      return undefined;
    }
    case 'mail':
      if (!b) return mailStatus();
      if (b === 'templates' && c) return mailTemplate(c) ?? undefined;
      if (b === 'log' && !c) return { mail: mailLog };
      if (b === 'log' && c) return mailLog.find((m) => m.id === c);
      return undefined;
    case 'account':
      if (!b) return account();
      if (b === 'plans') return { plans: customerPlans(), test_mode: true };
      if (b === 'orgs' && c) return accountOrg(c) ?? undefined;
      if (b === 'invoices') { const k = q.get('org'); return { invoices: customerInvoices(owned().filter((x) => !k || x === k)) }; }
      if (b === 'checkout' && c) return card(q.get('org') ?? '') ?? undefined;
      return undefined;
    default: return undefined;
  }
}

// Writes: a plausible success, with light changes to the fixtures so a page that reloads sees them
function write(method: string, parts: string[], q: URLSearchParams, body: Record<string, unknown>): unknown {
  const [, b, c] = parts;
  const route = `${method} ${parts.map((p, i) => (i === 0 || ['secret', 'next', 'tokens', 'connect', 'plugins', 'features', 'policies', 'invoice',
    'overage', 'checkout', 'change', 'stripe', 'sync', 'test', 'upgrade', 'orgs', 'portal'].includes(p) ? p : '*')).join('/')}`;
  switch (route) {
    case 'POST orgs': {
      const tid = String(body.tenant ?? ''), t = tenantOf(tid);
      if (!t) throw failure(404);
      const o: OrgFix = { gateway: t.gateway, org_id: String(body.org_id ?? `org-${orgs.length}`), tenant: tid, name: String(body.name ?? 'New organization'),
        parent: (body.parent as string | null) ?? null, status: 'active', plan_id: String(body.plan_id ?? 'basic'), synced: false, error: null };
      orgs.push(o);
      return view(o);
    }
    case 'PATCH orgs/*': {
      const o = findOrg(b);
      if (!o) throw failure(404);
      if (body.status === 'active' || body.status === 'suspended') o.status = body.status;
      if (typeof body.plan_id === 'string' && plans[body.plan_id]) o.plan_id = body.plan_id;
      if (typeof body.name === 'string') o.name = body.name;
      if (body.features && typeof body.features === 'object') {
        const { reset: _reset, ...rest } = body.features as Record<string, unknown>;
        void _reset;
        o.features = Object.keys(rest).length ? rest as OrgFix['features'] : undefined;
      }
      return view(o);
    }
    case 'DELETE orgs/*': {
      const i = orgs.findIndex((o) => keyOf(o) === b);
      if (i >= 0) orgs.splice(i, 1);
      return { ok: true };
    }
    case 'POST orgs/*/tokens': return { token: `cgt_demo_${hex(`${b}-${Date.now()}`, 40)}` };
    case 'POST orgs/*/invoice': case 'POST billing/*/invoice': case 'POST billing/orgs/*/overage':
      return { id: `in_1Qdemo${hex(String(b ?? c), 12)}`, status: 'open', url: 'https://invoice.stripe.com/i/demo_preview' };
    case 'POST plans': {
      const id = String(body.id ?? 'new-plan');
      plans[id] = { ...plans.standard, ...(body as Partial<PlanFix>), order: Object.keys(plans).length };
      return { id, ...plans[id] };
    }
    case 'PUT plans/*':
      if (!plans[b]) throw failure(404);
      plans[b] = { ...plans[b], ...(body as Partial<PlanFix>) };
      return { id: b, ...plans[b] };
    case 'DELETE plans/*':
      delete plans[b];
      return { ok: true };
    case 'POST models/upgrade': return { updated: orgs.filter((o) => o.status === 'active').length % 7 + 2, failed: 0 };
    case 'POST gateways': return { gateway_id: body.gateway_id ?? 'new-gateway', name: body.name, url: body.url, region: body.region,
      secret: { set: true, rotated_at: new Date().toISOString(), pending: false } };
    case 'PATCH gateways/*': {
      const g = gateways.find((x) => x.gateway_id === b);
      if (!g) throw failure(404);
      if (typeof body.url === 'string' && body.url !== g.url && !g.up && !body.force) {
        throw failure(409, { title: 'Address not answering', detail: 'The gateway does not answer at the new address, so it was not saved. Check the address, or turn on Save even if it does not answer.' });
      }
      if (typeof body.name === 'string') g.name = body.name;
      if (typeof body.url === 'string') g.url = body.url;
      if (typeof body.region === 'string') g.region = body.region;
      return gatewayDetail(g);
    }
    case 'POST gateways/*/secret': {
      const g = gateways.find((x) => x.gateway_id === b);
      if (g) g.pending = true;
      return { secret: `cgs_demo_${hex(`${b}-secret-${Date.now()}`, 48)}` };
    }
    case 'DELETE gateways/*/secret/next': {
      const g = gateways.find((x) => x.gateway_id === b);
      if (g) g.pending = false;
      return { ok: true };
    }
    case 'POST gateways/*/connect': {
      const g = gateways.find((x) => x.gateway_id === b);
      if (g && g.up) g.connected = q.get('on') !== 'false';
      return { ok: true };
    }
    case 'POST gateways/*/plugins':
      return { name: body.name, state: 'queued', job_id: `job-${hex(`${b}-${String(body.name)}-${Date.now()}`, 6)}` };
    case 'PUT intelligence/*/features': {
      const g = intel[b];
      if (g?.available) g.features = { ...(g.features as Switches), ...(body.features as Switches) };
      return { ok: true };
    }
    case 'PUT intelligence/*/policies': {
      const g = intel[b];
      if (g?.available) g.policies = body.policies;
      return { ok: true };
    }
    case 'POST billing/stripe/sync':
      Object.values(stripe.plans).forEach((p) => { p.synced_at = new Date().toISOString(); });
      return { ok: true };
    case 'POST mail/test':
      return { id: hex(`test-${Date.now()}`, 12), at: new Date().toISOString(), template: body.template, to: body.to,
        subject: templateList.find((t) => t.id === body.template)?.subject ?? null, state: 'sent', error: null, transport: 'api' };
    case 'POST account/orgs/*/checkout': case 'POST account/orgs/*/change':
      return { url: `/account/orgs/${encodeURIComponent(c)}?checkout=cs_test_demo${hex(String(body.plan_id), 10)}` };
    case 'POST account/portal':
      return { url: String(body.return_to ?? '/account/billing') };
    case 'DELETE account': return { ok: true };
    default:
      throw failure(404);
  }
}

export async function demoApi(path: string, method: string, body?: unknown): Promise<unknown> {
  const url = new URL(path, 'http://demo.local');
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  await new Promise((done) => setTimeout(done, 120 + Math.round(Math.random() * 160)));
  const verb = method.toUpperCase();
  const out = verb === 'GET' ? read(parts, url.searchParams)
    : write(verb, parts, url.searchParams, (body && typeof body === 'object' ? body : {}) as Record<string, unknown>);
  if (out === undefined || out === null) throw failure(404);
  return clone(out);
}
