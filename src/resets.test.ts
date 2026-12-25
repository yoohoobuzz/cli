import assert from 'node:assert/strict';
import { test } from 'node:test';

import { resetsFrom } from './resets.js';

test('only each reset’s id, status and expiry are kept', () => {
  const credit = { id: 'a', status: 'available', expiresAt: 1_800_000_000, grantedAt: 1, resetType: 'codexRateLimits', title: 'Reset' };
  assert.deepEqual(resetsFrom({ rateLimitResetCredits: { availableCount: 1, credits: [credit] } }), {
    resets: [{ id: 'a', status: 'available', expires_at: 1_800_000_000 }],
    complete: true,
  });
  assert.equal(resetsFrom({ rateLimitResetCredits: { availableCount: 3, credits: [credit] } })!.complete, false);
  assert.equal(resetsFrom({ rateLimitResetCredits: { availableCount: 1, credits: null } }), null);
  assert.equal(resetsFrom({}), null);
});
