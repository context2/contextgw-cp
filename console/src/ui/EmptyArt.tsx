// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The icon each kind of empty list shows in Kumo's Empty.
import type { Icon } from '@phosphor-icons/react';
import {
  BuildingsIcon, ChartBarIcon, ClipboardTextIcon, CreditCardIcon, EnvelopeSimpleIcon, HardDrivesIcon, MagnifyingGlassIcon,
  PlugsConnectedIcon, ReceiptIcon, RobotIcon, SlidersHorizontalIcon, TagIcon, TrayIcon, TreeStructureIcon, UsersIcon,
} from '@phosphor-icons/react';

const SCENES: Record<string, Icon> = {
  tenants: BuildingsIcon, orgs: TreeStructureIcon, users: UsersIcon, agents: RobotIcon, gateways: HardDrivesIcon, audit: ClipboardTextIcon,
  usage: ChartBarIcon, billing: CreditCardIcon, invoices: ReceiptIcon, plans: TagIcon, modules: PlugsConnectedIcon,
  overrides: SlidersHorizontalIcon, mail: EnvelopeSimpleIcon, noMatches: MagnifyingGlassIcon, generic: TrayIcon,
};

/** The icon of an empty list; `art` names what is empty (tenants, users, audit and so on), anything else is generic. */
export const emptyIcon = (art = 'generic'): Icon => SCENES[art] ?? SCENES.generic;
