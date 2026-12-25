// Talks to the Yoohoo connector function. Every call fails soft: callers decide what a failure means.
import { CLI_VERSION } from './version.js';

export type ApprovalStatus = 'pending' | 'allowed' | 'denied' | 'expired';

/** Tells the server this command can hand Claude answers to questions, plan approvals and saved rules. */
export const CLIENT_VERSION = 2;

export interface Answer {
  status: ApprovalStatus;
  /** "Always allow": save Claude Code's suggested rule along with allowing. */
  remember?: boolean;
  /** For a question: the chosen label for each question text. */
  answers?: Record<string, string> | null;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call<T>(server: string, path: string, init: RequestInit & { token?: string }, timeoutMs: number): Promise<T> {
  const res = await fetch(`${server.replace(/\/$/, '')}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', 'x-yoohoo-cli': CLI_VERSION, ...(init.token ? { authorization: `Bearer ${init.token}` } : {}) },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(body.error ?? `Yoohoo answered ${res.status}.`, res.status);
  return body as T;
}

export const pair = (server: string, code: string, machineName: string, platform: string) =>
  call<{ token: string; machine_id: string; source_id: string }>(
    server,
    '/pair',
    { method: 'POST', body: JSON.stringify({ code, machine_name: machineName, platform }) },
    15_000,
  );

export const askPhone = (server: string, token: string, request: Record<string, unknown>) =>
  call<{ id: string; expires_at: string }>(
    server,
    '/approval',
    { method: 'POST', token, body: JSON.stringify({ ...request, client: CLIENT_VERSION }) },
    10_000,
  );

export const waitForAnswer = (server: string, token: string, id: string, seconds: number) =>
  call<Answer>(server, `/approval/${id}?wait=${seconds}`, { method: 'GET', token }, (seconds + 10) * 1000);

export const cancelRequest = (server: string, token: string, id: string) =>
  call<{ ok: true }>(server, `/approval/${id}/cancel`, { method: 'POST', token, body: '{}' }, 5_000);

export const sendResets = (server: string, token: string, resets: Record<string, unknown>) =>
  call<{ ok: true }>(server, '/resets', { method: 'POST', token, body: JSON.stringify(resets) }, 10_000);

export const sendEvent = (server: string, token: string, event: Record<string, unknown>) =>
  call<{ ok: true }>(server, '/event', { method: 'POST', token, body: JSON.stringify(event) }, 10_000);
