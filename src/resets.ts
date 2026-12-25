// Codex's banked rate limit resets expire. This asks Codex itself for them, so its sign-in never passes through
// here, and sends Yoohoo only each reset's id, status and expiry date, so the phone can remind you in time.
import { spawn } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { sendResets } from './api.js';
import { configDir } from './paths.js';
import { readConfig, readToken } from './store.js';
import { CLI_VERSION } from './version.js';

/** The hooks run on every prompt, so the resets are looked up this often at most. */
const EVERY_MS = 3 * 60 * 60 * 1000;

const stampFile = () => join(configDir(), 'resets-checked');

export interface Reset {
  id: string;
  status: string;
  expires_at: number | null;
}

export interface Resets {
  resets: Reset[];
  /** False when Codex cut the list short, so a reset missing from it may still be there. */
  complete: boolean;
}

/** The resets in Codex's answer to `account/rateLimits/read`, or null when it didn't list them. */
export function resetsFrom(result: unknown): Resets | null {
  const summary = (result as { rateLimitResetCredits?: { availableCount?: unknown; credits?: unknown } } | null)?.rateLimitResetCredits;
  if (!summary || !Array.isArray(summary.credits)) return null;
  const resets = summary.credits.flatMap((item) => {
    const c = (item ?? {}) as { id?: unknown; status?: unknown; expiresAt?: unknown };
    if (typeof c.id !== 'string' || typeof c.status !== 'string') return [];
    return [{ id: c.id, status: c.status, expires_at: typeof c.expiresAt === 'number' ? c.expiresAt : null }];
  });
  const available = resets.filter((r) => r.status === 'available').length;
  return { resets, complete: typeof summary.availableCount === 'number' && available >= summary.availableCount };
}

/** Starts Codex's app server, asks for the rate limits and stops it. Null on an older Codex or any failure. */
function askCodex(command: string): Promise<Resets | null> {
  return new Promise((resolve) => {
    // Windows installs `codex` as a .cmd file, which needs a shell.
    const child = spawn(command, ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'], shell: process.platform === 'win32', windowsHide: true });
    const finish = (value: Resets | null) => {
      clearTimeout(timer);
      child.stdin.end();
      child.kill();
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), 20_000);
    const send = (message: Record<string, unknown>) => child.stdin.write(`${JSON.stringify(message)}\n`);
    child.on('error', () => finish(null));
    child.on('exit', () => finish(null));
    child.stdin.on('error', () => finish(null));

    let buffer = '';
    child.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        let message: { id?: unknown; result?: unknown };
        try {
          message = JSON.parse(line) as typeof message;
        } catch {
          continue;
        }
        if (message.id === 1) {
          send({ method: 'initialized' });
          send({ id: 2, method: 'account/rateLimits/read' });
        } else if (message.id === 2) finish(resetsFrom(message.result));
      }
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'yoohoo', title: 'Yoohoo', version: CLI_VERSION } } });
  });
}

/** Looks the resets up in a process of its own, so the hook that calls this returns at once. */
export function checkResetsSoon(now = false): void {
  const entry = process.argv[1];
  if (!entry || !readConfig('codex')) return;
  try {
    if (!now && Date.now() - statSync(stampFile()).mtimeMs < EVERY_MS) return;
  } catch {
    // Never checked.
  }
  mkdirSync(configDir(), { recursive: true, mode: 0o700 });
  writeFileSync(stampFile(), '');
  spawn(process.execPath, [entry, 'hook', 'sync-resets'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

export async function syncResets(): Promise<void> {
  const config = readConfig('codex');
  const token = config ? readToken(config.store, 'codex') : null;
  if (!config || !token) return;
  // Someone who only uses the desktop app may have no `codex` on their PATH, so its own copy is tried too.
  const found = (await askCodex('codex')) ?? (process.platform === 'darwin' ? await askCodex('/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex') : null);
  if (found) await sendResets(config.server, token, { ...found });
}
