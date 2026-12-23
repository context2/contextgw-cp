// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Stack, Tabs } from '@mantine/core';
import { type ReactNode, useCallback, useEffect, useState } from 'react';

export interface TabItem { id: string; label: string }

const read = (ids: string[]) => {
  const asked = new URLSearchParams(window.location.search).get('tab');
  return asked && ids.includes(asked) ? asked : ids[0];
};

// The open tab lives in ?tab=, so a reload, the back button or a shared link opens the same one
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
    const query = new URLSearchParams(window.location.search);
    if (next === key.split(',')[0]) query.delete('tab');
    else query.set('tab', next);
    const search = query.toString();
    const href = `${window.location.pathname}${search ? `?${search}` : ''}`;
    const here = window.location.pathname + window.location.search;
    if (href !== here) window.history.pushState(window.history.state, '', href);
    setTab(next);
  }, [key]);
  return [tab, open];
}

// The tab bar for a page's `tabs` slot; arrow keys, Home and End move between tabs
export function PageTabs({ id, tabs, value, onChange }: {
  id: string; tabs: TabItem[]; value: string; onChange: (v: string) => void;
}) {
  return (
    <Tabs id={id} value={value} onChange={(v) => v && onChange(v)}>
      <Tabs.List>{tabs.map((t) => <Tabs.Tab key={t.id} value={t.id}>{t.label}</Tabs.Tab>)}</Tabs.List>
    </Tabs>
  );
}

// The open tab's content, tied to its tab for screen readers
export function TabPanel({ id, value, children }: { id: string; value: string; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`${id}-panel-${value}`} aria-labelledby={`${id}-tab-${value}`} className="tab-panel">
      <Stack gap={32}>{children}</Stack>
    </div>
  );
}
