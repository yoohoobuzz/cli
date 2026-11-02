// Adds and removes Yoohoo's permission hook in Claude Code's settings, leaving everything else as it was.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { claudeSettingsFile, installDir } from './paths.js';

/** Longer than the phone is given to answer, so the hook ends itself before Claude Code cuts it off. */
const HOOK_TIMEOUT_SECONDS = 200;

interface HookEntry {
  matcher?: string;
  hooks?: { type?: string; command?: string; timeout?: number }[];
}

interface Settings {
  hooks?: Record<string, HookEntry[]>;
  [key: string]: unknown;
}

const quote = (path: string) => `"${path}"`;

/** Copies this program next to the config, so the hook doesn't need npx or a network to start. */
export function installProgram(): string {
  const from = dirname(fileURLToPath(import.meta.url));
  const to = installDir();
  mkdirSync(to, { recursive: true, mode: 0o700 });
  for (const file of readdirSync(from)) if (file.endsWith('.js')) copyFileSync(join(from, file), join(to, file));
  writeFileSync(join(to, 'package.json'), '{ "type": "module" }\n');
  return join(to, 'index.js');
}

const hookCommand = (entry: string) => `${quote(process.execPath)} ${quote(entry)} hook permission`;
const isOurs = (entry: HookEntry) => entry.hooks?.some((h) => h.command?.includes(installDir())) ?? false;

function readSettings(file: string): Settings {
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Settings;
  } catch {
    throw new Error(`${file} isn't valid JSON, so Yoohoo left it alone. Fix it, then run this again.`);
  }
}

function writeSettings(file: string, settings: Settings) {
  mkdirSync(dirname(file), { recursive: true });
  const backup = `${file}.yoohoo-backup`;
  if (existsSync(file) && !existsSync(backup)) copyFileSync(file, backup);
  const tmp = `${file}.yoohoo-tmp`;
  writeFileSync(tmp, `${JSON.stringify(settings, null, 2)}\n`);
  renameSync(tmp, file);
}

/** Registers the hook. Safe to run again: it replaces its own entry instead of adding another. */
export function addPermissionHook(entry: string): string {
  const file = claudeSettingsFile();
  const settings = readSettings(file);
  const hooks = (settings.hooks ??= {});
  const others = (hooks.PermissionRequest ?? []).filter((e) => !isOurs(e));
  hooks.PermissionRequest = [...others, { matcher: '*', hooks: [{ type: 'command', command: hookCommand(entry), timeout: HOOK_TIMEOUT_SECONDS }] }];
  writeSettings(file, settings);
  return file;
}

export function removePermissionHook(): boolean {
  const file = claudeSettingsFile();
  if (!existsSync(file)) return false;
  const settings = readSettings(file);
  const before = settings.hooks?.PermissionRequest ?? [];
  const after = before.filter((e) => !isOurs(e));
  if (after.length === before.length) return false;
  if (after.length > 0) settings.hooks!.PermissionRequest = after;
  else delete settings.hooks!.PermissionRequest;
  if (settings.hooks && Object.keys(settings.hooks).length === 0) delete settings.hooks;
  writeSettings(file, settings);
  return true;
}
