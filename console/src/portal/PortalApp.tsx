// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, Menu, Text, UnstyledButton } from '@mantine/core';
import { type ComponentType, Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { session, useApi } from '../api';
import { ChevronDown, ExternalLink, LogOut } from '../icons';
import { EmptyBlock, ErrorBlock } from '../ui';
import { Navigation, SectionContext } from '../ui/context';
import { LiveDot } from '../ui/LiveDot';
import { BootLoading, PageLoading } from '../ui/Loading';
import { Logo } from '../ui/Logo';
import { Orb } from '../ui/Orb';
import { RailGradient, RailIcon } from '../ui/RailIcon';
import { MobileMenu, RailToggle, Sidebar, ThemeToggle, useRail } from '../ui/Shell';
import { AccountContext, OpenConsole, consoleLink } from './shared';
import type { Account } from './types';

// Each page loads when first opened
const Overview = lazy(() => import('./pages/Overview'));
const Organizations = lazy(() => import('./pages/Organizations'));
const Organization = lazy(() => import('./pages/Organization'));
const Plans = lazy(() => import('./pages/Plans'));
const Billing = lazy(() => import('./pages/Billing'));
const Profile = lazy(() => import('./pages/Profile'));

const PAGES: { id: string; label: string; icon: string; page: ComponentType<{ id?: string }>; path: string; hidden?: boolean }[] = [
  { id: 'overview', label: 'Overview', icon: 'overview', page: Overview, path: '' },
  { id: 'organizations', label: 'Organizations', icon: 'tenants', page: Organizations, path: 'orgs' },
  { id: 'org', label: 'Organization', icon: 'tenants', page: Organization, path: 'orgs', hidden: true },
  { id: 'billing', label: 'Billing', icon: 'billing', page: Billing, path: 'billing' },
  { id: 'plans', label: 'Plans', icon: 'plans', page: Plans, path: 'plans' },
  { id: 'profile', label: 'Profile', icon: 'mine', page: Profile, path: 'profile' },
];
const GROUPS = [{ id: 'home', label: '' }];

type Route = { page: string; id?: string };

export const portalHref = (page: string, id?: string) => {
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
    return PAGES.some((p) => p.path === section) ? { page: section } : { page: 'overview' };
  }
  const known = PAGES.find((p) => p.id === parts[0]);  // the console's own links: /<page>/<id>
  return known ? { page: known.id, id: parts[1] || undefined } : { page: 'overview' };
}

function useMediaQuery(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const change = () => setMatch(list.matches);
    list.addEventListener('change', change);
    return () => list.removeEventListener('change', change);
  }, [query]);
  return match;
}

function AccountMenu({ account, compact, onGo }: { account: Account; compact: boolean; onGo: (page: string) => void }) {
  const name = account.person.name || account.person.email || 'Your account';
  return (
    <Menu width={240}>
      <Menu.Target>
        <UnstyledButton aria-label="Account menu" className="account">
          <Orb name={name} />
          {!compact && <><Text size="sm" fw={600} maw={140} truncate>{name}</Text><ChevronDown size={14} /></>}
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        <div style={{ padding: '8px 12px' }}>
          <Text size="sm" fw={500} style={{ wordBreak: 'break-all' }}>{name}</Text>
          {account.person.name && account.person.email && <Text size="xs" c="dimmed" style={{ wordBreak: 'break-all' }}>{account.person.email}</Text>}
        </div>
        <Menu.Divider />
        <Menu.Item leftSection={<RailIcon name="mine" size={14} />} onClick={() => onGo('profile')}>Profile</Menu.Item>
        <Menu.Item leftSection={<ExternalLink size={14} />} component="a" href={consoleLink(account)}>Open console</Menu.Item>
        <Menu.Item leftSection={<LogOut size={14} />} onClick={session.signOut}>Sign out</Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

export default function PortalApp() {
  const { data, error, loading, refresh, reload } = useApi<Account>('/account');
  const small = useMediaQuery('(max-width:900px)');
  const rail = useRail();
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
  const nav = useMemo(() => PAGES.filter((p) => !p.hidden).map(({ id, label }) => ({ id, label, group: 'home', icon: <RailIcon name={PAGES.find((p) => p.id === id)!.icon} /> })), []);
  const entry = PAGES.find((p) => p.id === route.page) ?? PAGES[0];
  const active = route.page === 'org' ? 'organizations' : route.page;
  const context = useMemo(() => (data ? { account: data, reload: refresh } : null), [data, refresh]);
  if (loading && !data) return <BootLoading />;
  if (error || !context) {
    return (
      <div className="page">
        <ErrorBlock error={error ?? 'Your account did not load.'} />
        <Group mt="md" gap={8}>
          <Button onClick={reload}>Try again</Button>
          <Button variant="default" leftSection={<LogOut size={14} />} onClick={session.signOut}>Sign out</Button>
        </Group>
      </div>
    );
  }
  const Current = entry.page;
  const ready = context.account.tenant.status === 'ready' || context.account.orgs.length > 0;
  return (
    <AccountContext.Provider value={context}>
      <Navigation.Provider value={go}>
        <div className="shell">
          <RailGradient />
          <header className="topbar">
            {small && <MobileMenu groups={GROUPS} pages={nav} active={active} onGo={go} />}
            {!small && <RailToggle wide={rail.wide} onToggle={rail.toggle} />}
            <a className="brand" href="/account" aria-label="Account home" onClick={(e) => { e.preventDefault(); go('overview'); }}><Logo size={24} /></a>
            <span style={{ flex: 1 }} />
            {!small && <OpenConsole />}
            <LiveDot />
            <ThemeToggle />
            <AccountMenu account={context.account} compact={small} onGo={go} />
          </header>
          <div className="body">
            {!small && <Sidebar groups={GROUPS} pages={nav} active={active} wide={rail.wide} onGo={go} />}
            <main className="main">
              <SectionContext.Provider value={entry.label}>
                <Suspense fallback={<PageLoading />}>
                  {ready || route.page === 'profile' ? <Current key={`${route.page}/${route.id ?? ''}`} id={route.id} /> : (
                    <div className="page">
                      <EmptyBlock art="orgs" title="Almost ready" description="Open the console to finish." action={<OpenConsole variant="filled" />} />
                    </div>
                  )}
                </Suspense>
              </SectionContext.Provider>
            </main>
          </div>
        </div>
      </Navigation.Provider>
    </AccountContext.Provider>
  );
}
