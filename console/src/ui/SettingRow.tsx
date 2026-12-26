// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The one settings row: the label block on the left, the control in a fixed column at the right, a hairline between rows.
// Used by every form and settings page; a row narrower than 680px stacks.
import { type ReactNode, useId } from 'react';

/** A run of rows with a hairline between them. */
export function SettingGroup({ children }: { children: ReactNode }) {
  return <div className="setting-group">{children}</div>;
}

/**
 * One setting: title and a one line description on the left (up to 520px), the control right aligned in a 200 to 320px
 * column. `stacked` puts a wide control, such as a text area, under the label at full width.
 */
export function SettingRow({ title, description, children, htmlFor, required, stacked }: {
  title: ReactNode; description?: ReactNode; children?: ReactNode; htmlFor?: string; required?: boolean; stacked?: boolean;
}) {
  const id = useId();
  const Label = htmlFor ? 'label' : 'div';
  const label = (
    <div className="setting-label">
      <Label id={id} {...(htmlFor ? { htmlFor } : {})} className="setting-title">
        {title}{required && <span aria-hidden="true" className="setting-required">*</span>}
      </Label>
      {description && <p className="setting-description">{description}</p>}
    </div>
  );
  return (
    <div className="setting-row" data-stacked={stacked || undefined}>
      <div role="group" aria-labelledby={id} className="setting-grid">
        {label}
        <div className="setting-control">{children}</div>
      </div>
    </div>
  );
}

/** A control that keeps its own width in the control column, such as a switch; it sits at the right edge. */
export function Inline({ children }: { children: ReactNode }) {
  return <div className="setting-inline">{children}</div>;
}
