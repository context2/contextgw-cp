// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Every error the console shows: a short title, one plain sentence with what to do next, and a request ID when there is one.
// The server's own message wins; these are the words for when it gives none, or when the request never reached it.

export interface Problem {
  title: string;
  text: string;
  requestId?: string;
  /** Whether trying the same thing again can help, for a Retry button. */
  retry: boolean;
}

type Default = Omit<Problem, 'requestId'>;

export const ERRORS = {
  offline: { title: 'No connection', text: 'The console could not reach the server. Check your network, then try again.', retry: true },
  cancelled: { title: 'Request stopped', text: 'The request was stopped before it finished. Try again.', retry: true },
  unreadable: { title: 'Reply not readable', text: 'The server sent a reply the console could not read. Reload the page.', retry: true },
  signedOut: { title: 'Logged out', text: 'Your session has ended. Sign in again to continue.', retry: false },
  invalid: { title: 'Check your input', text: 'Some details are not valid. Check them and try again.', retry: false },
  forbidden: { title: 'Not allowed', text: 'Your account cannot do this. Ask an administrator for access.', retry: false },
  notFound: { title: 'Not found', text: 'This was not found. Refresh the page to see what is there now.', retry: false },
  conflict: { title: 'Changed meanwhile', text: 'This changed while you were working. Refresh the page and try again.', retry: true },
  tooLarge: { title: 'Too large', text: 'This is larger than the server accepts. Make it smaller and try again.', retry: false },
  busy: { title: 'Too many requests', text: 'Too many requests came in a short while. Wait a minute and try again.', retry: true },
  server: { title: 'Something went wrong', text: 'Something went wrong on our side. Try again in a minute.', retry: true },
  unknown: { title: 'Something went wrong', text: 'That did not work. Try again in a minute.', retry: true },
} satisfies Record<string, Default>;

/** Why an organization is out of step with its gateway, when the server kept no sentence of its own. */
export const NOT_SYNCED = 'The last change did not reach its gateway. The next poll sends it again.';

const BY_STATUS: Record<number, Default> = {
  400: ERRORS.invalid, 401: ERRORS.signedOut, 403: ERRORS.forbidden, 404: ERRORS.notFound, 409: ERRORS.conflict,
  413: ERRORS.tooLarge, 422: ERRORS.invalid, 429: ERRORS.busy,
};

const fallback = (status: number): Default => BY_STATUS[status] ?? (status >= 500 ? ERRORS.server : ERRORS.unknown);

/** An error with its title and request ID, so every place that shows it can show all three parts. */
export class ApiError extends Error implements Problem {
  title: string;
  requestId?: string;
  retry: boolean;
  status?: number;
  code?: string;
  constructor(p: Problem & { status?: number; code?: string }) {
    super(p.text);
    this.name = 'ApiError';
    this.title = p.title;
    this.requestId = p.requestId;
    this.retry = p.retry;
    this.status = p.status;
    this.code = p.code;
  }
  get text() { return this.message; }
}

interface Body { detail?: unknown; title?: unknown; code?: unknown; request_id?: unknown }
const said = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);

/** The error for a reply that failed: the server's sentence and title when it sent them, else the default for its status. */
export function failure(status: number, body: Body = {}): ApiError {
  const base = fallback(status);
  return new ApiError({
    title: said(body.title) ?? base.title, text: said(body.detail) ?? base.text, requestId: said(body.request_id),
    retry: base.retry, status, code: said(body.code),
  });
}

/** Any thrown value as a Problem; a plain Error keeps its sentence under a calm title. */
export function describe(e: unknown): Problem {
  if (e instanceof ApiError) return { title: e.title, text: e.message, requestId: e.requestId, retry: e.retry };
  if (e instanceof DOMException && e.name === 'AbortError') return ERRORS.cancelled;
  if (e instanceof Error && e.message) return { ...ERRORS.unknown, text: e.message };
  return ERRORS.unknown;
}
