#!/usr/bin/env node
// Placeholder until milestone 3 builds `yoohoo connect claude`.
const [command, target] = process.argv.slice(2);

if (command === 'connect' && (target === 'claude' || target === 'codex')) {
  console.log(`Connecting ${target} is coming soon.`);
} else {
  console.log('Usage: npx yoohoo connect claude');
}
