// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Loading: the centred | / - \ mark for a page, and skeletons that hold the shape of a table, settings, cards or tiles.
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';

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

// A skeleton fades in only after 150 ms (see .skeleton in base.css); once seen it stays 300 ms, so nothing flashes
const SHOWN_AFTER = 150;
const KEEP = 300;

/** True once the data is ready and a skeleton that became visible has been on screen long enough. */
export function useSettled(ready: boolean): boolean {
  const since = useRef(performance.now());
  const [settled, setSettled] = useState(ready);
  useEffect(() => {
    if (!ready) {
      since.current = performance.now();
      setSettled(false);
      return undefined;
    }
    const seen = since.current + SHOWN_AFTER;
    const left = performance.now() < seen ? 0 : seen + KEEP - performance.now();
    if (left <= 0) {
      setSettled(true);
      return undefined;
    }
    const timer = window.setTimeout(() => setSettled(true), left);
    return () => window.clearTimeout(timer);
  }, [ready]);
  return ready && settled;
}

/** A name or figure still loading, inline in a line of text: one bar of the given size. */
export function InlineBone({ w, h }: { w: number; h: number }) {
  return <span className="skeleton skel-inline" role="status" aria-label="Loading"><Bone w={w} h={h} /></span>;
}

// One placeholder bar; a circle for an avatar, a pill for a badge
function Bone({ w = '100%', h = 12, round }: { w?: number | string; h?: number; round?: 'circle' | 'pill' | 'tile' }) {
  return <i className="bone" data-round={round} style={{ width: round === 'circle' ? h : w, height: h }} />;
}

/** What a column holds, so its skeleton cell takes the same shape and the same share of the width. */
export type SkeletonColumn = 'caret' | 'avatar' | 'icon' | 'two' | 'text' | 'badge' | 'num' | 'menu' | 'actions';

const TRACK: Record<SkeletonColumn, string> = {
  caret: '56px', menu: '72px', actions: '152px', avatar: 'minmax(0, 3fr)', icon: 'minmax(0, 3fr)', two: 'minmax(0, 3fr)', text: 'minmax(0, 2fr)',
  badge: 'minmax(0, 1.2fr)', num: 'minmax(0, 1fr)',
};
const WIDTHS = ['72%', '56%', '64%', '48%', '60%'];  // a steady rhythm of lengths down the rows
const LABELS = ['32%', '24%', '28%', '20%', '26%'];

function Lines({ row, lead }: { row: number; lead?: ReactNode }) {
  return (
    <span className="skel-lines">
      {lead}
      <span className="skel-stack"><Bone w={WIDTHS[row % 5]} /><Bone w={WIDTHS[(row + 2) % 5]} h={10} /></span>
    </span>
  );
}

function Cell({ kind, row }: { kind: SkeletonColumn; row: number }) {
  if (kind === 'caret') return <Bone w={16} h={16} />;
  if (kind === 'avatar') return <Lines row={row} lead={<Bone h={32} round="circle" />} />;
  if (kind === 'icon') return <Lines row={row} lead={<Bone w={36} h={36} round="tile" />} />;
  if (kind === 'two') return <Lines row={row} />;
  if (kind === 'badge') return <Bone w={72} h={22} round="pill" />;
  if (kind === 'num') return <Bone w={40} />;
  if (kind === 'menu') return <Bone w={28} h={28} round="tile" />;
  if (kind === 'actions') return <Bone w={88} h={32} round="tile" />;
  return <Bone w={WIDTHS[(row + 1) % 5]} />;
}

/** Rows of a table that is loading: the 48px header band, one row per line, cells shaped like the columns. */
export function TableRows({ columns, rows = 5 }: { columns: SkeletonColumn[]; rows?: number }) {
  const style = { '--skel-cols': columns.map((c) => TRACK[c]).join(' ') } as CSSProperties;
  return (
    <div className="skel-table" style={style} aria-hidden="true">
      <div className="skel-head">
        {columns.map((c, i) => <span key={i}>{!['caret', 'menu', 'actions'].includes(c) && <Bone w={c === 'num' || c === 'badge' ? 48 : 88} h={10} />}</span>)}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div className="skel-row" key={r}>{columns.map((c, i) => <span key={i}><Cell kind={c} row={r} /></span>)}</div>
      ))}
    </div>
  );
}

/** A list that is loading, as its grid card: the toolbar with the search and `filters` selects, then the table rows. */
export function TableSkeleton({ columns, rows, filters = 0, toolbar = true }: {
  columns: SkeletonColumn[]; rows?: number; filters?: number; toolbar?: boolean;
}) {
  return (
    <div className="list-box grid-card skeleton" role="status" aria-label="Loading" aria-busy="true">
      {toolbar && (
        <div className="toolbar" aria-hidden="true">
          <Bone w={260} h={36} round="tile" />
          {Array.from({ length: filters }, (_, i) => <Bone key={i} w={180} h={36} round="tile" />)}
        </div>
      )}
      <TableRows columns={columns} rows={rows} />
    </div>
  );
}

/** A settings or details section that is loading: the head, then label and value rows; `cols` for two columns. */
export function SectionSkeleton({ rows = 4, head = true, cols }: { rows?: number; head?: boolean; cols?: boolean }) {
  return (
    <section className="boxed skeleton" role="status" aria-label="Loading" aria-busy="true">
      {head && <div className="section-head" aria-hidden="true"><span className="skel-stack"><Bone w={160} h={16} /><Bone w={280} h={10} /></span></div>}
      <div className="section-body" aria-hidden="true">
        <div className="skel-facts" data-cols={cols || undefined}>
          {Array.from({ length: rows }, (_, r) => <div key={r}><Bone w={LABELS[r % 5]} /><Bone w={64} /></div>)}
        </div>
      </div>
    </section>
  );
}

/** Headline tiles that are loading: the label and its icon on top, the figure under it, as the Summary draws them. */
export function SummarySkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="skel-tiles skeleton" role="status" aria-label="Loading" aria-busy="true" style={{ '--skel-n': Math.min(count, 4) } as CSSProperties}>
      {Array.from({ length: count }, (_, i) => (
        <div className="skel-tile" key={i} aria-hidden="true">
          <span className="skel-tile-top"><Bone w={WIDTHS[i % 5]} h={12} /><Bone w={32} h={32} round="tile" /></span>
          <Bone w={72} h={30} />
        </div>
      ))}
    </div>
  );
}

/** Cards in a grid that are loading, such as plans: a title, a figure and a few lines on each. */
export function CardsSkeleton({ count = 3, height = 360 }: { count?: number; height?: number }) {
  return (
    <div className="skel-cards skeleton" role="status" aria-label="Loading" aria-busy="true">
      {Array.from({ length: count }, (_, i) => (
        <div className="skel-card" key={i} style={{ minHeight: height }} aria-hidden="true">
          <Bone w="40%" h={16} /><Bone w="30%" h={28} />
          <span className="skel-stack">{WIDTHS.map((w, j) => <Bone key={j} w={w} />)}</span>
          <Bone w="100%" h={36} round="tile" />
        </div>
      ))}
    </div>
  );
}
