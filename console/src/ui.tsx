// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The pages' shared pieces: the page frame, sections, the data grid card, empty and error states, dialogs and toasts.
import { Banner, Breadcrumbs as KumoBreadcrumbs, LayerCard, Surface, Empty as KumoEmpty, Pagination, Table, Text as KumoText } from '@cloudflare/kumo';
import {
  type CSSProperties, Fragment, type ReactNode, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import { Check, Copy, Search } from './icons';
import { emptyIcon } from './ui/EmptyArt';
import { DetailsList } from './ui/FormRows';
import { ActionIcon, Button, DirtyActions, Modal, Stack, Text, TextInput, Tooltip, useMediaQuery } from './ui/kit';
import { Navigation, routeHref } from './ui/context';
import { useCopy } from './ui/copy';
import { InlineBone, type SkeletonColumn, TableRows } from './ui/Loading';
import { type ToastOptions, notice, updateToast } from './ui/notices';
import { stamp } from './ui/stamp';
import { ERRORS, type Problem, describe } from './errors';

export const useGo = () => useContext(Navigation);

// The product's one name, in the tab and on the landing pages
const PRODUCT = 'Context Gateway Control';
const LANDING = ['Overview', 'Sign in', 'Account'];

function useTitle(title: string) {
  useEffect(() => {
    if (!title) return;  // still loading: keep the tab's title until the real name arrives
    // The landing pages carry the product name; every other tab carries only its page
    document.title = LANDING.includes(title) ? PRODUCT : title;
  }, [title]);
}

// An empty label or title is a name still loading: a placeholder holds its place, so a raw id never shows before it
interface Crumb { label: string; to?: [string, string?] }
const loading = (text: string, height: number, width: number) => text || <InlineBone w={width} h={height} />;

function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  const go = useContext(Navigation);
  return (
    <div className="crumbs" onClick={(e) => {
      const a = (e.target as HTMLElement).closest('a');
      const hit = a && crumbs.find((c) => c.to && a.getAttribute('href') === routeHref(...c.to));
      if (hit?.to && !(e.metaKey || e.ctrlKey || e.shiftKey)) { e.preventDefault(); go(...hit.to); }
    }}>
    <KumoBreadcrumbs>
      {crumbs.map((c, i) => {
        const last = i === crumbs.length - 1;
        return (
          <Fragment key={i}>
            {i > 0 && <KumoBreadcrumbs.Separator />}
            {!last && c.to
              ? <KumoBreadcrumbs.Link href={routeHref(...c.to)}>{loading(c.label, 10, 80)}</KumoBreadcrumbs.Link>
              : <KumoBreadcrumbs.Current>{loading(c.label, 10, 80)}</KumoBreadcrumbs.Current>}
          </Fragment>
        );
      })}
    </KumoBreadcrumbs>
    </div>
  );
}

/**
 * A page: breadcrumbs, the title over a short line, actions on the right; `lead` sits above the tabs and stays on every tab.
 * An edit page passes `onSave` (and `dirty`, `onDiscard`, `saving`, `saveReady`): Discard and Save sit in the header actions.
 */
export function Page(props: {
  title: string; description?: ReactNode; actions?: ReactNode; crumbs?: Crumb[]; tabs?: ReactNode; lead?: ReactNode; children: ReactNode;
  dirty?: boolean; onSave?: () => void; onDiscard?: () => void; saving?: boolean; saveReady?: boolean; saveLabel?: string; create?: boolean;
}) {
  useTitle(props.title);
  const edit = props.onSave && (
    <DirtyActions dirty={props.dirty} saving={props.saving} ready={props.saveReady ?? true} onSave={props.onSave} onDiscard={props.onDiscard}
      saveLabel={props.saveLabel} create={props.create} discardLabel={props.create ? 'Cancel' : 'Discard'} />
  );
  return (
    <div className="page">
      {props.crumbs && <Breadcrumbs crumbs={props.crumbs} />}
      <div className="page-head">
        <div>
          <KumoText as="h1" variant="heading1">{props.title || loading(props.title, 26, 220)}</KumoText>
          {props.description && <div className="mt-1"><KumoText variant="secondary" size="base">{props.description}</KumoText></div>}
        </div>
        {(props.actions || edit) && <div className="page-actions">{props.actions}{edit}</div>}
      </div>
      {props.lead && <div className="page-lead">{props.lead}</div>}
      {props.tabs && <div className="page-tabs">{props.tabs}</div>}
      <Stack gap={24}>{props.children}</Stack>
    </div>
  );
}

/** A section as a settings card, Kumo's LayerCard: the title and its line in the header band, actions on the right, the body below. */
export function Section({ title, description, actions, children }: {
  title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode;
}) {
  return (
    <LayerCard className="min-w-0">
      {(title || actions) && (
        <LayerCard.Secondary className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1 basis-64">
            {title && <KumoText as="h2" variant="heading3">{title}</KumoText>}
            {description && <div className="mt-0.5"><KumoText variant="secondary" size="sm">{description}</KumoText></div>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </LayerCard.Secondary>
      )}
      <LayerCard.Primary className="flex min-w-0 flex-col gap-4 [&_[data-table]]:ring-0! [&_[data-table]]:border-0! [&_[data-table]]:shadow-none! [&_[data-table]]:bg-transparent!">{children}</LayerCard.Primary>
    </LayerCard>
  );
}

// Headline figures of a list page, as tiles (see ui/Summary.tsx)
export { Summary } from './ui/Summary';

/** Facts as a details list: the label on the left in muted type, the value on the right, a hairline between rows. */
export function Facts({ items, cols }: { items: [ReactNode, ReactNode][]; cols?: boolean }) {
  return <DetailsList items={items} cols={cols} />;
}

// A moment as 2026-12-24 14:31:08 in local time, the audit log's format; the UTC instant sits in the tooltip
export function Stamp({ iso }: { iso?: string | null }) {
  if (!iso || Number.isNaN(new Date(iso).getTime())) return <span className="muted">—</span>;
  const utc = new Date(iso).toISOString();
  return (
    <Tooltip label={`${utc.slice(0, 19).replace('T', ' ')} UTC`}>
      <time dateTime={utc} className="tabular" style={{ whiteSpace: 'nowrap' }}>{stamp(iso, 'local')}</time>
    </Tooltip>
  );
}

function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, copy] = useCopy();
  return (
    <Tooltip label={copied ? 'Copied' : label}>
      <ActionIcon aria-label={label} onClick={() => copy(value)}>{copied ? <Check size={18} /> : <Copy size={18} />}</ActionIcon>
    </Tooltip>
  );
}

export function CodeBlock({ code, style }: { code: string; style?: CSSProperties }) {
  return (
    <div className="code-wrap" style={style}>
      <pre className="code">{code}</pre>
      <span className="code-copy"><CopyButton value={code} /></span>
    </div>
  );
}

interface EmptyState { art?: string; title: string; description?: ReactNode; action?: ReactNode }

/** An empty list, Kumo's Empty: its icon, a 2 to 3 word title, one short line, one action. */
export function EmptyBlock({ art, title, description, action }: EmptyState) {
  const Glyph = emptyIcon(art);
  return (
    <KumoEmpty className="empty-card" icon={<Glyph size={32} weight="regular" />} title={title}
      description={typeof description === 'string' ? description : undefined}
      contents={<>{description && typeof description !== 'string' && <KumoText variant="secondary" size="sm">{description}</KumoText>}{action}</>} />
  );
}

/** An error in place of what did not load: a 2 to 4 word title, one sentence, a Retry when it can help, the request ID muted. */
export function ErrorBlock({ error, title, onRetry }: { error: Problem | string; title?: string; onRetry?: () => void }) {
  const p: Problem = typeof error === 'string' ? { ...ERRORS.unknown, text: error } : error;
  const retry = onRetry && p.retry;
  return (
    <Banner variant="error" className="error-block" title={title ?? p.title}
      description={<>{p.text}{p.requestId && <span className="error-id">Request ID <span className="mono">{p.requestId}</span></span>}</>}
      action={retry ? <Button size="xs" variant="default" onClick={onRetry}>Retry</Button> : undefined} />
  );
}

interface ListState { loading: boolean; error?: Problem | string; count: number; filtered: number; onRetry?: () => void }

/** A list as the data grid card: the search, filters and actions in its toolbar, the grid under it, one frame round both. */
export function ListShell(props: {
  state: ListState; search?: string; onSearch?: (value: string) => void; placeholder?: string; empty: EmptyState;
  toolbar?: ReactNode; actions?: ReactNode; children: ReactNode; onClear?: () => void; skeleton?: SkeletonColumn[];
  /** A picker that scopes the whole list, such as a gateway: it sits before the search, as on the gateway console. */
  before?: ReactNode;
}) {
  const { loading, error, count, filtered, onRetry } = props.state;
  let body = props.children;
  if (error) body = <ErrorBlock error={error} onRetry={onRetry} />;
  else if (loading) body = <div className="skeleton" role="status" aria-label="Loading"><TableRows columns={props.skeleton ?? ['two', 'text', 'text', 'badge']} /></div>;
  else if (count === 0) return <EmptyBlock {...props.empty} />;
  else if (filtered === 0) {
    const clear = () => { props.onSearch?.(''); props.onClear?.(); };
    body = <EmptyBlock art="noMatches" title="No matches" description="Try another search or filter."
      action={<Button variant="default" onClick={clear}>Clear Filters</Button>} />;
  }
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {(props.onSearch || props.toolbar || props.actions) && (
        <div className="flex flex-wrap items-center gap-2">
          {props.before}
          {props.onSearch && (
            <TextInput placeholder={props.placeholder} value={props.search} className="w-full max-w-80" aria-label={props.placeholder}
              leftSection={<Search size={16} />} onChange={(e: { currentTarget: { value: string } }) => props.onSearch?.(e.currentTarget.value)} />
          )}
          {props.toolbar}
          {props.actions && <div className="flex flex-wrap items-center gap-2">{props.actions}</div>}
        </div>
      )}
      {body}
    </div>
  );
}

type Key = string | number;
type Direction = 'asc' | 'desc';

export function useListing<T>(items: T[], options: {
  search: (item: T) => (string | null | undefined)[];
  sorts: Record<string, (item: T) => Key>;
  sort: [string, Direction];
  pageSize?: number;
}) {
  const [search, setSearchValue] = useState('');
  const [[column, direction], setSort] = useState(options.sort);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(options.pageSize ?? 10);
  const filtered = useMemo(() => {
    const found = items.filter((item) => matches(search, ...options.search(item)));
    const key = options.sorts[column];
    const order = direction === 'asc' ? 1 : -1;
    return key ? [...found].sort((a, b) => (key(a) < key(b) ? -order : key(a) > key(b) ? order : 0)) : found;
  }, [items, search, column, direction, options]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages);
  return {
    search, filtered, column, direction, page: current, pages, pageSize,
    rows: filtered.slice((current - 1) * pageSize, current * pageSize),
    setSearch: (value: string) => { setSearchValue(value); setPage(1); },
    setPage,
    setPageSize: (size: number) => { setPageSize(size); setPage(1); },
    toggleSort: (key: string) => setSort(([c, d]) => [key, c === key && d === 'asc' ? 'desc' : 'asc']),
  };
}
export type Listing<T> = ReturnType<typeof useListing<T>>;

export interface Column<T> {
  key: string; title: ReactNode; render: (row: T) => ReactNode; sortable?: boolean; width?: number | string;
  /** The cell's plain value: a column whose every row has none is hidden. */
  value?: (row: T) => unknown;
}

// The caret and the actions are narrow: they take what their buttons need and the rest goes to the data
const controlWidth = (c: { key: string }) => (c.key === 'open' ? 56 : c.key === 'actions' ? 152 : undefined);
const blank = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);

/**
 * A table, Kumo's: one header style, sortable column heads and a rows per page footer past ten rows. `expanded` opens a
 * row in place under it.
 */
export function DataTable<T>({ columns: given, rows, rowKey, onRowClick, listing, label, expanded }: {
  columns: Column<T>[]; rows: T[]; rowKey: (row: T) => string; onRowClick?: (row: T) => void; listing?: Listing<T>;
  label: string; expanded?: (row: T) => ReactNode | null;
}) {
  const every = listing ? listing.filtered : rows;
  const cols = given.filter((c) => !c.value || every.some((r) => !blank(c.value!(r))));  // a column empty on every row is left out
  const shown = listing ? listing.rows : rows;
  const total = every.length;
  const open = (row: T) => (e: { target: EventTarget; currentTarget: EventTarget; key: string; preventDefault: () => void }) => {
    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onRowClick?.(row); }
  };
  return (
    <Surface data-table className="min-w-0 overflow-hidden rounded-xl">
      <div className="overflow-x-auto">
        <Table layout="auto" aria-label={label}>
          <Table.Header>
            <Table.Row>
              {cols.map((c) => {
                const active = listing?.column === c.key;
                const canSort = !!(c.sortable && listing);
                return (
                  <Table.Head key={c.key} style={{ width: controlWidth(c) ?? c.width }} aria-sort={active ? (listing!.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
                    {canSort ? (
                      <button type="button" className={`inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 font-[inherit] ${active ? "text-kumo-default" : "text-inherit"}`} onClick={() => listing!.toggleSort(c.key)}>
                        {c.title}
                        <span aria-hidden="true" className="inline-block w-[1ch]">{active ? (listing!.direction === 'asc' ? '↑' : '↓') : ''}</span>
                      </button>
                    ) : c.title}
                  </Table.Head>
                );
              })}
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {shown.map((row) => {
              const below = expanded?.(row) ?? null;
              return (
                <Fragment key={rowKey(row)}>
                  <Table.Row className={onRowClick ? "cursor-pointer hover:bg-kumo-tint" : undefined} tabIndex={onRowClick ? 0 : undefined}
                    onClick={onRowClick ? () => onRowClick(row) : undefined} onKeyDown={onRowClick ? open(row) : undefined}>
                    {cols.map((c) => <Table.Cell key={c.key}>{c.render(row)}</Table.Cell>)}
                  </Table.Row>
                  {below && <Table.Row className="row-expanded"><Table.Cell colSpan={cols.length}><div role="region" aria-label="Details">{below}</div></Table.Cell></Table.Row>}
                </Fragment>
              );
            })}
          </Table.Body>
        </Table>
      </div>
      {listing && total > 10 && (
        <div className="border-t border-kumo-hairline px-4 py-3">
          <Pagination page={listing.page} setPage={listing.setPage} perPage={listing.pageSize} totalCount={total}>
            <Pagination.Info />
            <Pagination.PageSize options={[10, 25, 50]} value={listing.pageSize} onChange={(n: number) => listing.setPageSize(n)} />
            <Pagination.Controls />
          </Pagination>
        </div>
      )}
    </Surface>
  );
}

const matches = (search: string, ...fields: (string | null | undefined)[]) =>
  !search.trim() || fields.some((f) => f?.toLowerCase().includes(search.trim().toLowerCase()));

/** The console's one message for the result of an action: a toast. */
export const toast = (kind: 'success' | 'error' | 'warning' | 'info', text: string, title?: string) => { notice({ kind, text, title }); };

/** Run an action and say how it went. A button shows its own spinner; a switch passes loadingText for a toast when slow. */
export async function notify<T>(work: Promise<T>, success: string, loadingText?: string): Promise<T | undefined> {
  let pending: string | undefined;
  const slow = loadingText === undefined ? undefined
    : window.setTimeout(() => { pending = notice({ kind: 'loading', text: loadingText }); }, 700);
  const settle = (o: ToastOptions) => { window.clearTimeout(slow); if (pending) updateToast(pending, o); else notice(o); };
  try {
    const result = await work;
    settle({ kind: 'success', text: success });
    return result;
  } catch (e) {
    settle(errorToast(e));
  }
}

/** The toast for a failed action: the title, then the sentence with the request ID after it when there is one. */
export function errorToast(e: unknown): ToastOptions {
  const p = describe(e);
  return { kind: 'error', title: p.title, text: p.requestId ? `${p.text} Request ID ${p.requestId}.` : p.text };
}

/** A button whose action takes a while: its spinner sits inside it until the action ends. */
export function ActionButton({ onClick, ...props }: { onClick: () => Promise<unknown>; children: ReactNode; [key: string]: unknown }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try { await onClick(); } finally { setBusy(false); }
  };
  return <Button {...props} loading={busy || !!props.loading} onClick={() => void run()} />;
}

/** The saving state of an edit page: `save` runs the request with a toast and keeps `saving` true meanwhile. */
export function useSaving(): [boolean, <T>(work: () => Promise<T>, success: string) => Promise<T | undefined>] {
  const [saving, setSaving] = useState(false);
  const save = async <T,>(work: () => Promise<T>, success: string) => {
    setSaving(true);
    try { return await notify(work(), success); } finally { setSaving(false); }
  };
  return [saving, save];
}

export interface ConfirmState {
  title: string; body: ReactNode; label: string; danger?: boolean;
  /** Rejecting shows the message in the dialog, with a Retry; resolving closes it. */
  run: () => void | Promise<unknown>;
  icon?: ReactNode; subtitle?: string; details?: [string, ReactNode][];
}

/** The console's one dialog, for confirmations and one-time secrets; it cannot be closed while it works. */
export function Dialog(props: {
  opened: boolean; onClose: () => void; title?: ReactNode; subtitle?: ReactNode; icon?: ReactNode; busy?: boolean;
  error?: Problem | string; size?: 'sm' | 'md' | 'lg'; footer: ReactNode; children?: ReactNode;
}) {
  const locked = !!props.busy;
  const phone = useMediaQuery('(max-width: 599.95px)');
  return (
    <Modal opened={props.opened} fullScreen={phone} onClose={props.onClose} size={props.size ?? 'md'} withCloseButton={!locked}
      closeOnClickOutside={!locked} closeOnEscape={!locked}
      title={(
        <span className="dialog-head">
          {props.icon}
          <span><b>{props.title}</b>{props.subtitle && <small>{props.subtitle}</small>}</span>
        </span>
      )}>
      <Stack gap="md" aria-busy={locked}>
        {props.children}
        {props.error && <div role="alert"><ErrorBlock error={props.error} /></div>}
      </Stack>
      <div className="dialog-foot">{props.footer}</div>
    </Modal>
  );
}

export function Confirm({ state, onClose }: { state: ConfirmState | null; onClose: () => void }) {
  const last = useRef(state);
  if (state) last.current = state;  // kept while the dialog fades out
  const shown = state ?? last.current;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Problem | null>(null);
  useEffect(() => { setError(null); }, [state]);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await shown?.run();
      onClose();
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog opened={!!state} onClose={onClose} busy={busy} error={error ?? undefined} icon={shown?.icon} title={shown?.title}
      subtitle={shown?.subtitle} footer={(
        <>
          <Button variant="default" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button color={shown?.danger ? 'red' : undefined} loading={busy} onClick={go}>{error ? 'Retry' : shown?.label}</Button>
        </>
      )}>
      <Text size="sm" c="dimmed">{shown?.body}</Text>
      {shown?.details && <DetailsList items={shown.details} />}
    </Dialog>
  );
}

