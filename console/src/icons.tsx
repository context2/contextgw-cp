// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Lucide icons (1.75px strokes, like SF Symbols and Geist icons) under the names the pages use; size is set once here.
import type { IconBaseProps, IconType } from 'react-icons';
import {
  LuBraces, LuChevronDown, LuChevronRight, LuCheck, LuCircleAlert, LuCircleCheck, LuCopy, LuDownload, LuExternalLink, LuEye, LuEyeOff,
  LuListFilter, LuIdCard, LuInfo, LuKeyRound, LuLock, LuLogOut, LuMenu, LuPlay, LuPlus, LuRefreshCw, LuSearch, LuServer, LuTrash2,
  LuTriangleAlert, LuX,
} from 'react-icons/lu';

const icon = (Glyph: IconType) => {
  const Icon = ({ size = 18, ...rest }: IconBaseProps) => <Glyph aria-hidden="true" focusable="false" size={size} strokeWidth={1.75} {...rest} />;
  return Icon;
};

export const Braces = icon(LuBraces);
export const Check = icon(LuCheck);
export const ChevronDown = icon(LuChevronDown);
export const ChevronRight = icon(LuChevronRight);
export const Copy = icon(LuCopy);
export const Download = icon(LuDownload);
export const ExternalLink = icon(LuExternalLink);
export const Eye = icon(LuEye);
export const EyeOff = icon(LuEyeOff);
export const Filter = icon(LuListFilter);
export const Info = icon(LuInfo);
export const KeyRound = icon(LuKeyRound);
export const Lock = icon(LuLock);
export const LogOut = icon(LuLogOut);
export const Menu2 = icon(LuMenu);
export const IdentityMark = icon(LuIdCard);
export const GatewayMark = icon(LuServer);
export const Play = icon(LuPlay);
export const NoticeError = icon(LuCircleAlert);
export const NoticeInfo = icon(LuInfo);
export const NoticeSuccess = icon(LuCircleCheck);
export const NoticeWarning = icon(LuTriangleAlert);
export const Plus = icon(LuPlus);
export const RefreshCw = icon(LuRefreshCw);
export const Search = icon(LuSearch);
export const Trash = icon(LuTrash2);
export const TriangleAlert = icon(LuTriangleAlert);
export const X = icon(LuX);
