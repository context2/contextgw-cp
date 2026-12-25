// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// What the console tells a person: a toast for the moment, gone once read; nothing is kept.
import { useSyncExternalStore } from 'react';

export type Kind = 'success' | 'error' | 'warning' | 'info' | 'loading';

export interface Toast {
  id: string;
  kind: Kind;
  title?: string;
  text: string;
  ms: number | null;  // how long it stays; null until the person dismisses it
  action?: { label: string; run: () => void };
  bump: number;  // a repeat of a toast already on screen restarts its timer
}

export interface ToastOptions { kind: Kind; text: string; title?: string; action?: Toast['action'] }

const STAY: Record<Exclude<Kind, 'loading'>, number | null> = { success: 6000, info: 6000, warning: 6000, error: null };  // errors stay until dismissed
const MAX_TOASTS = 5;

const listeners = new Set<() => void>();
const on = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const emit = () => listeners.forEach((l) => l());
let toasts: Toast[] = [];
let counter = 0;

const stay = (o: ToastOptions) => (o.kind === 'loading' ? null : o.action && o.kind !== 'error' ? 8000 : STAY[o.kind]);

/** Show a toast: transient feedback only. A `loading` toast stays until `updateToast` settles it. */
export function notice(o: ToastOptions): string {
  const same = toasts.find((t) => t.kind === o.kind && t.text === o.text && t.title === o.title);
  const id = same?.id ?? `t${++counter}`;
  const next: Toast = { id, kind: o.kind, title: o.title, text: o.text, action: o.action, ms: stay(o), bump: (same?.bump ?? 0) + 1 };
  toasts = [...toasts.filter((t) => t.id !== id), next].slice(-MAX_TOASTS);
  emit();
  return id;
}

/** Turn a toast into its result: a loading toast becomes the success or the error. */
export function updateToast(id: string, o: ToastOptions) {
  if (!toasts.some((t) => t.id === id)) { notice(o); return; }
  toasts = toasts.map((t) => (t.id === id ? { id, kind: o.kind, title: o.title, text: o.text, action: o.action, ms: stay(o), bump: t.bump + 1 } : t));
  emit();
}

export function closeToast(id: string) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

export const useToasts = () => useSyncExternalStore(on, () => toasts);
