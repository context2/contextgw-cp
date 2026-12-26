// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { type ComponentType, Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { session, useApi } from '../api';
import { ERRORS } from '../errors';
import { LogOut } from '../icons';
import { EmptyBlock, ErrorBlock } from '../ui';
import { Navigation, SectionContext } from '../ui/context';
import { Button, Group } from '../ui/kit';
import { BootLoading, PageLoading } from '../ui/Loading';
import { ConsoleShell } from '../ui/Shell';
import { AccountContext, OpenConsole } from './shared';
import type { Account } from './types';

// Each page loads when first opened
const Overview = lazy(() => import('./pages/Overview'));
const Organizations = lazy(() => import('./pages/Organizations'));
const Organization = lazy(() => import('./pages/Organization'));
const Plans = lazy(() => import('./pages/Plans'));
const Billing = lazy(() => import('./pages/Billing'));
const Profile = lazy(() => import('./pages/Profile'));

// The portal's pages; the hidden ones are reached from a list or the user menu, and mark that page in the sidebar
const PAGES: { id: string; label: string; page: ComponentType<{ id?: string }>; path: string; group: string; hidden?: string }[] = [
  { id: 'overview', label: 'Overview', page: Overview, path: '', group: 'home' },
  { id: 'organizations', label: 'Organizations', page: Organizations, path: 'orgs', group: 'account' },
  { id: 'org', label: 'Organization', page: Organization, path: 'orgs', group: 'account', hidden: 'organizations' },
  { id: 'billing', label: 'Billing', page: Billing, path: 'billing', group: 'account' },
  { id: 'plans', label: 'Plans', page: Plans, path: 'plans', group: 'account' },
  { id: 'profile', label: 'Profile', page: Profile, path: 'profile', group: 'account', hidden: 'overview' },
];
const GROUPS = [{ id: 'home', label: '' }, { id: 'account', label: 'Account' }];

type Route = { page: string; id?: string };

const portalHref = (page: string, id?: string) => {
  const entry = PAGES.find((p) => p.id === page) ?? PAGES[0];
  const tail = id ? `/${encodeURIComponent(id)}` : '';
  return `/account${entry.path ? `/${entry.path}` : ''}${tail}`;
};

function readRoute(): Route {
  const parts = window.location.pathname.replace(/^\/+|\/+$/g, '').split('/').map(decodeURIComponent);
  if (parts[0] === 'account') {
    const [, section, id] = parts;
    if (!section) return { page: 'overview' };
    if (section === 'orgs') return id ? { page: 'org', id } : { page: 'organizations' };
    return PAGES.some((p) => p.path === section) ? { page: section, id } : { page: 'overview' };
  }
  const known = PAGES.find((p) => p.id === parts[0]);  // the console's own links: /<page>/<id>
  return known ? { page: known.id, id: parts[1] && parts[1] !== '-' ? parts[1] : undefined } : { page: 'overview' };
}

export default function PortalApp() {
  const { data, error, loading, refresh, reload } = useApi<Account>('/account');
  const [route, setRoute] = useState<Route>(readRoute);
  useEffect(() => {
    if (!window.location.pathname.startsWith('/account')) window.history.replaceState(null, '', portalHref(route.page, route.id) + window.location.search);
    const sync = () => setRoute(readRoute());
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [route.page, route.id]);
  const go = useCallback((page: string, id?: string) => {
    const [base, query] = (id ?? '').split('?');
    const href = portalHref(page, base || undefined) + (query ? `?${query}` : '');
    if (window.location.pathname + window.location.search !== href) window.history.pushState(null, '', href);
    setRoute({ page, id: base || undefined });
    document.querySelector('.main')?.scrollTo(0, 0);
  }, []);
  const nav = useMemo(() => PAGES.filter((p) => !p.hidden).map(({ id, label, group }) => ({ id, label, group })), []);
  const entry = PAGES.find((p) => p.id === route.page) ?? PAGES[0];
  const context = useMemo(() => (data ? { account: data, reload: refresh } : null), [data, refresh]);
  if (loading && !data) return <BootLoading />;
  if (error || !context) {
    return (
      <div className="page">
        <ErrorBlock error={error ?? { ...ERRORS.server, title: 'Account not loaded', text: 'Your account did not load. Try again in a minute.' }} />
        <Group mt="md" gap={8}>
          <Button onClick={reload}>Retry</Button>
          <Button variant="default" leftSection={<LogOut size={16} />} onClick={session.signOut}>Sign Out</Button>
        </Group>
      </div>
    );
  }
  const Current = entry.page;
  const ready = context.account.tenant.status === 'ready' || context.account.orgs.length > 0;
  const person = { name: context.account.person.name || context.account.person.email || 'Your account', email: context.account.person.email ?? undefined };
  return (
    <AccountContext.Provider value={context}>
      <Navigation.Provider value={go}>
        <ConsoleShell groups={GROUPS} pages={nav} active={entry.hidden ?? entry.id} onGo={go} href={portalHref} person={person}
          onProfile={() => go('profile')} onSignOut={session.signOut}>
          <SectionContext.Provider value={entry.label}>
            <Suspense fallback={<PageLoading />}>
              {ready || route.page === 'profile' ? <Current key={`${route.page}/${route.id ?? ''}`} id={route.id} /> : (
                <div className="page">
                  <EmptyBlock art="orgs" title="Almost Ready" description="Open the console to finish." action={<OpenConsole variant="filled" />} />
                </div>
              )}
            </Suspense>
          </SectionContext.Provider>
        </ConsoleShell>
      </Navigation.Provider>
    </AccountContext.Provider>
  );
}
