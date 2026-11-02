// Runs when Claude Code is about to ask for permission. Asks the phone, waits, and answers for Claude.
// Whenever it can't get an answer (no network, phone silent, computer disconnected) it prints nothing,
// so Claude Code asks at the keyboard as usual. It never allows anything on its own.
import { askPhone, cancelRequest, waitForAnswer } from './api.js';
import { readConfig, readToken } from './store.js';

function decide(decision: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } })}\n`);
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

export async function permissionHook(): Promise<void> {
  const config = readConfig();
  const token = config ? readToken(config.store) : null;
  if (!config || !token) return;

  let input: Record<string, unknown>;
  try {
    input = JSON.parse(await readStdin());
  } catch {
    return;
  }
  if (input.hook_event_name !== 'PermissionRequest') return;

  let requestId: string | null = null;
  const giveUp = () => {
    if (requestId) void cancelRequest(config.server, token, requestId).catch(() => {}).finally(() => process.exit(0));
    else process.exit(0);
  };
  // If Claude Code stops this hook (the answer came from the keyboard), stop asking the phone too.
  process.on('SIGTERM', giveUp);
  process.on('SIGINT', giveUp);

  try {
    const asked = await askPhone(config.server, token, {
      tool_name: input.tool_name,
      tool_input: input.tool_input,
      cwd: input.cwd,
      session_id: input.session_id,
    });
    requestId = asked.id;
    const deadline = new Date(asked.expires_at).getTime();

    while (Date.now() < deadline) {
      const { status } = await waitForAnswer(config.server, token, asked.id, 25);
      if (status === 'allowed') return decide({ behavior: 'allow' });
      if (status === 'denied') return decide({ behavior: 'deny', message: 'Denied from your phone in Yoohoo.' });
      if (status === 'expired') return;
    }
    await cancelRequest(config.server, token, asked.id).catch(() => {});
  } catch {
    // Offline or disconnected: fall back to the normal prompt.
    if (requestId) await cancelRequest(config.server, token, requestId).catch(() => {});
  }
}
