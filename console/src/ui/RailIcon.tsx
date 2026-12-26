// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The sidebar's and the menus' icons: Phosphor regular, one per page, as Kumo draws its icons.
import type { Icon } from '@phosphor-icons/react';
import {
  BrainIcon, BuildingsIcon, ChartBarIcon, ClipboardTextIcon, CpuIcon, CreditCardIcon, EnvelopeSimpleIcon, HardDrivesIcon, PlugsConnectedIcon,
  RobotIcon, SquaresFourIcon, TagIcon, TreeStructureIcon, UserCircleIcon, UsersIcon,
} from '@phosphor-icons/react';

// A page id to the icon that stands for it
const ART: Record<string, Icon> = {
  overview: SquaresFourIcon, gateways: HardDrivesIcon, tenants: BuildingsIcon, organizations: TreeStructureIcon, orgs: TreeStructureIcon,
  users: UsersIcon, agents: RobotIcon, plans: TagIcon, models: CpuIcon, modules: PlugsConnectedIcon, intelligence: BrainIcon,
  billing: CreditCardIcon, usage: ChartBarIcon, mail: EnvelopeSimpleIcon, audit: ClipboardTextIcon, profile: UserCircleIcon,
};

export function RailIcon({ name, size = 20 }: { name: string; size?: number }) {
  const Glyph = ART[name] ?? SquaresFourIcon;
  return <Glyph className="rail-icon" size={size} weight="regular" aria-hidden="true" focusable="false" />;
}

const SIZED = new Map<string, Icon>();
/** The icon as a component at the sidebar's size, the form Kumo's menu buttons take. */
export const railGlyph = (name: string): Icon => {
  let made = SIZED.get(name);
  if (!made) {
    const Glyph = ART[name] ?? SquaresFourIcon;
    made = (() => <Glyph className="size-[18px] shrink-0" size={18} weight="regular" aria-hidden="true" />) as unknown as Icon;
    SIZED.set(name, made);
  }
  return made;
};
