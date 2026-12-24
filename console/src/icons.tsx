// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Phosphor icons under the names the pages use, duotone for places, fill for objects and plain for actions; size is set once here.
import type { IconBaseProps, IconType } from 'react-icons';
import {
  PiBuildingsDuotone,
  PiCheckBold,
  PiExclamationMarkBold,
  PiInfoBold,
  PiClipboardTextDuotone,
  PiFilesDuotone,
  PiMagnifyingGlassDuotone,
  PiPulseDuotone,
  PiRobotDuotone,
  PiShieldCheckDuotone,
  PiStorefrontDuotone,
  PiUsersDuotone,
  PiArrowDown,
  PiArrowSquareOut,
  PiArrowUp,
  PiArrowsClockwise,
  PiBracketsCurly,
  PiCaretDown,
  PiCaretRight,
  PiCheck,
  PiCopy,
  PiDownloadSimple,
  PiInfoFill,
  PiList,
  PiMagnifyingGlass,
  PiPlay,
  PiPlus,
  PiSignOut,
  PiTrash,
  PiWarningFill,
  PiX,
  PiXBold,
  PiKeyFill,
  PiLockFill,
} from 'react-icons/pi';

const icon = (Phosphor: IconType) => {
  const Icon = ({ size = 18, ...rest }: IconBaseProps) => <Phosphor aria-hidden="true" focusable="false" size={size} {...rest} />;
  return Icon;
};

export const ArrowDown = icon(PiArrowDown);
export const TriangleAlert = icon(PiWarningFill);
export const CheckBold = icon(PiCheckBold);
export const XBold = icon(PiXBold);
export const ExclamationMark = icon(PiExclamationMarkBold);
export const InfoMark = icon(PiInfoBold);
export const ArrowUp = icon(PiArrowUp);
export const Braces = icon(PiBracketsCurly);
export const Check = icon(PiCheck);
export const ChevronDown = icon(PiCaretDown);
export const ChevronRight = icon(PiCaretRight);
export const Copy = icon(PiCopy);
export const Download = icon(PiDownloadSimple);
export const ExternalLink = icon(PiArrowSquareOut);
export const Info = icon(PiInfoFill);
export const Menu2 = icon(PiList);
export const KeyRound = icon(PiKeyFill);
export const Lock = icon(PiLockFill);
export const LogOut = icon(PiSignOut);
export const Play = icon(PiPlay);
export const Plus = icon(PiPlus);
export const RefreshCw = icon(PiArrowsClockwise);
export const Search = icon(PiMagnifyingGlass);
export const Trash = icon(PiTrash);
export const X = icon(PiX);

// The picture an empty state shows, by what is empty
export const EMPTY_ICON: Record<string, ReturnType<typeof icon>> = {
  agents: icon(PiRobotDuotone), audit: icon(PiClipboardTextDuotone), documents: icon(PiFilesDuotone),
  guardrails: icon(PiShieldCheckDuotone), marketplace: icon(PiStorefrontDuotone),
  noMatches: icon(PiMagnifyingGlassDuotone), orgs: icon(PiBuildingsDuotone), traces: icon(PiPulseDuotone),
  users: icon(PiUsersDuotone),
};
