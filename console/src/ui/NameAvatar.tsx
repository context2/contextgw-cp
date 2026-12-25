// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The one avatar: a person's initials, an agent's or app's icon, an organization's initial on a rounded square.
// The tint comes from the name, so the same name always has the same colour; it is decorative, the name sits beside it.
import { Avatar } from '@wso2/oxygen-ui';
import { RailIcon } from './RailIcon';

// Theme tones: accent blue, teal, violet, amber, rose, green; each a channel for the tint and a deep and a light text shade
const TONES = [
  { ch: '23 53 244', light: '#1735f4', dark: '#93a8ff' }, { ch: '13 148 136', light: '#0f766e', dark: '#5eead4' },
  { ch: '124 58 237', light: '#6d28d9', dark: '#c4b5fd' }, { ch: '217 119 6', light: '#92400e', dark: '#fcd34d' },
  { ch: '225 29 72', light: '#be123c', dark: '#fda4af' }, { ch: '22 163 74', light: '#166534', dark: '#86efac' },
];
const hash = (text: string) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

/** Two letters from a name or an address. */
export function initials(name: string): string {
  const base = name.includes('@') ? name.split('@')[0] : name;
  const words = base.split(/[\s._-]+/).filter(Boolean);
  if (!words.length) return '?';
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
}

export function NameAvatar({ name, kind = 'person', size = 32 }: { name: string; kind?: 'person' | 'agent' | 'org'; size?: number }) {
  const tone = TONES[hash(name || '?') % TONES.length];
  const inner = kind === 'agent' ? <RailIcon name="agents" size={Math.round(size * 0.55)} />
    : kind === 'org' ? (name.trim()[0] ?? '?').toUpperCase() : initials(name);
  return (
    <Avatar aria-hidden="true" variant={kind === 'org' ? 'rounded' : 'circular'}
      sx={(t) => ({
        width: size, height: size, flexShrink: 0, fontSize: Math.max(10, Math.round(size * 0.4)), fontWeight: 600, borderRadius: kind === 'org' ? '8px' : '50%',
        bgcolor: `rgb(${tone.ch} / 0.16)`, color: tone.light, ...t.applyStyles('dark', { bgcolor: `rgb(${tone.ch} / 0.24)`, color: tone.dark }),
      })}>
      {inner}
    </Avatar>
  );
}
