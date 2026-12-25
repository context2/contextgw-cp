// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Settings rows (label and line on the left, the control on the right) and the details list of a detail page.
import { Box, Typography } from '@wso2/oxygen-ui';
import type { ReactNode } from 'react';
import { SettingGroup, SettingRow } from './SettingRow';

export { Inline } from './SettingRow';

/** A group of rows with hairlines between them; see SettingRow. */
export function Rows({ children }: { children: ReactNode }) {
  return <SettingGroup>{children}</SettingGroup>;
}

/** One setting, drawn by the shared SettingRow: label and line on the left, the control right; `stacked` for wide controls. */
export function Row({ label, description, htmlFor, required, children, stacked }: {
  label: ReactNode; description?: ReactNode; htmlFor?: string; required?: boolean; children: ReactNode; stacked?: boolean;
}) {
  return <SettingRow title={label} description={description} htmlFor={htmlFor} required={required} stacked={stacked}>{children}</SettingRow>;
}

/**
 * Figures and facts as rows: the label on the left in muted type, the value on the right, a hairline between rows; stacked
 * on a phone. `cols` lays the rows out in two columns from 900px, for the details card at the top of a detail page.
 */
export function DetailsList({ items, label, cols }: { items: [ReactNode, ReactNode][]; label?: string; cols?: boolean }) {
  return (
    <Box component="dl" aria-label={label} sx={{
      m: 0, minWidth: 0, display: 'grid', columnGap: 5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: cols ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)' },
      // every row draws the hairline above it, except the first row of each column
      my: -1.5, '& > :first-of-type': { borderTop: 0 }, ...(cols ? { '& > :nth-of-type(2)': { borderTop: { md: 0 } } } : {}),
    }}>
      {items.map(([k, v], i) => (
        <Box key={i} sx={{
          display: 'grid', gap: { xs: 0.25, sm: 3 }, py: 1.5, alignItems: 'center', borderTop: '1px solid', borderColor: 'divider',
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) auto' },
        }}>
          <Typography component="dt" sx={{ m: 0, fontSize: '0.875rem', color: 'text.secondary' }}>{k}</Typography>
          <Typography component="dd" sx={{ m: 0, fontSize: '0.875rem', color: 'text.primary', minWidth: 0, overflowWrap: 'anywhere', textAlign: { sm: 'right' }, fontVariantNumeric: 'tabular-nums' }}>{v}</Typography>
        </Box>
      ))}
    </Box>
  );
}
