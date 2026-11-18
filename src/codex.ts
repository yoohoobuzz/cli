// Yoohoo's hooks in Codex's hooks.json. Codex runs a new or changed hook only after the person trusts it
// in /hooks (or Settings, then Hooks, in the Codex app), so `connect codex` says so.
import { addHooksTo, removeHooksFrom, type OurHook } from './hooks-file.js';
import { codexHooksFile } from './paths.js';

/** Longer than the phone's 3 minutes, so the hook ends itself before Codex cuts it off. */
const PERMISSION_TIMEOUT_SECONDS = 240;

export const codexHooks: OurHook[] = [
  { event: 'PermissionRequest', name: 'codex-permission', matcher: '*', timeout: PERMISSION_TIMEOUT_SECONDS },
  { event: 'PreToolUse', name: 'codex-question', matcher: '^request_user_input(_async)?$', timeout: PERMISSION_TIMEOUT_SECONDS },
  { event: 'UserPromptSubmit', name: 'codex-prompt', timeout: 10 },
  { event: 'Stop', name: 'codex-stop', timeout: 10 },
];

/** Registers the hooks and returns the hooks file it changed. */
export function addCodexHooks(entry: string): string {
  const file = codexHooksFile();
  addHooksTo(file, entry, codexHooks);
  return file;
}

export const removeCodexHooks = (): boolean => removeHooksFrom(codexHooksFile());
