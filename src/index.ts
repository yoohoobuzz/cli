#!/usr/bin/env node
import { hostname } from 'node:os';

import { pair } from './api.js';
import { addHooks, removeHooks } from './claude.js';
import { addCodexHooks, removeCodexHooks } from './codex.js';
import { codexPermissionHook, codexQuestionHook, permissionHook, promptHook, sendLater, stopHook } from './hook.js';
import { installProgram } from './hooks-file.js';
import { claudeSettingsFile, codexHooksFile, type Agent } from './paths.js';
import { checkResetsSoon, syncResets } from './resets.js';
import { deleteToken, readConfig, readToken, saveToken, writeConfig } from './store.js';

const usage = `Yoohoo connects Claude Code and Codex to your phone.

  npx yoohoo-cli connect claude --code <code> --server <url>
  npx yoohoo-cli connect codex --code <code> --server <url>
      Pairs this computer. Yoohoo shows the full command: Sources, then Claude Code or Codex.
  npx yoohoo-cli@latest connect claude    (or codex)
      On a computer that's already paired, updates Yoohoo's hooks to this version.
  npx yoohoo-cli disconnect claude        (or codex)
      Removes the hooks and forgets this computer's token.
`;

const agentName: Record<Agent, string> = { claude: 'Claude Code', codex: 'Codex' };

function option(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

const addAgentHooks = (agent: Agent, entry: string) => (agent === 'claude' ? addHooks(entry) : addCodexHooks(entry));

function explain(agent: Agent, settingsFile: string) {
  if (agent === 'claude') {
    console.log('When you step away, Claude Code asks your phone: permissions, its questions and plans. You also hear when it finishes.');
    console.log(`While you're at the computer, nothing changes: your phone is asked only after 30 seconds with no answer. Added hooks to ${settingsFile}.`);
    console.log('If your phone doesn’t answer in 3 minutes, Claude Code keeps waiting for you here. Nothing is ever allowed on its own.');
    return;
  }
  console.log('When you step away, Codex asks your phone for permissions and questions. You also hear when it finishes.');
  console.log('You’re reminded 2 days and 1 day before a banked rate limit reset expires.');
  console.log(`While you're at the computer, nothing changes: Codex asks you here as usual. Added hooks to ${settingsFile}.`);
  console.log('If your phone doesn’t answer in 3 minutes, Codex asks you here. Nothing is ever allowed on its own.');
  if (process.platform === 'linux') console.log('On Linux, Yoohoo can’t tell when you step away, so permissions and questions stay here. Finished tasks still reach your phone.');
  console.log('');
  console.log('One more step: Codex runs new hooks only after you trust them. Open Codex and type /hooks,');
  console.log('or in the Codex app open Settings, then Hooks, and trust Yoohoo’s four hooks.');
}

async function connect(agent: Agent, args: string[]): Promise<number> {
  const code = option(args, 'code');
  const server = option(args, 'server') ?? process.env.YOOHOO_SERVER;

  // Already paired and no new code: bring the installed hooks up to this version.
  const existing = readConfig(agent);
  if (!code && existing && readToken(existing.store, agent)) {
    const settingsFile = addAgentHooks(agent, installProgram());
    console.log(`Updated Yoohoo on "${existing.machineName}".`);
    explain(agent, settingsFile);
    if (agent === 'codex') checkResetsSoon(true);
    return 0;
  }

  if (!code || !server) {
    console.error(`Open Yoohoo on your phone, go to Sources, add ${agentName[agent]}, and run the command it shows.`);
    return 1;
  }

  const name = hostname().replace(/\.local$/, '');
  let paired;
  try {
    paired = await pair(server, code, name, process.platform);
  } catch (e) {
    console.error(e instanceof Error ? e.message : 'Could not reach Yoohoo.');
    return 1;
  }

  const store = saveToken(paired.token, agent);
  writeConfig({ server, machineId: paired.machine_id, machineName: name, store }, agent);
  const settingsFile = addAgentHooks(agent, installProgram());

  console.log(`Connected as "${name}".`);
  explain(agent, settingsFile);
  if (agent === 'codex') checkResetsSoon(true);
  if (store === 'file') console.log('Your token is kept in a file only you can read, since this computer has no keychain.');
  return 0;
}

function disconnect(agent: Agent): number {
  const config = readConfig(agent);
  const removed = agent === 'claude' ? removeHooks() : removeCodexHooks();
  if (config) deleteToken(config.store, agent);
  const file = agent === 'claude' ? claudeSettingsFile() : codexHooksFile();
  console.log(removed ? `Removed Yoohoo's hooks from ${file}.` : 'No Yoohoo hooks were installed.');
  console.log(`To remove this computer from your account too, open Yoohoo, then Sources, then ${agentName[agent]}.`);
  return 0;
}

const [command, target, ...rest] = process.argv.slice(2);
const agent: Agent | null = target === 'claude' || target === 'codex' ? target : null;

if (command === 'hook') {
  // Hooks print nothing on any error, so the agent carries on as if Yoohoo weren't there.
  try {
    if (target === 'permission') await permissionHook();
    else if (target === 'prompt') await promptHook();
    else if (target === 'stop') await stopHook('finished');
    else if (target === 'stop-failure') await stopHook('failed');
    else if (target === 'codex-permission') await codexPermissionHook();
    else if (target === 'codex-question') await codexQuestionHook();
    else if (target === 'codex-prompt') {
      await promptHook('codex');
      checkResetsSoon();
    } else if (target === 'codex-stop') {
      await stopHook('finished', 'codex');
      checkResetsSoon();
    } else if (target === 'sync-resets') await syncResets();
    else if (target === 'send-later' && rest[0]) await sendLater(rest[0]);
  } catch {
    // Quiet on purpose.
  }
} else if (command === 'connect' && agent) {
  process.exitCode = await connect(agent, rest);
} else if (command === 'disconnect' && agent) {
  process.exitCode = disconnect(agent);
} else {
  console.log(usage);
  process.exitCode = command ? 1 : 0;
}
