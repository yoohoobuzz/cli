import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { addCodexHooks, removeCodexHooks } from './codex.js';
import { cameBack, codexQuestionReason, codexQuestions, isAway, isCodexScript, stillAtClaude } from './hook.js';
import { installDir } from './paths.js';
import { CLI_VERSION } from './version.js';

// Never touch the real config folders.
const home = mkdtempSync(join(tmpdir(), 'yoohoo-test-'));
process.env.CODEX_HOME = join(home, 'codex');
process.env.XDG_CONFIG_HOME = join(home, 'config');
process.env.APPDATA = join(home, 'config');

test('Codex hooks go into hooks.json beside the person’s own, and come out again', () => {
  const file = join(process.env.CODEX_HOME!, 'hooks.json');
  const theirs = { matcher: '^Bash$', hooks: [{ type: 'command', command: 'echo theirs', timeout: 5 }] };
  addCodexHooks(join(installDir(), 'index.js'));
  const before = JSON.parse(readFileSync(file, 'utf8'));
  before.hooks.PreToolUse = [theirs];
  before.hooks.Stop.unshift(theirs);
  writeFileSync(file, JSON.stringify(before));

  // Running connect again replaces Yoohoo's entries instead of adding more.
  addCodexHooks(join(installDir(), 'index.js'));
  const after = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(Object.keys(after.hooks).sort(), ['PermissionRequest', 'PreToolUse', 'Stop', 'UserPromptSubmit']);
  assert.equal(after.hooks.Stop.length, 2);
  assert.equal(after.hooks.PreToolUse.length, 2);
  assert.equal(after.hooks.PreToolUse[1].matcher, '^request_user_input(_async)?$');
  assert.match(after.hooks.PreToolUse[1].hooks[0].command, /index\.js" hook codex-question$/);
  assert.equal(after.hooks.PermissionRequest.length, 1);
  assert.equal(after.hooks.PermissionRequest[0].matcher, '*');
  assert.match(after.hooks.PermissionRequest[0].hooks[0].command, /index\.js" hook codex-permission$/);
  assert.equal(after.hooks.PermissionRequest[0].hooks[0].timeout, 240);

  assert.equal(removeCodexHooks(), true);
  const removed = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(removed, { hooks: { Stop: [theirs], PreToolUse: [theirs] } });
  assert.equal(removeCodexHooks(), false);
});

test('a scripted Codex run is told apart from a person', () => {
  assert.equal(isCodexScript(['codex exec --skip-git-repo-check "fix the tests"']), true);
  assert.equal(isCodexScript(['/opt/homebrew/bin/codex -m gpt-6-luna -C /tmp e "hi"']), true);
  assert.equal(isCodexScript(['node /usr/lib/node_modules/@openai/codex/bin/codex.js review']), true);
  assert.equal(isCodexScript(['/bin/sh -c node hook.js', 'codex --dangerously-bypass-hook-trust -C /work']), false);
  assert.equal(isCodexScript(['codex "explain exec"']), false);
  assert.equal(isCodexScript(['codex app-server']), false);
  assert.equal(isCodexScript(['/Applications/Codex.app/Contents/MacOS/Codex']), false);
  assert.equal(isCodexScript([]), false);
});

test('the phone is asked only when the computer has been left alone', () => {
  assert.equal(isAway({ idleMs: 45_000, claudeInFront: false }), true);
  assert.equal(isAway({ idleMs: 45_000, claudeInFront: null }), true);
  assert.equal(isAway({ idleMs: 2_000, claudeInFront: false }), false);
  // Codex's app in front: reading for a minute isn't leaving; 2 minutes of silence is.
  assert.equal(isAway({ idleMs: 45_000, claudeInFront: true }), false);
  assert.equal(isAway({ idleMs: 121_000, claudeInFront: true }), true);
  // Unknown keeps the question at the keyboard, since Codex can't show its prompt while the hook waits.
  assert.equal(isAway({ idleMs: null, claudeInFront: null }), false);
  assert.equal(cameBack({ idleMs: 1_000, claudeInFront: true }, 9_000), true);
  assert.equal(cameBack({ idleMs: 40_000, claudeInFront: true }, 9_000), false);
  assert.equal(cameBack({ idleMs: null, claudeInFront: null }, 9_000), false);
});

test('Codex questions of both shapes become the phone’s question format', () => {
  const sync = { questions: [{ header: 'Color', id: 'color', question: 'Color?', options: [{ label: 'red', description: 'Choose red.' }, { label: 'blue', description: '' }] }] };
  assert.deepEqual(codexQuestions(sync), [
    { question: 'Color?', header: 'Color', multiSelect: false, options: [{ label: 'red', description: 'Choose red.' }, { label: 'blue', description: '' }] },
  ]);
  const async = { questions: [{ title: 'Color?', options: ['red', 'blue'] }] };
  assert.deepEqual(codexQuestions(async)?.[0].options, [{ label: 'red', description: '' }, { label: 'blue', description: '' }]);
  assert.equal(codexQuestions({ questions: [] }), null);
  assert.equal(codexQuestions({ questions: [{ question: 'No options' }] }), null);
  assert.equal(codexQuestions(null), null);
  assert.match(codexQuestionReason({ 'Color?': 'blue' }), /Color\? = blue/);
});

test('Claude keeps a question at the keyboard while someone is at Claude, and asks the phone once they step away', () => {
  assert.equal(stillAtClaude({ idleMs: 4000, claudeInFront: true }), true);
  // Reading a long plan without touching anything still counts as being there.
  assert.equal(stillAtClaude({ idleMs: 90_000, claudeInFront: true }), true);
  // Gone quiet for 2 minutes, or working in another app: the phone is asked.
  assert.equal(stillAtClaude({ idleMs: 121_000, claudeInFront: true }), false);
  assert.equal(stillAtClaude({ idleMs: 1000, claudeInFront: false }), false);
  // Can't tell (Linux, a failed check): asked after 30 seconds as before.
  assert.equal(stillAtClaude({ idleMs: null, claudeInFront: null }), false);
  assert.equal(stillAtClaude({ idleMs: 1000, claudeInFront: null }), false);
});

test('the version sent to the server is the package version', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  assert.equal(CLI_VERSION, pkg.version);
});
