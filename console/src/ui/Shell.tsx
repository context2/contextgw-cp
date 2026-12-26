// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The frame of the operator console and the customer portal, on Kumo: a header with the brand, the theme switch and the user menu,
// and Kumo's Sidebar with the grouped pages; a rail of icons on a tablet and a sheet behind the trigger on a phone.
import { Button, DropdownMenu, Sidebar } from '@cloudflare/kumo';
import { MoonIcon, SunIcon } from '@phosphor-icons/react';
import { type MouseEvent, type ReactNode, useMemo, useState } from 'react';
import { LogOut } from '../icons';
import { routeHref } from './context';
import { Mark } from './Logo';
import { avatarUri } from './NameAvatar';
import { RailIcon, railGlyph } from './RailIcon';

interface NavPage { id: string; label: string; group: string }
interface NavGroup { id: string; label: string }
interface Person { name: string; email?: string }

const SCHEME = 'contextgw-color-scheme';
const isDark = () => document.documentElement.getAttribute('data-mode') === 'dark';

function SchemeToggle() {
  const [dark, setDark] = useState(isDark);
  const flip = () => {
    const next = dark ? 'light' : 'dark';
    try { localStorage.setItem(SCHEME, next); } catch { /* private window: this visit only */ }
    window.dispatchEvent(new Event('contextgw:scheme'));
    setDark(next === 'dark');
  };
  return (
    <Button variant="ghost" shape="square" aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      icon={dark ? <SunIcon size={18} /> : <MoonIcon size={18} />} onClick={flip} />
  );
}

function UserMenu({ person, onProfile, onSignOut }: { person: Person; onProfile: () => void; onSignOut: () => void }) {
  const src = avatarUri(person.email ?? person.name);
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger render={(
        <Button variant="ghost" aria-label={`${person.name}, account menu`}>
          <img src={src} alt="" width={24} height={24} className="rounded-full" />
          <span className="hidden max-w-40 truncate sm:inline">{person.name}</span>
        </Button>
      )} />
      <DropdownMenu.Content align="end">
        <div className="px-3 py-2">
          <div className="text-sm font-medium text-kumo-default">{person.name}</div>
          {person.email && <div className="text-xs text-kumo-subtle">{person.email}</div>}
        </div>
        <DropdownMenu.Item icon={<RailIcon name="profile" size={16} />} onClick={onProfile}>Profile</DropdownMenu.Item>
        <DropdownMenu.Item icon={<LogOut size={16} />} onClick={onSignOut}>Sign out</DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
}

export function ConsoleShell(props: {
  groups: NavGroup[]; pages: NavPage[]; active: string; onGo: (page: string) => void; person: Person;
  onProfile: () => void; onSignOut: () => void; href?: (page: string) => string; children: ReactNode;
}) {
  const href = props.href ?? routeHref;
  const shown = useMemo(() => props.groups
    .map((g) => ({ ...g, pages: props.pages.filter((p) => p.group === g.id) }))
    .filter((g) => g.pages.length > 0), [props.groups, props.pages]);
  const go = (id: string) => (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    props.onGo(id);
  };
  return (
    <Sidebar.Provider defaultOpen contained collapsible="icon" mobileBreakpoint={600} className="app">
      <header className="app-header">
        <Sidebar.Trigger />
        <span className="app-brand">
          <Mark size={26} />
          <span className="logo-word">Context Gateway Control</span>
        </span>
        <div className="app-actions">
          <SchemeToggle />
          <UserMenu person={props.person} onProfile={props.onProfile} onSignOut={props.onSignOut} />
        </div>
      </header>
      <div className="app-body">
        <Sidebar className="app-nav">
          <Sidebar.Content>
            {shown.map((g, i) => (
              <Sidebar.Group key={g.id} className={i > 0 ? 'mt-2 border-t border-kumo-hairline pt-3' : undefined}>
                {g.label && <Sidebar.GroupLabel>{g.label}</Sidebar.GroupLabel>}
                <Sidebar.Menu>
                  {g.pages.map((p) => (
                    <Sidebar.MenuButton key={p.id} icon={railGlyph(p.id)} href={href(p.id)} tooltip={p.label}
                      active={props.active === p.id} onClick={go(p.id)}>{p.label}</Sidebar.MenuButton>
                  ))}
                </Sidebar.Menu>
              </Sidebar.Group>
            ))}
          </Sidebar.Content>
        </Sidebar>
        <main className="main">{props.children}</main>
      </div>
    </Sidebar.Provider>
  );
}
