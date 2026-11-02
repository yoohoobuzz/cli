import { homedir } from 'node:os';
import { join } from 'node:path';

/** Where Yoohoo keeps its own files on this computer. */
export const configDir = (): string =>
  process.platform === 'win32'
    ? join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'yoohoo')
    : join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'yoohoo');

/** The copy of this program the Claude Code hook runs, so it keeps working without npx. */
export const installDir = (): string => join(configDir(), 'bin');

export const configFile = (): string => join(configDir(), 'config.json');

/** Claude Code's own settings, where hooks are registered. */
export const claudeSettingsFile = (): string => join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'settings.json');
