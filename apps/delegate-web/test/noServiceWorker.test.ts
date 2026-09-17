import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SERVICE_WORKER_FORBIDDEN,
  assertServiceWorkerRegistrationForbidden,
  ensureNoServiceWorker,
} from '../src/lib/noServiceWorker';

describe('no service worker on token routes', () => {
  it('forbids SW registration constantly', () => {
    assert.equal(SERVICE_WORKER_FORBIDDEN, true);
    assert.doesNotThrow(() => assertServiceWorkerRegistrationForbidden());
  });

  it('ensureNoServiceWorker never registers and is safe without navigator', async () => {
    const result = await ensureNoServiceWorker();
    assert.equal(result.registeredNew, false);
    // Node test env has no serviceWorker
    assert.equal(result.supported, false);
    assert.equal(result.registrationsCleared, 0);
  });
});
