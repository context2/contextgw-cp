// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Phosphor icons under the names the pages use, fill for objects and plain for actions; size is set once here.
import type { IconBaseProps, IconType } from 'react-icons';
import {
  PiArrowDown,
  PiArrowSquareOut,
  PiArrowUp,
  PiArrowsClockwise,
  PiBracketsCurly,
  PiCaretDown,
  PiCaretRight,
  PiCheck,
  PiCheckCircle,
  PiColumns,
  PiCopy,
  PiDownloadSimple,
  PiDotsThreeVerticalBold,
  PiHardDrives,
  PiIdentificationBadge,
  PiEye,
  PiEyeSlash,
  PiFunnel,
  PiInfo,
  PiInfoFill,
  PiKeyFill,
  PiList,
  PiLockFill,
  PiMagnifyingGlass,
  PiPlay,
  PiPlus,
  PiSignOut,
  PiTrash,
  PiWarning,
  PiWarningCircle,
  PiWarningFill,
  PiX,
} from 'react-icons/pi';

const icon = (Phosphor: IconType) => {
  const Icon = ({ size = 18, ...rest }: IconBaseProps) => <Phosphor aria-hidden="true" focusable="false" size={size} {...rest} />;
  return Icon;
};

export const ArrowDown = icon(PiArrowDown);
export const ArrowUp = icon(PiArrowUp);
export const Braces = icon(PiBracketsCurly);
export const Check = icon(PiCheck);
export const ChevronDown = icon(PiCaretDown);
export const ChevronRight = icon(PiCaretRight);
export const Columns = icon(PiColumns);
export const Copy = icon(PiCopy);
export const Download = icon(PiDownloadSimple);
export const ExternalLink = icon(PiArrowSquareOut);
export const Eye = icon(PiEye);
export const EyeOff = icon(PiEyeSlash);
export const Filter = icon(PiFunnel);
export const Info = icon(PiInfoFill);
export const KeyRound = icon(PiKeyFill);
export const Lock = icon(PiLockFill);
export const LogOut = icon(PiSignOut);
export const Menu2 = icon(PiList);
export const MoreVertical = icon(PiDotsThreeVerticalBold);
// Where an agent comes from: the identity directory or a gateway
export const IdentityMark = icon(PiIdentificationBadge);
export const GatewayMark = icon(PiHardDrives);
export const Play = icon(PiPlay);
export const NoticeError = icon(PiWarningCircle);
export const NoticeInfo = icon(PiInfo);
export const NoticeSuccess = icon(PiCheckCircle);
export const NoticeWarning = icon(PiWarning);
export const Plus = icon(PiPlus);
export const RefreshCw = icon(PiArrowsClockwise);
export const Search = icon(PiMagnifyingGlass);
export const Trash = icon(PiTrash);
export const TriangleAlert = icon(PiWarningFill);
export const X = icon(PiX);
