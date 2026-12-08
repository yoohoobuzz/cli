# yoohoo

Sends Claude Code's and Codex's permission requests to your phone, so you can answer them away from the keyboard.

Open Yoohoo, go to Sources, add Claude Code or Codex, and run the command it shows:

```bash
npx yoohoo-cli connect claude --code <code> --server <url>
```

```bash
npx yoohoo-cli connect codex --code <code> --server <url>
```

**Claude Code:** adds hooks to Claude Code's settings. When Claude Code needs permission and nobody answers at the computer for 30 seconds, Yoohoo asks your phone, unless Claude is in front and you've used the keyboard or mouse in the last 2 minutes. If your phone doesn't answer in 3 minutes, Claude Code keeps asking at the keyboard.

**Codex:** adds hooks to `~/.codex/hooks.json`. Codex runs them only after you trust them: open Codex and type `/hooks`, or in the Codex app go to Settings, then Hooks. While you're at the computer, Codex asks you there as usual. Once nobody has touched the keyboard or mouse for 30 seconds (2 minutes if Codex is in front), Yoohoo asks your phone instead, and hands the question back to the computer as soon as you return. On Linux, permission requests and questions stay at the keyboard.

Both tell you when a task finishes. Nothing is ever allowed on its own.

To undo it:

```bash
npx yoohoo-cli disconnect claude
```

```bash
npx yoohoo-cli disconnect codex
```

This removes the hooks and forgets this computer's token. To remove the computer from your account too, open Yoohoo, then Sources, then Claude Code or Codex.

Needs Node 20 or newer. No dependencies.
