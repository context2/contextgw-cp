// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The empty-state mark: the subject's outline icon in one quiet rounded tile with a hairline, nothing else.
import type { IconType } from 'react-icons';
import {
  LuBuilding2, LuChartColumn, LuClipboardList, LuCreditCard, LuInbox, LuMail, LuNetwork, LuPlug, LuReceipt, LuSearch, LuServer,
  LuSlidersHorizontal, LuTag, LuUsers, LuBot,
} from 'react-icons/lu';

const SCENES: Record<string, IconType> = {
  tenants: LuBuilding2, orgs: LuNetwork, users: LuUsers, agents: LuBot, gateways: LuServer, audit: LuClipboardList, usage: LuChartColumn,
  billing: LuCreditCard, invoices: LuReceipt, plans: LuTag, modules: LuPlug, overrides: LuSlidersHorizontal, mail: LuMail,
  noMatches: LuSearch, generic: LuInbox,
};

/** The picture of an empty list; `art` names what is empty (tenants, users, audit and so on), anything else is generic. */
export function EmptyArt({ art = 'generic' }: { art?: string }) {
  const Glyph = SCENES[art] ?? SCENES.generic;
  return (
    <span className="empty-art" aria-hidden="true"><Glyph size={22} strokeWidth={1.5} /></span>
  );
}
