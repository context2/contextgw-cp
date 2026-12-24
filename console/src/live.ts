// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { useEffect, useRef, useSyncExternalStore } from 'react';

// One event stream per tab tells each page which data changed; the page reads it again
export type LiveStatus = 'connecting' | 'live' | 'reconnecting';

const DEBOUNCE_MS = 300;
const POLL_MS = 30_000;
const MAX_BACKOFF_MS = 30_000;
const EVERYTHING = '*';

// The topics each API path shows, by its first segments; the most specific prefix wins
const TOPICS: [string, string[]][] = [
  ['/account/plans', ['plans']],
  ['/account/invoices', ['invoices']],
  ['/account/orgs/', ['orgs', 'billing', 'invoices', 'plans', 'usage']],
  ['/account', ['orgs', 'billing', 'tenants', 'plans', 'invoices']],
  ['/overview', ['gateways', 'tenants', 'orgs', 'billing', 'audit', 'agents']],
  ['/agents', ['agents', 'gateways', 'tenants']],
  ['/gateways/', ['gateways', 'plugins', 'tenants', 'orgs']],
  ['/gateways', ['gateways', 'tenants', 'orgs']],
  ['/tenants', ['tenants', 'orgs', 'billing']],
  ['/orgs', ['orgs', 'tenants', 'billing', 'plans']],
  ['/catalog', ['plans']],
  ['/plans', ['plans']],
  ['/billing/stripe', ['billing', 'plans']],
  ['/billing', ['billing', 'invoices', 'orgs', 'tenants', 'plans']],
  ['/users', ['users', 'tenants']],
  ['/audit', ['audit']],
  ['/usage', ['usage', 'orgs']],
  ['/intelligence', ['intelligence', 'plans', 'orgs', 'gateways']],
  ['/mail', ['mail']],
];

export function topicsFor(path: string): string[] {
  const bare = path.split('?')[0];
  return TOPICS.find(([prefix]) => bare === prefix || bare.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`))?.[1] ?? [];
}

type Listener = { topics: Set<string>; fire: () => void };
const listeners = new Set<Listener>();
const watchers = new Set<() => void>();
let status: LiveStatus = 'connecting';
let source: EventSource | null = null;
let lastId = '';
let failures = 0;
let started = false;
let missed = false; // the stream was down: read everything once it is back
let retry: ReturnType<typeof setTimeout> | undefined;
let poll: ReturnType<typeof setInterval> | undefined;

function setStatus(next: LiveStatus) {
  if (next === status) return;
  status = next;
  watchers.forEach((w) => w());
}

function tell(topic: string) {
  listeners.forEach((l) => { if (topic === EVERYTHING || l.topics.has(topic)) l.fire(); });
}

function stopPolling() {
  clearInterval(poll);
  poll = undefined;
}

function connect() {
  clearTimeout(retry);
  if (source || document.hidden) return;
  const es = new EventSource(`/api/events${lastId ? `?last=${encodeURIComponent(lastId)}` : ''}`);
  source = es;
  es.onopen = () => {
    failures = 0;
    stopPolling();
    setStatus('live');
    if (missed && !lastId) tell(EVERYTHING); // with an id the server replays what was missed
    missed = false;
  };
  es.addEventListener('change', (e) => {
    const event = e as MessageEvent<string>;
    if (event.lastEventId) lastId = event.lastEventId;
    try {
      tell((JSON.parse(event.data) as { topic?: string }).topic ?? EVERYTHING);
    } catch {
      tell(EVERYTHING);
    }
  });
  es.onerror = () => {
    es.close();
    if (source === es) source = null;
    failures += 1;
    missed = true;
    setStatus('reconnecting');
    if (failures >= 2 && !poll) poll = setInterval(() => tell(EVERYTHING), POLL_MS); // read on a timer meanwhile
    const wait = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(failures, 5)) * (0.8 + Math.random() * 0.4);
    retry = setTimeout(connect, wait);
  };
}

function onVisibility() {
  if (document.hidden) {
    clearTimeout(retry);
    stopPolling();
    source?.close();
    source = null;
    return;
  }
  tell(EVERYTHING); // once, for what changed while the tab was hidden
  connect();
}

function start() {
  if (started || typeof EventSource === 'undefined') return;
  started = true;
  document.addEventListener('visibilitychange', onVisibility);
  connect();
}

// Calls refetch, at most once per 300 ms, when one of the topics changes
export function useLive(topics: string[], refetch: () => void) {
  const latest = useRef(refetch);
  latest.current = refetch;
  const key = topics.join(',');
  useEffect(() => {
    if (!key) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const listener: Listener = {
      topics: new Set(key.split(',')),
      fire: () => {
        clearTimeout(timer);
        timer = setTimeout(() => latest.current(), DEBOUNCE_MS);
      },
    };
    listeners.add(listener);
    start();
    return () => {
      clearTimeout(timer);
      listeners.delete(listener);
    };
  }, [key]);
}

export function useLiveStatus(): LiveStatus {
  return useSyncExternalStore((w) => {
    watchers.add(w);
    start();
    return () => watchers.delete(w);
  }, () => status);
}
