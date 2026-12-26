// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Settings rows (label and line on the left, the control on the right) and the details list of a detail page.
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
    <dl aria-label={label} className="details" data-cols={cols || undefined}>
      {items.map(([k, v], i) => (
        <div key={i} className="details-row">
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
