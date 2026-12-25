# yoohoo-cli

[Yoohoo](https://yoohoo.buzz) shows alerts from the apps and services you use, all in one place. This command connects Claude Code and Codex to it, so their permission requests, questions and finished tasks reach your phone.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/feed-dark.png">
  <img src="docs/feed-light.png" alt="Yoohoo on an iPhone, showing a Claude Code permission request with Allow and Deny buttons" width="320">
</picture>

## What reaches your phone

- Permission requests, with Allow and Deny (and Always allow for Claude Code) on the lock screen.
- Claude's questions and plans, which you answer or approve from the phone.
- Finished tasks and errors. A task of 2 minutes or more buzzes. A shorter one shows in the Feed without a buzz.

Yoohoo asks your phone only after 30 seconds with no answer at the computer. If you are at the keyboard, the agent asks you there as usual. Nothing is ever allowed on its own. If nobody answers on the phone, the request goes back to the computer after a few minutes.

## Set up

1. Get Yoohoo on your phone: https://yoohoo.buzz/download?ref=gh-cli. It is free on iOS, Android and the web.
2. In Yoohoo, go to Sources, add Claude Code or Codex, and run the command it shows:

```bash
npx yoohoo-cli connect claude --code <code> --server <url>
```

```bash
npx yoohoo-cli connect codex --code <code> --server <url>
```

Needs Node 20 or newer. No dependencies.

For Claude Code, the command adds hooks to Claude Code's settings. When Claude Code needs permission and nobody answers at the computer for 30 seconds, Yoohoo asks your phone, unless Claude is in front and you've used the keyboard or mouse in the last 2 minutes. If your phone doesn't answer in 3 minutes, Claude Code keeps asking at the keyboard.

For Codex, it adds hooks to `~/.codex/hooks.json`. Codex runs them only after you trust them: open Codex and type `/hooks`, or in the Codex app go to Settings, then Hooks. While you're at the computer, Codex asks you there as usual. Once nobody has touched the keyboard or mouse for 30 seconds (2 minutes if Codex is in front), Yoohoo asks your phone instead, and hands the question back to the computer as soon as you return. On Linux, permission requests and questions stay at the keyboard.

You're also reminded 2 days and 1 day before a banked Codex rate limit reset expires. Every few hours, when you use Codex, Yoohoo asks Codex for your resets and sends only each one's id, status and expiry date. Your Codex sign-in stays with Codex.

## What is sent

The tool's name, a short summary of the request (a command or a file name) and your answer. Never file contents. If anything goes wrong, the hook prints nothing, so the agent asks at the keyboard as if Yoohoo weren't there.

## Undo it

```bash
npx yoohoo-cli disconnect claude
```

```bash
npx yoohoo-cli disconnect codex
```

This removes the hooks and forgets this computer's token. To remove the computer from your account too, open Yoohoo, then Sources, then Claude Code or Codex.

## Contributing

Issues and pull requests are welcome. The code has no dependencies and the tests run offline:

```bash
npm install
npm test
```

The Yoohoo server is not open source, so a change to what the command sends to it or expects back is best agreed in an issue first. See [AGENTS.md](AGENTS.md) for the rules the hook has to keep.

## Licence

[MIT](LICENSE)
