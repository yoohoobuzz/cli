# yoohoo

Sends Claude Code's permission questions to your phone, so you can answer them away from the keyboard.

Open Yoohoo, go to Sources, add Claude Code, and run the command it shows:

```bash
npx yoohoo-cli connect claude --code <code> --server <url>
```

It adds a hook to Claude Code's settings. When Claude Code needs permission, Yoohoo asks your phone first. If your phone doesn't answer in 3 minutes, Claude Code asks you at the keyboard as usual. Nothing is ever allowed on its own.

To undo it:

```bash
npx yoohoo-cli disconnect claude
```

This removes the hook and forgets this computer's token. To remove the computer from your account too, open Yoohoo, then Sources, then Claude Code.

Needs Node 20 or newer. No dependencies.
