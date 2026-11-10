// The hooks Claude Code runs. Each one asks the phone only when nobody is at the keyboard: it waits first,
// and if the person answers or types at the computer in that time, Claude Code stops it and nothing is sent.
// Whenever it can't get an answer (no network, phone silent, computer disconnected) it prints nothing,
// so Claude Code asks at the keyboard as usual. It never allows anything on its own.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { askPhone, cancelRequest, sendEvent, waitForAnswer, type Answer } from './api.js';
import { configDir } from './paths.js';
import { ancestors, checkPresence, isPresent } from './presence.js';
import { readConfig, readToken } from './store.js';

/** How long the keyboard gets before the phone is asked. */
export const KEYBOARD_FIRST_MS = 30_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function decide(decision: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } })}\n`);
}

async function readInput(): Promise<Record<string, unknown> | null> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function connection() {
  const config = readConfig();
  const token = config ? readToken(config.store) : null;
  return config && token ? { server: config.server, token } : null;
}

/** Only allow rules from Claude Code's own suggestion are saved, the same as its "don't ask again". */
function allowRules(suggestions: unknown): unknown[] {
  if (!Array.isArray(suggestions)) return [];
  return suggestions.filter((s) => s && typeof s === 'object' && (s as Record<string, unknown>).type === 'addRules' && (s as Record<string, unknown>).behavior === 'allow');
}

/** What Claude Code needs back for a yes: questions need their answers, plans their own input. */
export function allowDecision(input: Record<string, unknown>, answer: Answer): Record<string, unknown> | null {
  const toolInput = (input.tool_input ?? {}) as Record<string, unknown>;
  if (input.tool_name === 'AskUserQuestion') {
    const answers = answer.answers;
    if (!answers || typeof answers !== 'object') return null;
    return { behavior: 'allow', updatedInput: { ...toolInput, answers } };
  }
  if (input.tool_name === 'ExitPlanMode') return { behavior: 'allow', updatedInput: toolInput };
  const rules = answer.remember ? allowRules(input.permission_suggestions) : [];
  return rules.length > 0 ? { behavior: 'allow', updatedPermissions: rules } : { behavior: 'allow' };
}

const denyMessage = (toolName: unknown) =>
  toolName === 'ExitPlanMode' ? 'Not approved from your phone in Yoohoo. Ask what should change.' : 'Denied from your phone in Yoohoo.';

export async function permissionHook(): Promise<void> {
  const conn = connection();
  if (!conn) return;
  const input = await readInput();
  if (!input || input.hook_event_name !== 'PermissionRequest') return;

  let requestId: string | null = null;
  const giveUp = () => {
    if (requestId) void cancelRequest(conn.server, conn.token, requestId).catch(() => {}).finally(() => process.exit(0));
    else process.exit(0);
  };
  // If Claude Code stops this hook (the answer came from the keyboard), stop asking the phone too.
  process.on('SIGTERM', giveUp);
  process.on('SIGINT', giveUp);

  await sleep(KEYBOARD_FIRST_MS);

  try {
    const asked = await askPhone(conn.server, conn.token, {
      tool_name: input.tool_name,
      tool_input: input.tool_input,
      permission_suggestions: input.permission_suggestions,
      cwd: input.cwd,
      session_id: input.session_id,
    });
    requestId = asked.id;
    const deadline = new Date(asked.expires_at).getTime();

    while (Date.now() < deadline) {
      const answer = await waitForAnswer(conn.server, conn.token, asked.id, 25);
      if (answer.status === 'allowed') {
        const decision = allowDecision(input, answer);
        if (decision) decide(decision);
        return;
      }
      if (answer.status === 'denied') return decide({ behavior: 'deny', message: denyMessage(input.tool_name) });
      if (answer.status === 'expired') return;
    }
    await cancelRequest(conn.server, conn.token, asked.id).catch(() => {});
  } catch {
    // Offline or disconnected: fall back to the normal prompt.
    if (requestId) await cancelRequest(conn.server, conn.token, requestId).catch(() => {});
  }
}

// ---------- Finished and stopped ----------

const turnsDir = () => join(configDir(), 'turns');
const pendingDir = () => join(configDir(), 'pending');
const safeName = (id: unknown) => (typeof id === 'string' && /^[\w-]{1,100}$/.test(id) ? id : null);

function readStart(session: string): number | null {
  try {
    const value = Number(readFileSync(join(turnsDir(), session), 'utf8'));
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/** Notes when each prompt was sent, so a finished task knows how long it took and a new prompt cancels its alert. */
export async function promptHook(): Promise<void> {
  const input = await readInput();
  const session = safeName(input?.session_id);
  // Runs before every prompt, so it skips the keychain: being paired is enough.
  if (!session || !readConfig()) return;
  const dir = turnsDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, session), String(Date.now()));
  // Forget sessions from days ago.
  const old = Date.now() - 3 * 24 * 60 * 60 * 1000;
  for (const name of readdirSync(dir)) {
    try {
      if (statSync(join(dir, name)).mtimeMs < old) rmSync(join(dir, name), { force: true });
    } catch {
      // Another hook got there first.
    }
  }
}

/**
 * Claude finished (`Stop`) or stopped on an error (`StopFailure`). The hook must return at once, so it hands the
 * waiting to a separate process and exits. Scripted runs (`claude -p`) have nobody to tell, so they send nothing.
 */
export async function stopHook(type: 'finished' | 'failed'): Promise<void> {
  const input = await readInput();
  const session = safeName(input?.session_id);
  if (!input || !session || !readConfig() || !isInteractive()) return;
  const start = readStart(session);
  const message = typeof input.last_assistant_message === 'string' ? input.last_assistant_message.slice(0, 2000) : '';
  const event = {
    id: randomUUID(),
    type,
    minutes: start ? (Date.now() - start) / 60_000 : null,
    message,
    error: type === 'failed' && typeof input.error === 'string' ? input.error : null,
    cwd: typeof input.cwd === 'string' ? input.cwd : null,
  };
  const dir = pendingDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, `${event.id}.json`);
  const chain = await ancestors(process.ppid).catch(() => [process.ppid]);
  writeFileSync(file, JSON.stringify({ session, start, event, chain, finishedAt: Date.now() }), { mode: 0o600 });
  const entry = process.argv[1];
  if (!entry) return;
  spawn(process.execPath, [entry, 'hook', 'send-later', file], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

/**
 * Claude Code tells hooks how it was started. Print mode (`claude -p`) and the SDKs report `sdk-…`: a script,
 * not a person waiting. The terminal (`cli`) and the desktop app (`claude-desktop`) have someone to tell.
 */
function isInteractive(): boolean {
  return !(process.env.CLAUDE_CODE_ENTRYPOINT ?? '').startsWith('sdk');
}

/**
 * Runs apart from Claude Code: waits for the keyboard, then sends the alert unless the person is still there:
 * a new prompt came in, or Claude's app is in front and someone used the keyboard or mouse since it finished.
 */
export async function sendLater(file: string): Promise<void> {
  if (!file.startsWith(pendingDir()) || !existsSync(file)) return;
  await sleep(KEYBOARD_FIRST_MS);
  let pending: { session: string; start: number | null; event: Record<string, unknown>; chain?: number[]; finishedAt?: number };
  try {
    pending = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return;
  } finally {
    rmSync(file, { force: true });
  }
  // Someone sent another prompt in the meantime, so they were at the computer.
  if (readStart(pending.session) !== pending.start) return;
  if (pending.chain && pending.finishedAt && isPresent(await checkPresence(pending.chain), Date.now() - pending.finishedAt)) return;
  const conn = connection();
  if (!conn) return;
  await sendEvent(conn.server, conn.token, pending.event).catch(() => {});
}
