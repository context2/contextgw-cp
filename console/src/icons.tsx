// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Phosphor icons, the set Kumo uses: bold for small controls, regular for objects. Names are the ones the pages use; size is set once here.
import type { Icon, IconProps, IconWeight } from '@phosphor-icons/react';
import {
  ArrowClockwiseIcon, ArrowSquareOutIcon, BracketsCurlyIcon, CaretDownIcon, CaretRightIcon, CheckIcon, CopyIcon,
  DownloadSimpleIcon, HardDrivesIcon, IdentificationBadgeIcon, KeyIcon, LockIcon,
  MagnifyingGlassIcon, PlayIcon, PlusIcon, SignOutIcon, TrashIcon, WarningIcon, XIcon,
} from '@phosphor-icons/react';

const icon = (Glyph: Icon, weight: IconWeight = 'regular') => {
  const Mark = ({ size = 18, ...rest }: IconProps) => <Glyph aria-hidden="true" focusable="false" size={size} weight={weight} {...rest} />;
  return Mark;
};

export const Braces = icon(BracketsCurlyIcon);
export const Check = icon(CheckIcon, 'bold');
export const ChevronDown = icon(CaretDownIcon, 'bold');
export const ChevronRight = icon(CaretRightIcon, 'bold');
export const Copy = icon(CopyIcon);
export const Download = icon(DownloadSimpleIcon);
export const ExternalLink = icon(ArrowSquareOutIcon);
export const KeyRound = icon(KeyIcon);
export const Lock = icon(LockIcon);
export const LogOut = icon(SignOutIcon);
export const IdentityMark = icon(IdentificationBadgeIcon);
export const GatewayMark = icon(HardDrivesIcon);
export const Play = icon(PlayIcon);
export const Plus = icon(PlusIcon, 'bold');
export const RefreshCw = icon(ArrowClockwiseIcon);
export const Search = icon(MagnifyingGlassIcon);
export const Trash = icon(TrashIcon);
export const TriangleAlert = icon(WarningIcon);
export const X = icon(XIcon, 'bold');
