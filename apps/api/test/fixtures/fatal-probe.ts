// Test fixture (fatal.test.ts): installs the fatal handlers on the real process, then fails
// the way argv[2] says. Only obviously fake secrets.
import { createLogger } from '@agent-studio/shared';
import { installFatalHandlers } from '../../src/fatal.ts';

installFatalHandlers(createLogger('fatal-probe'));
const message = 'boom postgres://app:fake-pw-t5a@db/app sk-ant-fakeT5aKey';
const mode = process.argv[2];
if (mode === 'reject') void Promise.reject(new Error(message));
if (mode === 'reject-string') void Promise.reject(message);
if (mode === 'throw')
  setTimeout(() => {
    throw new Error(message);
  }, 1);
