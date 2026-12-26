// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The one settings row: the label block on the left, the control in a fixed column at the right, a hairline between rows.
// Used by every form and settings page; a row narrower than 680px stacks.
import { Label } from '@cloudflare/kumo';
import { type ReactNode, useId } from 'react';

/** A run of rows with a hairline between them. */
export function SettingGroup({ children }: { children: ReactNode }) {
  return <div className="min-w-0 divide-y divide-kumo-hairline">{children}</div>;
}

/**
 * One setting: title and a one line description on the left (up to 520px), the control right aligned in a 200 to 320px
 * column. `stacked` puts a wide control, such as a text area, under the label at full width.
 */
export function SettingRow({ title, description, children, htmlFor, required, stacked }: {
  title: ReactNode; description?: ReactNode; children?: ReactNode; htmlFor?: string; required?: boolean; stacked?: boolean;
}) {
  const id = useId();
  return (
    <div className="@container min-w-0">
      <div role="group" aria-labelledby={id}
        className={stacked ? 'grid min-w-0 gap-2 py-5' : 'grid min-w-0 items-center gap-x-6 gap-y-2 py-5 @2xl:min-h-19 @2xl:grid-cols-[minmax(0,1fr)_minmax(200px,320px)]'}>
        <div className="min-w-0 max-w-[520px]">
          {htmlFor
            ? <Label htmlFor={htmlFor} className="text-[0.9375rem] font-medium"><span id={id}>{title}</span>{required && <span aria-hidden="true" className="ml-1 text-kumo-danger">*</span>}</Label>
            : <div id={id} className="text-[0.9375rem] font-medium leading-snug text-kumo-default">{title}{required && <span aria-hidden="true" className="ml-1 text-kumo-danger">*</span>}</div>}
          {description && <p className="m-0 mt-0.5 text-[0.8125rem] leading-snug text-kumo-subtle">{description}</p>}
        </div>
        <div className={stacked ? 'min-w-0' : 'flex min-w-0 justify-start @2xl:justify-end *:w-full [&>[data-inline]]:w-auto'}>{children}</div>
      </div>
    </div>
  );
}

/** A control that keeps its own width in the control column, such as a switch; it sits at the right edge. */
export function Inline({ children }: { children: ReactNode }) {
  return <div data-inline className="inline-flex flex-wrap items-center justify-end gap-2">{children}</div>;
}
