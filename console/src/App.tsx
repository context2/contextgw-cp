// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { type ComponentType, Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { session } from './api';
import { BASE, Navigation, SectionContext, routeHref } from './ui/context';
import { BootLoading, PageLoading } from './ui/Loading';
import { RailGradient, RailIcon } from './ui/RailIcon';
import { AccountMenu, Brand, MobileMenu, RailToggle, Sidebar, ThemeToggle, useRail } from './ui/Shell';
import { LiveDot } from './ui/LiveDot';
import { Toaster } from './ui/Toaster';

// Each page loads when first opened
const Overview = lazy(() => import('./pages/Overview'));
const Gateways = lazy(() => import('./pages/Gateways'));
const Tenants = lazy(() => import('./pages/Tenants'));
const Tenant = lazy(() => import('./pages/Tenant'));
const Users = lazy(() => import('./pages/Users'));
const Agents = lazy(() => import('./pages/Agents'));
const Organization = lazy(() => import('./pages/Organization'));
const Plans = lazy(() => import('./pages/Plans'));
const Models = lazy(() => import('./pages/Models'));
const Plugins = lazy(() => import('./pages/Plugins'));
const Billing = lazy(() => import('./pages/Billing'));
const Usage = lazy(() => import('./pages/Usage'));
const AuditLog = lazy(() => import('./pages/AuditLog'));
const Mail = lazy(() => import('./pages/Mail'));
const Signup = lazy(() => import('./pages/Signup'));
const Intelligence = lazy(() => import('./pages/Intelligence'));
const PortalApp = lazy(() => import('./portal/PortalApp'));

const PAGES: { id: string; label: string; page: ComponentType<{ id?: string }>; group: string; hidden?: boolean }[] = [
  { id: 'overview', label: 'Overview', page: Overview, group: 'home' },
  { id: 'gateways', label: 'Gateways', page: Gateways, group: 'fleet' },
  { id: 'tenants', label: 'Tenants', page: Tenants, group: 'fleet' },
  { id: 'users', label: 'Users', page: Users, group: 'fleet' },
  { id: 'agents', label: 'Agents', page: Agents, group: 'fleet' },
  { id: 'tenant', label: 'Tenant', page: Tenant, group: 'fleet', hidden: true },
  { id: 'organization', label: 'Organization', page: Organization, group: 'fleet', hidden: true },
  { id: 'plans', label: 'Plans', page: Plans, group: 'catalog' },
  { id: 'models', label: 'Models', page: Models, group: 'catalog' },
  { id: 'plugins', label: 'Plugins', page: Plugins, group: 'catalog' },
  { id: 'intelligence', label: 'Intelligence', page: Intelligence, group: 'catalog' },
  { id: 'billing', label: 'Billing', page: Billing, group: 'finance' },
  { id: 'usage', label: 'Usage', page: Usage, group: 'finance' },
  { id: 'mail', label: 'Mail', page: Mail, group: 'system' },
  { id: 'audit', label: 'Audit Log', page: AuditLog, group: 'system' },
];
const GROUPS = [{ id: 'home', label: '' }, { id: 'fleet', label: 'Fleet' }, { id: 'catalog', label: 'Catalog' },
  { id: 'finance', label: 'Finance' }, { id: 'system', label: '' }];

type Route = { page: string; id?: string };

function readRoute(): Route {
  const path = window.location.pathname.slice(BASE.length).replace(/^\/+|\/+$/g, '');
  const cut = path.indexOf('/');
  const [page, id] = cut < 0 ? [path, ''] : [path.slice(0, cut), path.slice(cut + 1)];
  const known = PAGES.some((p) => p.id === page);
  return { page: known ? page : 'overview', id: known && id ? decodeURIComponent(id) : undefined };
}

export default function App() {
  const [state, setState] = useState<'loading' | 'in'>('loading');
  const signup = window.location.pathname.replace(/\/$/, '') === '/signup';
  useEffect(() => {
    if (signup) return;
    void session.load().then(() => setState('in'), () => undefined);
  }, [signup]);
  if (signup) return <Suspense fallback={<BootLoading />}><Signup /><Toaster /></Suspense>;
  if (state !== 'in') return <BootLoading />;
  if (session.claims().role === 'customer') return <Suspense fallback={<BootLoading />}><PortalApp /><Toaster /></Suspense>;
  return <><Console /><Toaster /></>;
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

function Console() {
  const small = useMediaQuery('(max-width:900px)');
  const [route, setRoute] = useState<Route>(readRoute);
  useEffect(() => {
    const sync = () => setRoute(readRoute());
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const go = useCallback((page: string, id?: string) => {
    const href = routeHref(page, id);
    if (window.location.pathname !== href) window.history.pushState(null, '', href);
    setRoute({ page, id });
    document.querySelector('.main')?.scrollTo(0, 0);
  }, []);
  const entry = PAGES.find((p) => p.id === route.page)!;
  const Current = entry.page;
  const rail = useRail();
  const nav = useMemo(() => PAGES.filter((p) => !p.hidden).map(({ id, label, group }) => ({ id, label, group, icon: <RailIcon name={id} /> })), []);
  const active = route.page === 'tenant' || route.page === 'organization' ? 'tenants' : route.page;
  return (
    <Navigation.Provider value={go}>
      <div className="shell">
        <RailGradient />
        <header className="topbar">
          {small && <MobileMenu groups={GROUPS} pages={nav} active={active} onGo={go} />}
          {!small && <RailToggle wide={rail.wide} onToggle={rail.toggle} />}
          <Brand />
          <span className="control-host">control.cxt2.xyz</span>
          <span style={{ flex: 1 }} />
          <LiveDot />
          <ThemeToggle />
          <AccountMenu compact={small} />
        </header>
        <div className="body">
          {!small && <Sidebar groups={GROUPS} pages={nav} active={active} wide={rail.wide} onGo={go} />}
          <main className="main">
            <SectionContext.Provider value={entry.label}>
              <Suspense fallback={<PageLoading />}>
                <Current key={`${route.page}/${route.id ?? ''}`} id={route.id} />
              </Suspense>
            </SectionContext.Provider>
          </main>
        </div>
      </div>
    </Navigation.Provider>
  );
}
