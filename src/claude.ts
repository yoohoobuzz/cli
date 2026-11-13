// Yoohoo's hooks in Claude Code's settings.
import { addHooksTo, removeHooksFrom, type OurHook } from './hooks-file.js';
import { claudeSettingsFile } from './paths.js';

/** Longer than the keyboard's turn plus the phone's 3 minutes, so the hook ends itself before Claude Code cuts it off. */
const PERMISSION_TIMEOUT_SECONDS = 240;

const ourHooks: OurHook[] = [
  { event: 'PermissionRequest', name: 'permission', matcher: '*', timeout: PERMISSION_TIMEOUT_SECONDS },
  { event: 'UserPromptSubmit', name: 'prompt', timeout: 10 },
  { event: 'Stop', name: 'stop', timeout: 10 },
  { event: 'StopFailure', name: 'stop-failure', timeout: 10 },
];

/** Registers the hooks and returns the settings file it changed. */
export function addHooks(entry: string): string {
  const file = claudeSettingsFile();
  addHooksTo(file, entry, ourHooks);
  return file;
}

export const removeHooks = (): boolean => removeHooksFrom(claudeSettingsFile());
