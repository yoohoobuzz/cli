// Talks to the Yoohoo connector function. Every call fails soft: callers decide what a failure means.
export type ApprovalStatus = 'pending' | 'allowed' | 'denied' | 'expired';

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
    headers: { 'content-type': 'application/json', ...(init.token ? { authorization: `Bearer ${init.token}` } : {}) },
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
  call<{ id: string; expires_at: string }>(server, '/approval', { method: 'POST', token, body: JSON.stringify(request) }, 10_000);

export const waitForAnswer = (server: string, token: string, id: string, seconds: number) =>
  call<{ status: ApprovalStatus }>(server, `/approval/${id}?wait=${seconds}`, { method: 'GET', token }, (seconds + 10) * 1000);

export const cancelRequest = (server: string, token: string, id: string) =>
  call<{ ok: true }>(server, `/approval/${id}/cancel`, { method: 'POST', token, body: '{}' }, 5_000);
