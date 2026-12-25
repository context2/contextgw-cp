// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The loading mark: the classic | / - \ spinner. One size and one place everywhere, in the middle of whatever is loading.
import { Skeleton } from '@wso2/oxygen-ui';
import { useEffect, useState } from 'react';

const FRAMES = '|/-\\';

// Every spinner on screen shows the same frame at the same moment, whenever it appeared
const frameAt = (step: number) => Math.floor(performance.now() / step) % FRAMES.length;

// label: a few words beside the spinner
export function Loading({ label }: { label?: string }) {
  const [frame, setFrame] = useState(() => frameAt(100));
  useEffect(() => {
    const step = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 400 : 100;  // slower, never frozen
    const timer = window.setInterval(() => { if (!document.hidden) setFrame(frameAt(step)); }, step);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="loading" role="status" aria-label={label ?? 'Loading'}>
      <span className="spinner" aria-hidden="true">{FRAMES[frame]}</span>
      {label && <span className="loading-label">{label}</span>}
    </div>
  );
}

// A page whose header is not known yet: the spinner fills the content area under the header
export function PageLoading() {
  return <div className="page" aria-busy="true"><Loading /></div>;
}

// Before the app knows who is signed in: one centred mark with the product name, the same as index.html draws
export function BootLoading() {
  return <div className="boot" aria-busy="true"><Loading label="Context Gateway Control" /></div>;
}

// A table or list that is loading: rows of the same height hold its place, so nothing jumps when it arrives
export function TableLoading({ rows = 5 }: { rows?: number }) {
  return (
    <div className="table-loading" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} variant="rounded" height={20} width={`${92 - (i % 3) * 14}%`} />)}
    </div>
  );
}
