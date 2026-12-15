# yoohoo-cli

The `yoohoo` command that connects Claude Code and Codex to the Yoohoo app. Published to npm as `yoohoo-cli`. It is Yoohoo's only public code besides the Home Assistant integration, so everything committed here is public.

## Rules

- **Public repo:** no keys, tokens, server addresses or internal notes in code, comments, tests or commit messages. The server address comes from `--server` when connecting.
- **No dependencies.** The hook must work from a bare Node 20 install. Dev dependencies (TypeScript, Node types) are fine.
- **Fail quiet.** The hook runs inside Claude Code and Codex. Any error means print nothing and exit cleanly, so the agent asks at the keyboard.
- **Never touch real config in tests.** Point `HOME`, `XDG_CONFIG_HOME`, `CLAUDE_CONFIG_DIR` and `CODEX_HOME` at a temp folder when running the command by hand. `src/cli.test.ts` sets `CODEX_HOME`, `XDG_CONFIG_HOME` and `APPDATA` at the top; do the same for any new test that writes config.
- **Version:** `CLI_VERSION` in `src/version.ts` must equal `version` in `package.json`. A test checks.
- **Copy:** plain and calm, no hype words, no em dashes. Finished tasks of 2 minutes or more buzz; shorter ones show in the Feed without a buzz.

## Commands

- `npm test` builds with `tsc` and runs the tests.
- `scripts/release.sh [patch|minor|major|x.y.z]` bumps the version, tests, publishes to npm, commits, tags and pushes. Run it from a clean `main`, signed in to npm.
- After publishing, tell the app about the new version from the private Yoohoo repo (`pnpm announce:cli <version>`), which raises `cli_versions.latest_version` so the app asks people to update. Raise `min_version` there only when the connector stops working with older CLIs.

## The server side

The connector (`supabase/functions/connector`) lives in the private Yoohoo repo. A change to the requests this package makes (`src/api.ts`) needs a matching server change first, and a breaking one needs `min_version` raised once the new version is on npm.
