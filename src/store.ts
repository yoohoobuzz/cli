// Keeps this computer's token out of plain files where the system has a safe place for it.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { dirname, join } from 'node:path';

import { configDir, configFile, type Agent } from './paths.js';

export type StoreKind = 'keychain' | 'secret-service' | 'file';

export interface Config {
  server: string;
  machineId: string;
  machineName: string;
  store: StoreKind;
}

/** Claude Code keeps its first names, so computers paired before Codex keep working. */
const service = (agent: Agent) => `yoohoo-${agent}`;
const tokenFile = (agent: Agent) => join(configDir(), agent === 'claude' ? 'token' : `token-${agent}`);

function run(cmd: string, args: string[], input?: string) {
  return spawnSync(cmd, args, { input, encoding: 'utf8', timeout: 10_000 });
}

function ensureDir(path: string) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
}

export function readConfig(agent: Agent = 'claude'): Config | null {
  try {
    return JSON.parse(readFileSync(configFile(agent), 'utf8')) as Config;
  } catch {
    return null;
  }
}

export function writeConfig(config: Config, agent: Agent = 'claude'): void {
  ensureDir(configDir());
  writeFileSync(configFile(agent), `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
}

/** Saves the token and says where it went: the Keychain, the desktop keyring, or a file only you can read. */
export function saveToken(token: string, agent: Agent = 'claude'): StoreKind {
  const SERVICE = service(agent);
  if (process.platform === 'darwin') {
    // `security -i` reads commands from stdin, so the token never shows up in the process list.
    const r = run('security', ['-i'], `add-generic-password -U -a "${userInfo().username}" -s "${SERVICE}" -w "${token}"\n`);
    if (r.status === 0 && !r.stderr?.includes('security:')) return 'keychain';
  } else if (process.platform === 'linux') {
    const r = run('secret-tool', ['store', '--label=Yoohoo', 'service', SERVICE], token);
    if (r.status === 0) return 'secret-service';
  }
  ensureDir(configDir());
  writeFileSync(tokenFile(agent), token, { mode: 0o600 });
  chmodSync(tokenFile(agent), 0o600);
  return 'file';
}

export function readToken(store: StoreKind, agent: Agent = 'claude'): string | null {
  const SERVICE = service(agent);
  if (store === 'keychain') {
    const r = run('security', ['find-generic-password', '-a', userInfo().username, '-s', SERVICE, '-w']);
    return r.status === 0 ? r.stdout.trim() : null;
  }
  if (store === 'secret-service') {
    const r = run('secret-tool', ['lookup', 'service', SERVICE]);
    return r.status === 0 ? r.stdout.trim() : null;
  }
  return existsSync(tokenFile(agent)) ? readFileSync(tokenFile(agent), 'utf8').trim() : null;
}

export function deleteToken(store: StoreKind, agent: Agent = 'claude'): void {
  const SERVICE = service(agent);
  if (store === 'keychain') run('security', ['delete-generic-password', '-a', userInfo().username, '-s', SERVICE]);
  else if (store === 'secret-service') run('secret-tool', ['clear', 'service', SERVICE]);
  else if (existsSync(tokenFile(agent))) writeFileSync(tokenFile(agent), '');
}

export const ensureParent = (file: string) => ensureDir(dirname(file));
