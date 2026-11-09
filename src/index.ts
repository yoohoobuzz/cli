#!/usr/bin/env node
import { hostname } from 'node:os';

import { pair } from './api.js';
import { addPermissionHook, installProgram, removePermissionHook } from './claude.js';
import { permissionHook } from './hook.js';
import { claudeSettingsFile } from './paths.js';
import { deleteToken, readConfig, saveToken, writeConfig } from './store.js';

const usage = `Yoohoo connects Claude Code to your phone.

  npx yoohoo-cli connect claude --code <code> --server <url>
      Pairs this computer. Yoohoo shows the full command: Sources, then Claude Code.
  npx yoohoo-cli disconnect claude
      Removes the hook and forgets this computer's token.
`;

function option(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

async function connect(args: string[]): Promise<number> {
  const code = option(args, 'code');
  const server = option(args, 'server') ?? process.env.YOOHOO_SERVER;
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
  const settingsFile = addPermissionHook(installProgram());

  console.log(`Connected as "${name}".`);
  console.log(`Claude Code will now ask your phone before it runs anything that needs permission. Added a hook to ${settingsFile}.`);
  if (store === 'file') console.log('Your token is kept in a file only you can read, since this computer has no keychain.');
  console.log('If your phone doesn’t answer in 3 minutes, Claude Code asks you here as usual. Nothing is ever allowed on its own.');
  return 0;
}

function disconnect(): number {
  const config = readConfig();
  const removed = removePermissionHook();
  if (config) deleteToken(config.store);
  console.log(removed ? `Removed the hook from ${claudeSettingsFile()}.` : 'No Yoohoo hook was installed.');
  console.log('To remove this computer from your account too, open Yoohoo, then Sources, then Claude Code.');
  return 0;
}

const [command, target, ...rest] = process.argv.slice(2);

if (command === 'hook' && target === 'permission') {
  await permissionHook();
} else if (command === 'connect' && target === 'claude') {
  process.exitCode = await connect(rest);
} else if (command === 'disconnect' && target === 'claude') {
  process.exitCode = disconnect();
} else {
  console.log(usage);
  process.exitCode = command ? 1 : 0;
}
