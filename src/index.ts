#!/usr/bin/env node
import { hostname } from 'node:os';

import { pair } from './api.js';
import { addHooks, installProgram, removeHooks } from './claude.js';
import { permissionHook, promptHook, sendLater, stopHook } from './hook.js';
import { claudeSettingsFile } from './paths.js';
import { deleteToken, readConfig, readToken, saveToken, writeConfig } from './store.js';

const usage = `Yoohoo connects Claude Code to your phone.

  npx yoohoo-cli connect claude --code <code> --server <url>
      Pairs this computer. Yoohoo shows the full command: Sources, then Claude Code.
  npx yoohoo-cli@latest connect claude
      On a computer that's already paired, updates Yoohoo's hooks to this version.
  npx yoohoo-cli disconnect claude
      Removes the hooks and forgets this computer's token.
`;

function option(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

function explain(settingsFile: string) {
  console.log('When you step away, Claude Code asks your phone: permissions, its questions and plans. You also hear when it finishes.');
  console.log(`While you're at the computer, nothing changes: your phone is asked only after 30 seconds with no answer. Added hooks to ${settingsFile}.`);
  console.log('If your phone doesn’t answer in 3 minutes, Claude Code keeps waiting for you here. Nothing is ever allowed on its own.');
}

async function connect(args: string[]): Promise<number> {
  const code = option(args, 'code');
  const server = option(args, 'server') ?? process.env.YOOHOO_SERVER;

  // Already paired and no new code: bring the installed hooks up to this version.
  const existing = readConfig();
  if (!code && existing && readToken(existing.store)) {
    const settingsFile = addHooks(installProgram());
    console.log(`Updated Yoohoo on "${existing.machineName}".`);
    explain(settingsFile);
    return 0;
  }

  if (!code || !server) {
    console.error('Open Yoohoo on your phone, go to Sources, add Claude Code, and run the command it shows.');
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

  const store = saveToken(paired.token);
  writeConfig({ server, machineId: paired.machine_id, machineName: name, store });
  const settingsFile = addHooks(installProgram());

  console.log(`Connected as "${name}".`);
  explain(settingsFile);
  if (store === 'file') console.log('Your token is kept in a file only you can read, since this computer has no keychain.');
  return 0;
}

function disconnect(): number {
  const config = readConfig();
  const removed = removeHooks();
  if (config) deleteToken(config.store);
  console.log(removed ? `Removed Yoohoo's hooks from ${claudeSettingsFile()}.` : 'No Yoohoo hooks were installed.');
  console.log('To remove this computer from your account too, open Yoohoo, then Sources, then Claude Code.');
  return 0;
}

const [command, target, ...rest] = process.argv.slice(2);

if (command === 'hook') {
  // Hooks print nothing on any error, so Claude Code carries on as if Yoohoo weren't there.
  try {
    if (target === 'permission') await permissionHook();
    else if (target === 'prompt') await promptHook();
    else if (target === 'stop') await stopHook('finished');
    else if (target === 'stop-failure') await stopHook('failed');
    else if (target === 'send-later' && rest[0]) await sendLater(rest[0]);
  } catch {
    // Quiet on purpose.
  }
} else if (command === 'connect' && target === 'claude') {
  process.exitCode = await connect(rest);
} else if (command === 'disconnect' && target === 'claude') {
  process.exitCode = disconnect();
} else {
  console.log(usage);
  process.exitCode = command ? 1 : 0;
}
