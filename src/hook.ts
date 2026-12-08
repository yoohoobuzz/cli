// The hooks Claude Code and Codex run. Each one asks the phone only when nobody is at the keyboard.
// Claude Code shows its own prompt while a hook runs, so its hook waits first (30 seconds, and for as long as Claude
// is in front and the keyboard or mouse is in use), and Claude Code stops it if the person answers at the computer. Codex shows its prompt only after the hook ends, so its hook asks the phone only
// when the computer has been left alone, and hands the question back the moment someone touches it.
// Whenever a hook can't get an answer (no network, phone silent, computer disconnected) it prints nothing,
// so the agent asks at the keyboard as usual. It never allows anything on its own.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { askPhone, cancelRequest, sendEvent, waitForAnswer, type Answer } from './api.js';
import { configDir, type Agent } from './paths.js';
import { ancestorCommands, ancestors, checkPresence, isPresent, type Presence } from './presence.js';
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

function connection(agent: Agent = 'claude') {
  const config = readConfig(agent);
  const token = config ? readToken(config.store, agent) : null;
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

/**
 * Still at the agent: its app is in front and the keyboard or mouse was used in the last 2 minutes, so a slow answer
 * (reading a long plan or question) stays at the keyboard. Unknown (Linux, a failed check) is not "still there": the
 * phone is asked after 30 seconds as before.
 */
export const stillAtClaude = (p: Presence) => isPresent(p, AT_APP_IDLE_MS);

export async function permissionHook(): Promise<void> {
  const conn = connection();
  if (!conn) return;
  const input = await readInput();
  if (!input || input.hook_event_name !== 'PermissionRequest') return;
  // Taken now, while the shell between this hook and Claude Code is still there, to find the app it runs in.
  const chain = await ancestors(process.ppid).catch(() => [process.ppid]);

  let requestId: string | null = null;
  const giveUp = () => {
    if (requestId) void cancelRequest(conn.server, conn.token, requestId).catch(() => {}).finally(() => process.exit(0));
    else process.exit(0);
  };
  // If Claude Code stops this hook (the answer came from the keyboard), stop asking the phone too.
  process.on('SIGTERM', giveUp);
  process.on('SIGINT', giveUp);

  await sleep(KEYBOARD_FIRST_MS);
  // Someone still at Claude is taking their time: keep the question at the keyboard until they step away.
  while (stillAtClaude(await checkPresence(chain))) await sleep(RECHECK_MS);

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

// ---------- Codex ----------

/** How long without keyboard or mouse before the computer counts as left alone, when the agent's app isn't in front. */
export const AWAY_AFTER_MS = 30_000;
/** The same, while the agent's app is in front: reading a plan or a long question takes longer than 30 seconds. */
export const AT_APP_IDLE_MS = 120_000;
/** How often the Codex hook checks whether someone came back while the phone is asked. */
const RECHECK_MS = 3000;

/**
 * Nobody has touched the computer for a while: 30 seconds, or 2 minutes while the agent's app is in front.
 * Unknown (Linux, a failed check) is not away: the keyboard keeps the question.
 */
export const isAway = (p: Presence) => p.idleMs !== null && p.idleMs >= (p.claudeInFront === true ? AT_APP_IDLE_MS : AWAY_AFTER_MS);

/** Someone used the keyboard or mouse in the last `sinceMs`. */
export const cameBack = (p: Presence, sinceMs: number) => p.idleMs !== null && p.idleMs < sinceMs;

/**
 * Asks the phone for Codex and hands the question back to Codex's own prompt if anyone returns. Codex can't show its
 * prompt until the hook ends, so waiting for the keyboard first would leave someone at the computer looking at a
 * spinner. Instead it asks the phone straight away, but only when the computer has been left alone.
 * `respond` turns the phone's answer into what Codex needs, or prints nothing to leave the question at the keyboard.
 */
async function codexAsk(event: string, request: (input: Record<string, unknown>) => Record<string, unknown> | null, respond: (answer: Answer) => void): Promise<void> {
  const conn = connection('codex');
  if (!conn) return;
  const input = await readInput();
  if (!input || input.hook_event_name !== event) return;
  const body = request(input);
  if (!body) return;
  // Taken now, while the shell between this hook and Codex is still there, to find the app it runs in.
  const chain = await ancestors(process.ppid).catch(() => [process.ppid]);
  if (!isAway(await checkPresence(chain))) return;

  let requestId: string | null = null;
  let done = false;
  let watch: ReturnType<typeof setInterval> | undefined;
  const handBack = async () => {
    if (done) return;
    done = true;
    clearInterval(watch);
    if (requestId) await cancelRequest(conn.server, conn.token, requestId).catch(() => {});
    process.exit(0);
  };
  process.on('SIGTERM', () => void handBack());
  process.on('SIGINT', () => void handBack());

  try {
    const asked = await askPhone(conn.server, conn.token, { ...body, cwd: input.cwd, session_id: input.session_id });
    requestId = asked.id;
    const askedAt = Date.now();
    watch = setInterval(() => {
      void checkPresence(chain).then((p) => {
        if (cameBack(p, Date.now() - askedAt)) void handBack();
      });
    }, RECHECK_MS);
    const deadline = new Date(asked.expires_at).getTime();

    while (!done && Date.now() < deadline) {
      const answer = await waitForAnswer(conn.server, conn.token, asked.id, 25);
      if (done) return;
      if (answer.status === 'pending') continue;
      done = true;
      clearInterval(watch);
      return respond(answer);
    }
    if (!done) await handBack();
  } catch {
    // Offline or disconnected: fall back to Codex's own prompt.
    await handBack();
  }
}

/**
 * Codex's permission request. Codex has no "don't ask again" for hooks, so the phone only offers Allow and Deny.
 */
export const codexPermissionHook = () =>
  codexAsk(
    'PermissionRequest',
    (input) => ({ tool_name: input.tool_name, tool_input: input.tool_input }),
    (answer) => {
      if (answer.status === 'allowed') decide({ behavior: 'allow' });
      else if (answer.status === 'denied') decide({ behavior: 'deny', message: 'Denied from your phone in Yoohoo.' });
    },
  );

// ---------- Codex questions ----------

/**
 * Codex's multiple-choice questions (`request_user_input`, and its async twin) in the shape the phone already
 * shows for Claude's. The sync tool sends `{ header, question, options: [{ label, description }] }`, the async one
 * `{ title, options: [label] }`. Null when there is nothing the phone could show.
 */
export function codexQuestions(toolInput: unknown): { question: string; header: string; multiSelect: boolean; options: { label: string; description: string }[] }[] | null {
  const list = (toolInput as { questions?: unknown } | null)?.questions;
  if (!Array.isArray(list) || list.length === 0) return null;
  const out = [];
  for (const item of list) {
    const q = (item ?? {}) as Record<string, unknown>;
    const question = typeof q.question === 'string' ? q.question : typeof q.title === 'string' ? q.title : '';
    if (!question || !Array.isArray(q.options)) return null;
    const options = q.options.flatMap((o) => {
      if (typeof o === 'string') return o ? [{ label: o, description: '' }] : [];
      const obj = (o ?? {}) as Record<string, unknown>;
      return typeof obj.label === 'string' && obj.label ? [{ label: obj.label, description: typeof obj.description === 'string' ? obj.description : '' }] : [];
    });
    if (options.length === 0) return null;
    out.push({ question, header: typeof q.header === 'string' ? q.header : '', multiSelect: false, options });
  }
  return out;
}

/** The block message Codex's model reads in place of the person's answer. */
export function codexQuestionReason(answers: Record<string, string>): string {
  const lines = Object.entries(answers).map(([question, answer]) => `${question} = ${answer}`);
  return `The user already answered this from their phone in Yoohoo. Answers: ${lines.join('; ')}. Do not ask again; continue with these answers.`;
}

/**
 * Codex's questions. A hook can't fill in the answers, so it blocks the question and gives the model the phone's
 * answers as the reason. Skipped or unanswered, it prints nothing and Codex asks at the keyboard.
 */
export const codexQuestionHook = () =>
  codexAsk(
    'PreToolUse',
    (input) => {
      if (input.tool_name !== 'request_user_input' && input.tool_name !== 'request_user_input_async') return null;
      const questions = codexQuestions(input.tool_input);
      return questions ? { tool_name: 'AskUserQuestion', tool_input: { questions } } : null;
    },
    (answer) => {
      if (answer.status !== 'allowed' || !answer.answers || typeof answer.answers !== 'object' || Object.keys(answer.answers).length === 0) return;
      process.stdout.write(
        `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: codexQuestionReason(answer.answers) } })}\n`,
      );
    },
  );

const valueOptions = new Set(['-c', '--config', '-C', '--cd', '-m', '--model', '-p', '--profile', '-s', '--sandbox', '-a', '--ask-for-approval', '-i', '--image', '--enable', '--disable', '--remote', '--local-provider']);

/**
 * Whether Codex was started by a script (`codex exec`, `codex review`), from the command lines of the hook's parents.
 * Codex sets no variable for this, and scripted runs never ask for approval, so only finished alerts need it.
 */
export function isCodexScript(commands: string[]): boolean {
  for (const command of commands) {
    const words = command.trim().split(/\s+/);
    const at = words.findIndex((w) => /(^|[\\/])codex(\.js|\.exe)?$/.test(w));
    if (at < 0) continue;
    for (let i = at + 1; i < words.length; i++) {
      const w = words[i];
      if (valueOptions.has(w)) i++;
      else if (!w.startsWith('-')) return w === 'exec' || w === 'e' || w === 'review';
    }
    return false;
  }
  return false;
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
export async function promptHook(agent: Agent = 'claude'): Promise<void> {
  const input = await readInput();
  const session = safeName(input?.session_id);
  // Runs before every prompt, so it skips the keychain: being paired is enough.
  if (!session || !readConfig(agent)) return;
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
export async function stopHook(type: 'finished' | 'failed', agent: Agent = 'claude'): Promise<void> {
  const input = await readInput();
  const session = safeName(input?.session_id);
  if (!input || !session || !readConfig(agent) || !(await isInteractive(agent))) return;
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
  writeFileSync(file, JSON.stringify({ agent, session, start, event, chain, finishedAt: Date.now() }), { mode: 0o600 });
  const entry = process.argv[1];
  if (!entry) return;
  spawn(process.execPath, [entry, 'hook', 'send-later', file], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

/**
 * Whether a person started this run. Claude Code tells hooks how it was started: print mode (`claude -p`) and the
 * SDKs report `sdk-…`, while the terminal (`cli`) and the desktop app (`claude-desktop`) have someone to tell.
 * Codex says nothing, so its parents' command lines are read instead.
 */
async function isInteractive(agent: Agent): Promise<boolean> {
  if (agent === 'codex') return !isCodexScript(await ancestorCommands(process.ppid).catch(() => []));
  return !(process.env.CLAUDE_CODE_ENTRYPOINT ?? '').startsWith('sdk');
}

/**
 * Runs apart from Claude Code: waits for the keyboard, then sends the alert unless the person is still there:
 * a new prompt came in, or Claude's app is in front and someone used the keyboard or mouse since it finished.
 */
export async function sendLater(file: string): Promise<void> {
  if (!file.startsWith(pendingDir()) || !existsSync(file)) return;
  await sleep(KEYBOARD_FIRST_MS);
  let pending: { agent?: Agent; session: string; start: number | null; event: Record<string, unknown>; chain?: number[]; finishedAt?: number };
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
  const conn = connection(pending.agent === 'codex' ? 'codex' : 'claude');
  if (!conn) return;
  await sendEvent(conn.server, conn.token, pending.event).catch(() => {});
}
