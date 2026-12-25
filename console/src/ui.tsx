// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The pages' shared pieces: the page frame, sections, the data grid card, empty and error states, dialogs and toasts.
import type { DataGrid } from '@wso2/oxygen-ui';
import {
  Alert as MuiAlert, AlertTitle as MuiAlertTitle, Box, Breadcrumbs as MuiBreadcrumbs, Button as MuiButton, Card as MuiCard, Divider,
  FormControlLabel, IconButton, InputAdornment, Link, ListingTable, Menu as MuiMenu, MenuItem, PageTitle, Paper, Popover as MuiPopover,
  Stack as MuiStack, Switch, TablePagination, TableSortLabel, TextField, Typography,
} from '@wso2/oxygen-ui';
import { type CSSProperties, Fragment, type ReactNode, isValidElement, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Columns, Copy, EyeOff, MoreVertical, Search } from './icons';
import { EmptyArt } from './ui/EmptyArt';
import { DetailsList } from './ui/FormRows';
import { ActionIcon, Button, DirtyActions, Modal, Skeleton, Stack, Text, Tooltip, useMediaQuery } from './ui/kit';
import { Navigation, routeHref } from './ui/context';
import { useCopy } from './ui/copy';
import { TableLoading } from './ui/Loading';
import { type ToastOptions, notice, updateToast } from './ui/notices';
import { stamp } from './ui/stamp';

type GridColDef = DataGrid.GridColDef;
type GridRenderCellParams = DataGrid.GridRenderCellParams;
type GridValidRowModel = DataGrid.GridValidRowModel;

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
const loading = (text: string, height: number, width: number) => text || <Skeleton component="span" display="inline-block" height={height} width={width} />;

function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  const go = useContext(Navigation);
  return (
    <MuiBreadcrumbs aria-label="Breadcrumb" className="crumbs" sx={{ mb: 1 }}>
      {crumbs.map((c, i) => (i < crumbs.length - 1 && c.to
        ? <Link key={i} underline="hover" color="text.secondary" href={routeHref(...c.to)} onClick={(e) => { e.preventDefault(); go(...c.to!); }}>{loading(c.label, 10, 80)}</Link>
        : <Typography key={i} variant="body2" color="text.primary" aria-current="page" sx={{ fontSize: 'inherit' }}>{loading(c.label, 10, 80)}</Typography>))}
    </MuiBreadcrumbs>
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
    <Box className="page">
      {props.crumbs && <Breadcrumbs crumbs={props.crumbs} />}
      <PageTitle>
        <PageTitle.Header>{props.title || loading(props.title, 26, 220)}</PageTitle.Header>
        {props.description && <PageTitle.SubHeader component="div">{props.description}</PageTitle.SubHeader>}
        {(props.actions || edit) && (
          <PageTitle.Actions>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>{props.actions}{edit}</Box>
          </PageTitle.Actions>
        )}
      </PageTitle>
      {props.lead && <div className="page-lead">{props.lead}</div>}
      {props.tabs && <div className="page-tabs">{props.tabs}</div>}
      <Stack gap={24}>{props.children}</Stack>
    </Box>
  );
}

/** A section as a settings card: the title and its line in a padded head, actions on the right, the body below. */
export function Section({ title, description, actions, children }: {
  title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode;
}) {
  return (
    <Paper component="section" className="boxed">
      {(title || actions) && (
        <div className="section-head">
          <div style={{ flex: '1 1 260px', minWidth: 0 }}>
            {title && <Typography variant="h5" component="h2">{title}</Typography>}
            {description && <Typography variant="body2" component="p" sx={{ mt: 0.5, color: 'text.secondary' }}>{description}</Typography>}
          </div>
          {actions && <div className="section-actions">{actions}</div>}
        </div>
      )}
      <div className="section-body">{children}</div>
    </Paper>
  );
}

// Headline figures of a list page, as tiles (see ui/Summary.tsx)
export { Summary } from './ui/Summary';

/** Facts as a details list: the label on the left in muted type, the value on the right, a hairline between rows. */
export function Facts({ items, cols }: { items: [string, ReactNode][]; cols?: boolean }) {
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

/** An empty list: its picture in an outlined card, a 2 to 3 word title, one short line, one action. */
export function EmptyBlock({ art, title, description, action }: EmptyState) {
  return (
    <MuiCard variant="outlined" className="empty-card">
      <MuiStack spacing={2} sx={{ alignItems: 'center', textAlign: 'center', py: 5, px: 3 }}>
        <EmptyArt art={art} />
        <Typography variant="h5" component="h3">{title}</Typography>
        {description && <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 420 }}>{description}</Typography>}
        {action}
      </MuiStack>
    </MuiCard>
  );
}

export function ErrorBlock({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <MuiAlert severity="error" action={onRetry ? <MuiButton size="small" color="inherit" onClick={onRetry}>Try again</MuiButton> : undefined}>
      <MuiAlertTitle>Something went wrong</MuiAlertTitle>
      {error}
    </MuiAlert>
  );
}

interface ListState { loading: boolean; error?: string; count: number; filtered: number }

/** A list as the data grid card: the search, filters and actions in its toolbar, the grid under it, one frame round both. */
export function ListShell(props: {
  state: ListState; search?: string; onSearch?: (value: string) => void; placeholder?: string; empty: EmptyState;
  toolbar?: ReactNode; actions?: ReactNode; children: ReactNode; onClear?: () => void;
}) {
  const { loading, error, count, filtered } = props.state;
  let body = props.children;
  if (error) body = <ErrorBlock error={error} />;
  else if (loading) body = <TableLoading />;
  else if (count === 0) return <EmptyBlock {...props.empty} />;
  else if (filtered === 0) {
    const clear = () => { props.onSearch?.(''); props.onClear?.(); };
    body = <EmptyBlock art="noMatches" title="No matches" description="Try another search or filter."
      action={<MuiButton variant="outlined" onClick={clear}>Clear filters</MuiButton>} />;
  }
  const inner = error || loading || filtered === 0;
  return (
    <div className="list-box grid-card">
      {(props.onSearch || props.toolbar || props.actions) && (
        <div className="toolbar">
          {props.onSearch && (
            <TextField size="small" placeholder={props.placeholder} value={props.search} className="search-field kit-dense"
              onChange={(e) => props.onSearch?.(e.currentTarget.value)}
              slotProps={{ htmlInput: { 'aria-label': props.placeholder }, input: { startAdornment: <InputAdornment position="start"><Search size={16} /></InputAdornment> } }} />
          )}
          {props.toolbar}
          {props.actions && <div className="toolbar-actions">{props.actions}</div>}
        </div>
      )}
      {inner ? <div className="grid-card-body">{body}</div> : body}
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

// Hidden columns per table, kept in this browser under the table's label
const columnsKey = (label: string) => `contextgw-cp-columns:${label}`;
function useHiddenColumns(label: string): [string[], (next: string[]) => void] {
  const [hidden, setHidden] = useState<string[]>(() => {
    try { const v = JSON.parse(window.localStorage.getItem(columnsKey(label)) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
  });
  const save = (next: string[]) => {
    setHidden(next);
    try { if (next.length) window.localStorage.setItem(columnsKey(label), JSON.stringify(next)); else window.localStorage.removeItem(columnsKey(label)); } catch { /* storage off */ }
  };
  return [hidden, save];
}
const isControl = (c: { key: string }) => c.key === 'open' || c.key === 'actions';
const titleText = (c: { key: string; title: ReactNode }) => (typeof c.title === 'string' ? c.title : c.key);
const blank = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
const MENU_PAPER = { sx: { minWidth: 200, borderRadius: '12px', mt: 0.5, bgcolor: 'var(--surface-card-raised)', backgroundImage: 'none',
  border: '1px solid var(--c-divider)', boxShadow: '0 12px 32px rgb(0 0 0 / 14%)', '& .MuiMenuItem-root': { minHeight: 40, gap: 1.5, fontSize: '0.875rem' } } };
const GRID_TEXT = {
  columnMenuSortAsc: 'Sort ascending', columnMenuSortDesc: 'Sort descending', columnMenuUnsort: 'Unsort', columnMenuHideColumn: 'Hide column',
  columnMenuManageColumns: 'Manage columns', columnMenuLabel: 'Column options', columnsManagementShowHideAllText: 'Show/hide all',
  columnsManagementReset: 'Reset', columnsManagementSearchTitle: 'Search columns', columnsManagementNoColumns: 'No columns',
};
const GRID_ICONS = {
  columnMenuIcon: () => <MoreVertical size={18} />, columnMenuSortAscendingIcon: () => <ArrowUp size={16} />, columnMenuSortDescendingIcon: () => <ArrowDown size={16} />,
  columnMenuHideIcon: () => <EyeOff size={16} />, columnMenuManageColumnsIcon: () => <Columns size={16} />,
};

// A header cell's menu in the expandable table, the same items as the data grid's column menu
function HeaderMenu({ title, sortable, hideable, onSort, onHide, onManage }: {
  title: string; sortable: boolean; hideable: boolean; onSort: (d: Direction) => void; onHide: () => void; onManage: (anchor: HTMLElement) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => setAnchor(null);
  return (
    <>
      <IconButton ref={button} size="small" className="head-menu" aria-label={`Column options for ${title}`} aria-haspopup="menu" aria-expanded={!!anchor}
        onClick={(e) => { e.stopPropagation(); setAnchor(e.currentTarget); }}>
        <MoreVertical size={16} />
      </IconButton>
      <MuiMenu open={!!anchor} anchorEl={anchor} onClose={close} slotProps={{ paper: MENU_PAPER }}>
        {sortable && <MenuItem onClick={() => { close(); onSort('asc'); }}><ArrowUp size={16} />Sort ascending</MenuItem>}
        {sortable && <MenuItem onClick={() => { close(); onSort('desc'); }}><ArrowDown size={16} />Sort descending</MenuItem>}
        {sortable && <Divider />}
        {hideable && <MenuItem onClick={() => { close(); onHide(); }}><EyeOff size={16} />Hide column</MenuItem>}
        <MenuItem onClick={() => { close(); if (button.current) onManage(button.current); }}><Columns size={16} />Manage columns</MenuItem>
      </MuiMenu>
    </>
  );
}

// The columns panel of the expandable table: a switch per column, Show all, Hide all and Reset columns
function ColumnsPanel<T>({ anchor, onClose, columns, fixed, hidden, onChange }: {
  anchor: HTMLElement | null; onClose: () => void; columns: Column<T>[]; fixed: Set<string>; hidden: string[]; onChange: (next: string[]) => void;
}) {
  const optional = columns.filter((c) => !isControl(c));
  const free = optional.filter((c) => !fixed.has(c.key)).map((c) => c.key);
  return (
    <MuiPopover open={!!anchor} anchorEl={anchor} onClose={onClose} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      slotProps={{ paper: { sx: { ...MENU_PAPER.sx, p: 1, minWidth: 240 }, role: 'dialog', 'aria-label': 'Manage columns' } as object }}>
      <MuiStack sx={{ py: 0.5 }}>
        {optional.map((c) => (
          <FormControlLabel key={c.key} sx={{ mx: 0, px: 1, minHeight: 40 }} label={titleText(c)}
            control={<Switch checked={!hidden.includes(c.key)} disabled={fixed.has(c.key)}
              onChange={(e) => onChange(e.target.checked ? hidden.filter((k) => k !== c.key) : [...hidden, c.key])} />} />
        ))}
      </MuiStack>
      <Divider />
      <MuiStack direction="row" sx={{ gap: 0.5, pt: 1, flexWrap: 'wrap' }}>
        <MuiButton size="small" onClick={() => onChange([])}>Show all</MuiButton>
        <MuiButton size="small" onClick={() => onChange(free)}>Hide all</MuiButton>
        <MuiButton size="small" onClick={() => onChange([])} sx={{ ml: 'auto' }}>Reset columns</MuiButton>
      </MuiStack>
    </MuiPopover>
  );
}

const sortTo = <T,>(listing: Listing<T>, field: string, dir: Direction) => {
  if (field === listing.column && dir === listing.direction) return;
  listing.toggleSort(field);
  if (field !== listing.column && dir === 'desc') listing.toggleSort(field);
};

// The text a cell would show, read from its element tree: how wide a column needs to be comes from the longest of these
function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children);
  return '';
}

// A column's share of the width and its smallest width, from the longest text in it and its header
function sizeOf<T>(c: Column<T>, rows: T[]): { flex: number; minWidth: number } {
  const texts = rows.slice(0, 60).map((r) => textOf(c.render(r)));
  const header = typeof c.title === 'string' ? c.title.length + 4 : 8;
  // A cell with no readable text (a component of its own) gets a middling share
  const longest = Math.max(header, ...texts.map((s) => (s.trim() ? s.length * (/^[A-Z0-9 ,.:-]+$/.test(s.trim()) ? 1.15 : 1) : 18)));
  const chars = Math.min(Math.max(longest, 6), 44);
  return { flex: chars, minWidth: Math.min(Math.max(Math.min(chars, 26) * 7.5 + 36, 110), 200) };
}

/**
 * A table: the data grid in its card, one header style, a column menu (sort, hide column, manage columns) and a rows per
 * page footer past ten rows. `expanded` opens a row in place, drawn with the same header and menus.
 */
export function DataTable<T>({ columns: given, rows, rowKey, onRowClick, listing, label, expanded }: {
  columns: Column<T>[]; rows: T[]; rowKey: (row: T) => string; onRowClick?: (row: T) => void; listing?: Listing<T>;
  label: string; expanded?: (row: T) => ReactNode | null;
}) {
  const [hiddenRaw, setHidden] = useHiddenColumns(label);
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const every = listing ? listing.filtered : rows;
  const all = given.filter((c) => !c.value || every.some((r) => !blank(c.value!(r))));  // a column empty on every row is left out
  const first = all.find((c) => !isControl(c))?.key;
  const fixed = new Set(all.filter((c) => isControl(c) || c.key === first).map((c) => c.key));
  const hidden = hiddenRaw.filter((k) => !fixed.has(k));
  const shown = listing ? listing.rows : rows;
  const total = every.length;
  const column = listing?.column;
  const direction = listing?.direction;
  const sortable = all.some((c) => c.key === column && c.sortable);
  const sortModel = sortable && column && direction ? [{ field: column, sort: direction }] : [];
  const page = listing?.page ?? 1;
  const pageSize = listing?.pageSize ?? 100;  // a table without paging shows every row
  const pageModel = { page: page - 1, pageSize };
  if (expanded) {
    const cols = all.filter((c) => !hidden.includes(c.key));
    return (
      <ListingTable.Provider variant="table">
        <ListingTable.Container className="table-wrap expand-table">
          <ListingTable aria-label={label}>
            <ListingTable.Head>
              <ListingTable.Row>
                {cols.map((c) => {
                  const active = listing?.column === c.key;
                  const canSort = !!(c.sortable && listing);
                  return (
                    <ListingTable.Cell key={c.key} style={{ width: c.width }} sortDirection={active ? listing!.direction : false}>
                      <span className="head-cell">
                        {canSort ? (
                          <TableSortLabel active={active} direction={active ? listing!.direction : 'asc'} onClick={() => listing!.toggleSort(c.key)}>{c.title}</TableSortLabel>
                        ) : c.title}
                        {!isControl(c) && (
                          <HeaderMenu title={titleText(c)} sortable={canSort} hideable={!fixed.has(c.key)}
                            onSort={(d) => listing && sortTo(listing, c.key, d)} onHide={() => setHidden([...hidden, c.key])} onManage={setPanel} />
                        )}
                      </span>
                    </ListingTable.Cell>
                  );
                })}
              </ListingTable.Row>
            </ListingTable.Head>
            <ListingTable.Body>
              {shown.map((row) => {
                const below = expanded(row);
                return (
                  <Fragment key={rowKey(row)}>
                    <ListingTable.Row hover={!!onRowClick} data-clickable={onRowClick ? true : undefined} data-open={below ? true : undefined}
                      tabIndex={onRowClick ? 0 : undefined} onClick={onRowClick ? () => onRowClick(row) : undefined}
                      onKeyDown={onRowClick ? (e) => {
                        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onRowClick(row); }
                      } : undefined}>
                      {cols.map((c) => <ListingTable.Cell key={c.key}>{c.render(row)}</ListingTable.Cell>)}
                    </ListingTable.Row>
                    {below && <ListingTable.Row className="row-expanded"><ListingTable.Cell colSpan={cols.length}><div role="region" aria-label="Details">{below}</div></ListingTable.Cell></ListingTable.Row>}
                  </Fragment>
                );
              })}
            </ListingTable.Body>
          </ListingTable>
        </ListingTable.Container>
        {listing && total > 10 && (
          <TablePagination component="div" className="table-foot" count={total} page={listing.page - 1} rowsPerPage={listing.pageSize}
            rowsPerPageOptions={[10, 25, 50]} onPageChange={(_, p) => listing.setPage(p + 1)}
            onRowsPerPageChange={(e) => listing.setPageSize(Number(e.target.value))}
            labelDisplayedRows={({ from, to, count }) => `${from}–${to} of ${count}`} />
        )}
        <ColumnsPanel anchor={panel} onClose={() => setPanel(null)} columns={all} fixed={fixed} hidden={hidden} onChange={setHidden} />
      </ListingTable.Provider>
    );
  }
  const grid: GridColDef[] = all.map((c) => ({
    field: c.key, headerName: typeof c.title === 'string' ? c.title : '', renderHeader: typeof c.title === 'string' ? undefined : () => c.title,
    sortable: !!(c.sortable && listing), align: 'left', headerAlign: 'left', disableColumnMenu: isControl(c), hideable: !fixed.has(c.key),
    ...(typeof c.width === 'number' ? { width: c.width } : sizeOf(c, shown)),
    renderCell: (p: GridRenderCellParams) => c.render(p.row as T),
    valueGetter: () => null,
  }));
  const visibility = Object.fromEntries(hidden.map((k) => [k, false]));
  return (
    <ListingTable.Provider variant="data-grid">
      <ListingTable.Container disablePaper className="table-wrap data-grid">
        <ListingTable.DataGrid aria-label={label} rows={shown as GridValidRowModel[]} columns={grid} getRowId={(r) => rowKey(r as T)}
          onRowClick={onRowClick ? (p) => onRowClick(p.row as T) : undefined}
          onCellKeyDown={onRowClick ? (p, e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onRowClick(p.row as T); } : undefined}
          getRowHeight={() => 'auto'} getRowSpacing={() => ({ top: 0, bottom: 0 })} columnHeaderHeight={48} autoHeight disableRowSelectionOnClick disableColumnFilter
          localeText={GRID_TEXT} slots={GRID_ICONS}
          columnVisibilityModel={visibility}
          onColumnVisibilityModelChange={(m) => setHidden(Object.entries(m).filter(([, v]) => v === false).map(([k]) => k))}
          sortingMode="server" sortModel={sortModel}
          onSortModelChange={(m) => { const f = m[0]; if (listing && f?.sort) sortTo(listing, f.field, f.sort); }}
          paginationMode="server" rowCount={total} hideFooter={!listing || total <= 10} sortingOrder={['asc', 'desc']} pageSizeOptions={[10, 25, 50, 100]}
          paginationModel={pageModel}
          onPaginationModelChange={(m) => {
            if (!listing) return;
            if (m.pageSize !== listing.pageSize) listing.setPageSize(m.pageSize);
            else if (m.page + 1 !== listing.page) listing.setPage(m.page + 1);
          }}
          slotProps={{ columnMenu: { className: 'grid-col-menu' }, basePopper: { className: 'grid-popper' },
            columnsManagement: { getTogglableColumns: (cols: GridColDef[]) => cols.filter((c) => !isControl({ key: c.field })).map((c) => c.field) } } as object}
          sx={{ '& .MuiDataGrid-row': { cursor: onRowClick ? 'pointer' : 'default' }, '& .MuiDataGrid-cell': { py: 1.25, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'flex-start' },
            '& .MuiDataGrid-cell--textRight': { alignItems: 'flex-end' } }} />
      </ListingTable.Container>
    </ListingTable.Provider>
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
    settle({ kind: 'error', text: (e as Error).message });
  }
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
  error?: string; size?: 'sm' | 'md' | 'lg'; footer: ReactNode; children?: ReactNode;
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
        {props.error && <p className="dialog-error" role="alert">{props.error}</p>}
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
  const [error, setError] = useState('');
  useEffect(() => { setError(''); }, [state]);
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      await shown?.run();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog opened={!!state} onClose={onClose} busy={busy} error={error} icon={shown?.icon} title={shown?.title}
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

