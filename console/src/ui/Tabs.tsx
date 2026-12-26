// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A page's tabs: the open one lives in the last segment of the address, so a reload, the back button or a shared link opens it again.
import { Tabs } from '@cloudflare/kumo';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { BASE } from './context';

interface TabItem { id: string; label: string }

const segments = () => window.location.pathname.slice(BASE.length).split('/').filter(Boolean);

const read = (ids: string[]) => {
  const asked = decodeURIComponent(segments().at(-1) ?? '');
  return ids.includes(asked) ? asked : ids[0];
};

// The open tab lives in the last segment of the address; each change is a history step, so the back button walks back through the tabs
export function useTab(tabs: TabItem[]): [string, (next: string) => void] {
  const key = tabs.map((t) => t.id).join(',');
  const [tab, setTab] = useState(() => read(key.split(',')));
  useEffect(() => {
    const sync = () => setTab(read(key.split(',')));
    sync();  // a tab that only appears once data arrives still opens from the link
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [key]);
  const open = useCallback((next: string) => {
    const ids = key.split(',');
    const parts = segments();
    if (ids.includes(decodeURIComponent(parts.at(-1) ?? ''))) parts.pop();
    if (next !== ids[0]) {
      if (parts.length === 1 && parts[0] !== 'account') parts.push('-');
      parts.push(encodeURIComponent(next));
    }
    const href = `${BASE}/${parts.join('/')}`;
    if (href !== window.location.pathname) window.history.pushState(window.history.state, '', href);
    setTab(next);
  }, [key]);
  return [tab, open];
}

// The tab strip under a page's title, Kumo's underline tabs
export function PageTabs({ id: _id, tabs, value, onChange }: {
  id: string; tabs: TabItem[]; value: string; onChange: (v: string) => void;
}) {
  return (
    <Tabs variant="underline" tabs={tabs.map((t) => ({ value: t.id, label: t.label }))} value={value} onValueChange={onChange} className="max-w-full overflow-x-auto" />
  );
}

// The open tab's content, tied to its tab for screen readers
export function TabPanel({ id, value, children }: { id: string; value: string; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`${id}-panel-${value}`} className="tab-panel">
      <div className="flex flex-col gap-6">{children}</div>
    </div>
  );
}
