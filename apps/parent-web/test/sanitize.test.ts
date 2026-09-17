import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeErrorMessage } from '../src/api/errors';

describe('SEC-015 sanitizeErrorMessage', () => {
  it('redacts Bearer tokens from error text', () => {
    const out = sanitizeErrorMessage('fail Bearer abc.def.ghi-123 more');
    assert.match(out, /\[redacted\]/);
    assert.doesNotMatch(out, /abc\.def/);
  });
});
