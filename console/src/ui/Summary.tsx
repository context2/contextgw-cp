// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A list page's headline figures as separate tiles: a label with its hint and a small icon on top, the figure under it.
// The figure keeps the text colour; only the icon tile takes a tint. A tile that counts something opens it.
import { Box, Card, CardActionArea, Tooltip, Typography } from '@wso2/oxygen-ui';
import { type ReactNode, useId } from 'react';
import { Info } from '../icons';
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
    <Box sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 1.5, height: '100%', boxSizing: 'border-box' }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75, fontSize: '0.8125rem', color: 'text.secondary', lineHeight: '20px' }}>
          <span>{item.label}</span>
          {/* in a tile that opens, the hint is the button's description; elsewhere the icon carries it */}
          {open && <Box component="span" id={hint} sx={{ display: 'none' }}>{item.info}</Box>}
          <Tooltip title={item.info} arrow placement="top">
            <Box component="span" tabIndex={open ? undefined : 0} role={open ? undefined : 'img'} aria-label={open ? undefined : item.info} aria-hidden={open || undefined} sx={{ display: 'inline-flex', color: 'text.secondary', borderRadius: '50%',
              '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' } }}><Info size={14} /></Box>
          </Tooltip>
        </Box>
        <Box aria-hidden="true" sx={{ width: 32, height: 32, flexShrink: 0, borderRadius: '10px', display: 'grid', placeItems: 'center',
          color: 'primary.main', bgcolor: 'rgb(var(--c-accent-ch) / 0.1)' }}>
          <RailIcon name={item.icon ?? iconFor(item.label) ?? icon} size={18} />
        </Box>
      </Box>
      <Typography component="div" className="kpi-value" sx={{ fontSize: '1.875rem', fontWeight: 600, lineHeight: 1.15, letterSpacing: '-0.02em',
        fontVariantNumeric: 'tabular-nums', color: 'text.primary', overflowWrap: 'anywhere' }}>
        {item.value}
      </Typography>
    </Box>
  );
  return (
    <Card variant="outlined" sx={{
      borderRadius: 'var(--radius-card)', bgcolor: 'var(--surface-card)', transition: 'transform 160ms ease, border-color 160ms ease, box-shadow 160ms ease',
      ...(item.onClick ? { '&:hover, &:focus-within': { transform: 'translateY(-2px)', borderColor: 'rgb(var(--c-accent-ch) / 0.5)', boxShadow: '0 8px 20px rgb(0 0 0 / 7%)' } } : {}),
      '@media (prefers-reduced-motion: reduce)': { transition: 'none', '&:hover, &:focus-within': { transform: 'none' } },
    }}>
      {item.onClick
        ? <CardActionArea onClick={item.onClick} aria-describedby={hint} sx={{ height: '100%', borderRadius: '16px' }}>{inner}</CardActionArea>
        : inner}
    </Card>
  );
}

/** The one summary of a list page: three or four tiles; `icon` is the page's own, for a label that names no thing. */
export function Summary({ items, icon = 'overview' }: { items: SummaryItem[]; icon?: string }) {
  return (
    <Box component="section" aria-label="Summary" className="kpi"
      sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: `repeat(${Math.min(items.length, 4)}, minmax(0, 1fr))` } }}>
      {items.map((item) => <Tile key={item.label} item={item} icon={icon} />)}
    </Box>
  );
}
