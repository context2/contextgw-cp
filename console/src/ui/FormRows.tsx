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
    <dl aria-label={label} className={`-my-3 grid min-w-0 gap-x-10 ${cols ? 'md:grid-cols-2 md:[&>:nth-child(2)]:border-t-0' : ''}`}>
      {items.map(([k, v], i) => (
        <div key={i} className="grid items-center gap-x-6 gap-y-0.5 border-t border-kumo-hairline py-3 first:border-t-0 sm:grid-cols-[minmax(0,1fr)_auto]">
          <dt className="m-0 text-sm text-kumo-subtle">{k}</dt>
          <dd className="m-0 min-w-0 text-sm tabular-nums text-kumo-default [overflow-wrap:anywhere] sm:text-right">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
