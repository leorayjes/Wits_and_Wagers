// npm `prepare`: points git at .githooks (SPEC T-4; ARCHITECTURE AD-14).
// Quietly does nothing where there is no git checkout (e.g. a container build).
import { execFileSync } from 'node:child_process';

try {
  execFileSync('git', ['rev-parse', '--git-dir'], { stdio: 'ignore' });
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { stdio: 'ignore' });
} catch {
  // not a git checkout, or git is not installed: nothing to do
}
