// Adds and removes Yoohoo's hooks in an agent's hooks file (Claude Code's settings.json, Codex's hooks.json).
// Both use the same shape: { hooks: { <event>: [{ matcher?, hooks: [{ type, command, timeout }] }] } }.
// Everything else in the file is left as it was.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { installDir } from './paths.js';

/** One hook Yoohoo adds: the agent's event, the `yoohoo hook` word that handles it, and its timeout in seconds. */
export interface OurHook {
  event: string;
  name: string;
  matcher?: string;
  timeout: number;
}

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
  for (const file of readdirSync(from)) if (file.endsWith('.js') && !file.endsWith('.test.js')) copyFileSync(join(from, file), join(to, file));
  writeFileSync(join(to, 'package.json'), '{ "type": "module" }\n');
  return join(to, 'index.js');
}

const hookCommand = (entry: string, name: string) => `${quote(process.execPath)} ${quote(entry)} hook ${name}`;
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

/** Registers the hooks. Safe to run again: it replaces its own entries instead of adding more. */
export function addHooksTo(file: string, entry: string, ours: OurHook[]): void {
  const settings = readSettings(file);
  const hooks = (settings.hooks ??= {});
  for (const h of ours) {
    const others = (hooks[h.event] ?? []).filter((e) => !isOurs(e));
    const command = { type: 'command', command: hookCommand(entry, h.name), timeout: h.timeout };
    hooks[h.event] = [...others, h.matcher ? { matcher: h.matcher, hooks: [command] } : { hooks: [command] }];
  }
  writeSettings(file, settings);
}

/** Takes out every hook Yoohoo added, under any event, and leaves the rest. Says whether it found any. */
export function removeHooksFrom(file: string): boolean {
  if (!existsSync(file)) return false;
  const settings = readSettings(file);
  if (!settings.hooks) return false;
  let removed = false;
  for (const [event, entries] of Object.entries(settings.hooks)) {
    const kept = entries.filter((e) => !isOurs(e));
    if (kept.length === entries.length) continue;
    removed = true;
    if (kept.length > 0) settings.hooks[event] = kept;
    else delete settings.hooks[event];
  }
  if (!removed) return false;
  if (Object.keys(settings.hooks).length === 0) delete settings.hooks;
  writeSettings(file, settings);
  return true;
}
