// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The sidebar's and the menus' icons: Phosphor in the fill weight, one per page.
import type { IconType } from 'react-icons';
import {
  PiBuildingsFill, PiChartBarFill, PiClipboardTextFill, PiCpuFill, PiCreditCardFill, PiEnvelopeFill, PiHardDrivesFill, PiBrainFill,
  PiPlugsConnectedFill, PiRobotFill, PiSquaresFourFill, PiTagFill, PiUserCircleFill, PiUsersFill, PiTreeStructureFill,
} from 'react-icons/pi';

// A page id to the icon that stands for it
const ART: Record<string, IconType> = {
  overview: PiSquaresFourFill, gateways: PiHardDrivesFill, tenants: PiBuildingsFill, organizations: PiTreeStructureFill, orgs: PiTreeStructureFill,
  users: PiUsersFill, agents: PiRobotFill, plans: PiTagFill, models: PiCpuFill, plugins: PiPlugsConnectedFill, intelligence: PiBrainFill,
  billing: PiCreditCardFill, usage: PiChartBarFill, mail: PiEnvelopeFill, audit: PiClipboardTextFill, profile: PiUserCircleFill,
};

export function RailIcon({ name, size = 20 }: { name: string; size?: number }) {
  const Glyph = ART[name] ?? PiSquaresFourFill;
  return <Glyph className="rail-icon" size={size} aria-hidden="true" focusable="false" />;
}
