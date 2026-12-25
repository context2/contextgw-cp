// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The frame of the operator console and the customer portal: the app shell, the header with the brand, the theme switch
// and the user menu, and the grouped sidebar; a rail of icons on a tablet and a drawer behind a menu button on a phone.
import {
  AppShell, Box, ColorSchemeToggle, Drawer, Header, IconButton, Sidebar, Typography, UserMenu, useMediaQuery,
} from '@wso2/oxygen-ui';
import { type MouseEvent, type ReactNode, useMemo, useState } from 'react';
import { LogOut, Menu2, X } from '../icons';
import { routeHref } from './context';
import { Logo, Mark } from './Logo';
import { initials } from './NameAvatar';
import { RailIcon } from './RailIcon';

interface NavPage { id: string; label: string; group: string }
interface NavGroup { id: string; label: string }
interface Person { name: string; email?: string; role: string }

type Breakpoints = { breakpoints: { down: (k: string) => string } };

export function ConsoleShell(props: {
  groups: NavGroup[]; pages: NavPage[]; active: string; onGo: (page: string) => void; person: Person;
  onProfile: () => void; onSignOut: () => void; href?: (page: string) => string; children: ReactNode;
}) {
  // From md (900px) the sidebar stays open; from sm (600px) to md it is a rail of icons; under sm it is a drawer
  const phone = useMediaQuery((t: Breakpoints) => t.breakpoints.down('sm'), { noSsr: true });
  const narrow = useMediaQuery((t: Breakpoints) => t.breakpoints.down('md'), { noSsr: true });
  const wide = useMediaQuery('(min-width: 1100px)', { noSsr: true });  // the name beside the avatar only where it fits
  const [drawer, setDrawer] = useState(false);
  const href = props.href ?? routeHref;
  const shown = useMemo(() => props.groups
    .map((g) => ({ ...g, pages: props.pages.filter((p) => p.group === g.id) }))
    .filter((g) => g.pages.length > 0), [props.groups, props.pages]);
  const link = (id: string, label: string) => (
    <a href={href(id)} aria-label={label}
      onClick={(e: MouseEvent) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); setDrawer(false); props.onGo(id); }} />
  );
  const nav = (
    <Sidebar.Nav>
      {shown.map((g) => (
        <Sidebar.Category key={g.id}>
          {g.label && <Sidebar.CategoryLabel>{g.label}</Sidebar.CategoryLabel>}
          {g.pages.map((p) => (
            <Sidebar.Item key={p.id} id={p.id} link={link(p.id, p.label)}>
              <Sidebar.ItemIcon><RailIcon name={p.id} size={20} /></Sidebar.ItemIcon>
              <Sidebar.ItemLabel>{p.label}</Sidebar.ItemLabel>
            </Sidebar.Item>
          ))}
        </Sidebar.Category>
      ))}
    </Sidebar.Nav>
  );
  return (
    <AppShell initialCollapsed={narrow}>
      <AppShell.Navbar>
        <Header>
          {phone
            ? <IconButton className="menu-button" aria-label="Open the menu" aria-haspopup="dialog" onClick={() => setDrawer(true)}><Menu2 size={20} /></IconButton>
            : <Header.Toggle />}
          <Header.Brand sx={{ cursor: 'default' }}>
            <Header.BrandLogo><Mark size={26} /></Header.BrandLogo>
            <Header.BrandTitle sx={{ fontWeight: 600, letterSpacing: '-0.02em', whiteSpace: 'nowrap' }}>Context Gateway Control</Header.BrandTitle>
          </Header.Brand>
          <Header.Actions sx={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 auto', minWidth: 0, justifyContent: 'flex-end',
            '& > *': { flexShrink: 0, m: '0 !important', position: 'relative' } }}>
            <ColorSchemeToggle />
            <UserMenu>
              <UserMenu.Trigger name={props.person.name} avatar={initials(props.person.name)} showName={false}
                aria-label={`${initials(props.person.name)}, ${props.person.name}, account menu`}
                sx={{ width: 40, height: 40, flexShrink: 0, '& .MuiAvatar-root': { width: 32, height: 32, flexShrink: 0 } }} />
              <UserMenu.Header name={props.person.name} avatar={initials(props.person.name)} email={props.person.email ?? ''} role={props.person.role} />
              <UserMenu.Divider />
              <UserMenu.Item icon={<RailIcon name="profile" size={18} />} label="Profile" onClick={props.onProfile} />
              <UserMenu.Divider />
              <UserMenu.Logout icon={<LogOut size={18} />} label="Sign out" onClick={props.onSignOut} />
            </UserMenu>
            {/* the name beside the avatar, where it fits; the avatar button names the menu itself */}
            {wide && <Typography component="span" sx={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '0.875rem', fontWeight: 500 }}>{props.person.name}</Typography>}
          </Header.Actions>
        </Header>
      </AppShell.Navbar>
      {!phone && (
        <AppShell.Sidebar>
          <Sidebar activeItem={props.active}>{nav}</Sidebar>
        </AppShell.Sidebar>
      )}
      <AppShell.Main>
        <Box className="main">{props.children}</Box>
        {phone && (
          <Drawer open={drawer} onClose={() => setDrawer(false)} anchor="left" className="menu-drawer"
            slotProps={{ paper: { sx: { width: 'min(300px, 86vw)', borderLeft: 0, borderRight: '1px solid var(--surface-card-border)' } } }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2, minHeight: 64, borderBottom: 1, borderColor: 'divider' }}>
              <Logo size={26} />
              <IconButton aria-label="Close the menu" onClick={() => setDrawer(false)}><X size={20} /></IconButton>
            </Box>
            <Sidebar activeItem={props.active} collapsed={false} width={300} sx={{ width: '100%', borderRight: 0 }}>{nav}</Sidebar>
          </Drawer>
        )}
      </AppShell.Main>
    </AppShell>
  );
}
