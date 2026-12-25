// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { type ComponentType, Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { session } from './api';
import { BASE, Navigation, SectionContext, routeHref } from './ui/context';
import { BootLoading, PageLoading } from './ui/Loading';
import { ConsoleShell } from './ui/Shell';
import { Toaster } from './ui/Toaster';

// Each page loads when first opened
const Overview = lazy(() => import('./pages/Overview'));
const Gateways = lazy(() => import('./pages/Gateways'));
const Tenants = lazy(() => import('./pages/Tenants'));
const Tenant = lazy(() => import('./pages/Tenant'));
const Organizations = lazy(() => import('./pages/Organizations'));
const Organization = lazy(() => import('./pages/Organization'));
const Users = lazy(() => import('./pages/Users'));
const Agents = lazy(() => import('./pages/Agents'));
const Plans = lazy(() => import('./pages/Plans'));
const Models = lazy(() => import('./pages/Models'));
const Plugins = lazy(() => import('./pages/Plugins'));
const Billing = lazy(() => import('./pages/Billing'));
const Usage = lazy(() => import('./pages/Usage'));
const AuditLog = lazy(() => import('./pages/AuditLog'));
const Mail = lazy(() => import('./pages/Mail'));
const Profile = lazy(() => import('./pages/Profile'));
const Signup = lazy(() => import('./pages/Signup'));
const Intelligence = lazy(() => import('./pages/Intelligence'));
const PortalApp = lazy(() => import('./portal/PortalApp'));

// The sidebar's pages in their groups; the hidden ones are detail pages, marked by their list page
const PAGES: { id: string; label: string; page: ComponentType<{ id?: string }>; group: string; hidden?: string }[] = [
  { id: 'overview', label: 'Overview', page: Overview, group: 'home' },
  { id: 'tenants', label: 'Tenants', page: Tenants, group: 'customers' },
  { id: 'tenant', label: 'Tenant', page: Tenant, group: 'customers', hidden: 'tenants' },
  { id: 'organizations', label: 'Organizations', page: Organizations, group: 'customers' },
  { id: 'organization', label: 'Organization', page: Organization, group: 'customers', hidden: 'organizations' },
  { id: 'users', label: 'Users', page: Users, group: 'customers' },
  { id: 'gateways', label: 'Gateways', page: Gateways, group: 'platform' },
  { id: 'agents', label: 'Agents', page: Agents, group: 'platform' },
  { id: 'models', label: 'Models', page: Models, group: 'platform' },
  { id: 'plugins', label: 'Plugins', page: Plugins, group: 'platform' },
  { id: 'intelligence', label: 'Intelligence', page: Intelligence, group: 'platform' },
  { id: 'plans', label: 'Plans', page: Plans, group: 'billing' },
  { id: 'billing', label: 'Billing', page: Billing, group: 'billing' },
  { id: 'usage', label: 'Usage', page: Usage, group: 'billing' },
  { id: 'audit', label: 'Audit log', page: AuditLog, group: 'monitor' },
  { id: 'mail', label: 'Mail', page: Mail, group: 'system' },
  { id: 'profile', label: 'Profile', page: Profile, group: 'system', hidden: 'overview' },
];
const GROUPS = [{ id: 'home', label: '' }, { id: 'customers', label: 'Customers' }, { id: 'platform', label: 'Platform' },
  { id: 'billing', label: 'Billing' }, { id: 'monitor', label: 'Monitor' }, { id: 'system', label: 'System' }];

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

const ROLES: Record<string, string> = { admin: 'Administrator', operator: 'Operator', viewer: 'Viewer' };

function Console() {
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
  const nav = useMemo(() => PAGES.filter((p) => !p.hidden).map(({ id, label, group }) => ({ id, label, group })), []);
  const claims = session.claims();
  const person = { name: claims.name || claims.email || 'Administrator', email: claims.email, role: ROLES[claims.role ?? ''] ?? 'Operator' };
  return (
    <Navigation.Provider value={go}>
      <ConsoleShell groups={GROUPS} pages={nav} active={entry.hidden ?? entry.id} onGo={go} person={person}
        onProfile={() => go('profile')} onSignOut={session.signOut}>
        <SectionContext.Provider value={entry.label}>
          <Suspense fallback={<PageLoading />}>
            <Current key={`${route.page}/${route.id ?? ''}`} id={route.id} />
          </Suspense>
        </SectionContext.Provider>
      </ConsoleShell>
    </Navigation.Provider>
  );
}
