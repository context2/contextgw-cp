// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A page's headline figures as one Kumo section of label and value rows; a figure that leads somewhere is a link.
import type { ReactNode } from 'react';
import { Section } from '../ui';
import { DetailsList } from './FormRows';
import { Anchor } from './kit';

export interface SummaryItem { label: string; info: string; value: ReactNode; onClick?: () => void; icon?: string }

/** `title` names the section; `info` of each item is its tooltip line. */
export function Summary({ items, title = 'At a Glance' }: { items: SummaryItem[]; title?: string; icon?: string }) {
  return (
    <Section title={title}>
      <DetailsList label={title} items={items.map((i) => [
        i.onClick ? <Anchor key={i.label} component="button" onClick={i.onClick} title={i.info}>{i.label}</Anchor> : <span title={i.info}>{i.label}</span>,
        i.value,
      ])} />
    </Section>
  );
}
