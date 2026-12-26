// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A list page's headline figures as separate tiles: a label with its hint and a small icon on top, the figure under it.
// The figure keeps the text colour; only the icon tile takes a tint. A tile that counts something opens it.
import { type CSSProperties, type ReactNode, useId } from 'react';
import { Info } from '../icons';
import { Tooltip } from './kit';
import { RailIcon } from './RailIcon';

interface SummaryItem { label: string; info: string; value: ReactNode; onClick?: () => void; icon?: string }

// An icon for a figure from its label, so every page gets one without naming it; none when the label names no thing
function iconFor(label: string): string | undefined {
  const l = label.toLowerCase();
  if (/gateway/.test(l)) return 'gateways';
  if (/tenant|customer/.test(l)) return 'tenants';
  if (/organi/.test(l)) return 'organizations';
  if (/agent/.test(l)) return 'agents';
  if (/account|user|member|people/.test(l)) return 'users';
  if (/plan/.test(l)) return 'plans';
  if (/mrr|price|invoice|bill|revenue|subscri|monthly|past due|paid|\$/.test(l)) return 'billing';
  if (/search|usage|today|document/.test(l)) return 'usage';
  if (/module/.test(l)) return 'modules';
  if (/model/.test(l)) return 'models';
  if (/mail|sent/.test(l)) return 'mail';
  return undefined;
}

function Tile({ item, icon }: { item: SummaryItem; icon: string }) {
  const hint = useId();
  const open = !!item.onClick;
  const inner = (
    <>
      <div className="kpi-top">
        <div className="kpi-label">
          <span>{item.label}</span>
          {/* in a tile that opens, the hint is the button's description; elsewhere the icon carries it */}
          {open && <span id={hint} className="sr-only">{item.info}</span>}
          <Tooltip label={item.info}>
            <span tabIndex={open ? undefined : 0} role={open ? undefined : 'img'} aria-label={open ? undefined : item.info} aria-hidden={open || undefined} className="kpi-info"><Info size={14} /></span>
          </Tooltip>
        </div>
        <span aria-hidden="true" className="kpi-icon"><RailIcon name={item.icon ?? iconFor(item.label) ?? icon} size={18} /></span>
      </div>
      <div className="kpi-value">{item.value}</div>
    </>
  );
  return open
    ? <button type="button" className="kpi-tile" data-open onClick={item.onClick} aria-describedby={hint}>{inner}</button>
    : <div className="kpi-tile">{inner}</div>;
}

/** The one summary of a list page: three or four tiles; `icon` is the page's own, for a label that names no thing. */
export function Summary({ items, icon = 'overview' }: { items: SummaryItem[]; icon?: string }) {
  return (
    <section aria-label="Summary" className="kpi" style={{ '--tiles': Math.min(items.length, 4) } as CSSProperties}>
      {items.map((item) => <Tile key={item.label} item={item} icon={icon} />)}
    </section>
  );
}
