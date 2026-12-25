// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The one settings row: the label block on the left, the control in a fixed column at the right, a hairline between rows.
// Used by every form and settings page; a row narrower than 680px stacks.
import { Box, Typography } from '@wso2/oxygen-ui';
import { type ReactNode, useId } from 'react';

// Stacks by the width of its card, not the window, so a row beside the sidebar stacks too
const NARROW = '@container (max-width: 679.95px)';

/** A run of rows with a hairline between them. */
export function SettingGroup({ children }: { children: ReactNode }) {
  return <Box sx={{ minWidth: 0, '& > .setting-row + .setting-row': { borderTop: '1px solid', borderColor: 'divider' } }}>{children}</Box>;
}

/**
 * One setting: title and a one line description on the left (up to 520px), the control right aligned in a 200 to 320px
 * column. `stacked` puts a wide control, such as a text area, under the label at full width.
 */
export function SettingRow({ title, description, children, htmlFor, required, stacked }: {
  title: ReactNode; description?: ReactNode; children?: ReactNode; htmlFor?: string; required?: boolean; stacked?: boolean;
}) {
  const id = useId();
  const label = (
    <Box sx={{ minWidth: 0, maxWidth: 520 }}>
      <Typography id={id} component={htmlFor ? 'label' : 'div'} {...(htmlFor ? { htmlFor } : {})}
        sx={{ display: 'block', fontSize: '0.9375rem', fontWeight: 500, lineHeight: 1.4, color: 'text.primary' }}>
        {title}{required && <Box component="span" aria-hidden="true" sx={{ color: 'error.main', ml: 0.5 }}>*</Box>}
      </Typography>
      {description && <Typography component="p" sx={{ m: 0, mt: 0.25, fontSize: '0.8125rem', lineHeight: 1.45, color: 'text.secondary' }}>{description}</Typography>}
    </Box>
  );
  if (stacked) {
    return (
      <Box className="setting-row" role="group" aria-labelledby={id} sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, py: 2.5, minWidth: 0 }}>
        {label}
        <Box sx={{ minWidth: 0 }}>{children}</Box>
      </Box>
    );
  }
  return (
    <Box className="setting-row" sx={{ containerType: 'inline-size', minWidth: 0 }}>
      <Box role="group" aria-labelledby={id} sx={{
        display: 'grid', alignItems: 'center', columnGap: 3, rowGap: 1, py: 2.5, minHeight: 76, minWidth: 0,
        gridTemplateColumns: 'minmax(0, 1fr) minmax(200px, 320px)',
        [NARROW]: { gridTemplateColumns: 'minmax(0, 1fr)' },
      }}>
        {label}
        <Box sx={{ minWidth: 0, display: 'flex', justifyContent: 'flex-end', '& > *': { width: '100%' }, '& > .setting-inline': { width: 'auto' },
          [NARROW]: { justifyContent: 'flex-start' } }}>{children}</Box>
      </Box>
    </Box>
  );
}

/** A control that keeps its own width in the control column, such as a switch; it sits at the right edge. */
export function Inline({ children }: { children: ReactNode }) {
  return <Box className="setting-inline" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end' }}>{children}</Box>;
}
