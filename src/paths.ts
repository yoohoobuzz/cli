import { homedir } from 'node:os';
import { join } from 'node:path';

/** The coding agents Yoohoo connects. Each pairs as its own source, with its own token. */
export type Agent = 'claude' | 'codex';

/** Where Yoohoo keeps its own files on this computer. */
export const configDir = (): string =>
  process.platform === 'win32'
    ? join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'yoohoo')
    : join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'yoohoo');

/** The copy of this program the hooks run, so they keep working without npx. */
export const installDir = (): string => join(configDir(), 'bin');

/** Claude Code's file keeps its first name, so computers paired before Codex keep working. */
export const configFile = (agent: Agent = 'claude'): string => join(configDir(), agent === 'claude' ? 'config.json' : `config-${agent}.json`);

/** Claude Code's own settings, where hooks are registered. */
export const claudeSettingsFile = (): string => join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'settings.json');

/** Codex's hooks file, in `$CODEX_HOME` (normally `~/.codex`). */
export const codexHooksFile = (): string => join(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'hooks.json');
