// `yarn env:check` reads the settings as a process started from this folder would,
// and prints what it found: the file, each part on or off, each variable and where
// its value came from, and every problem. Secrets are shown only as "set".
// It starts nothing and changes nothing.
//
// `yarn env:check --example` prints the contents of .env.example instead.

import { ConfigError, describe, exampleFile, loadEnv } from '@vaultsync/core/env';
import { alsoKnown, sections } from '@vaultsync/core/settings';

if (process.argv.includes('--example')) {
  process.stdout.write(exampleFile(sections));
  process.exit(0);
}

try {
  const report = describe(sections, loadEnv(), alsoKnown);
  console.log(report.text);
  process.exit(report.ok ? 0 : 1);
} catch (err) {
  if (!(err instanceof ConfigError)) throw err;
  console.error('Problems:');
  for (const problem of err.problems) console.error(`  ${problem}`);
  process.exit(1);
}
