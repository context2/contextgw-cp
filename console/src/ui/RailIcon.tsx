// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The sidebar's and the menus' icons: Lucide outlines, one per page.
import type { IconType } from 'react-icons';
import {
  LuBot, LuBrain, LuBuilding2, LuChartColumn, LuClipboardList, LuCircleUser, LuCpu, LuCreditCard, LuLayoutGrid, LuMail, LuNetwork, LuPlug,
  LuServer, LuTag, LuUsers,
} from 'react-icons/lu';

// A page id to the icon that stands for it
const ART: Record<string, IconType> = {
  overview: LuLayoutGrid, gateways: LuServer, tenants: LuBuilding2, organizations: LuNetwork, orgs: LuNetwork,
  users: LuUsers, agents: LuBot, plans: LuTag, models: LuCpu, modules: LuPlug, intelligence: LuBrain,
  billing: LuCreditCard, usage: LuChartColumn, mail: LuMail, audit: LuClipboardList, profile: LuCircleUser,
};

export function RailIcon({ name, size = 18 }: { name: string; size?: number }) {
  const Glyph = ART[name] ?? LuLayoutGrid;
  return <Glyph className="rail-icon" size={size} strokeWidth={1.75} aria-hidden="true" focusable="false" />;
}
