import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { transitionSignalCommand } from '../../packages/domain/src/states/signalCommand.ts';
import { baseCtx } from './helpers.ts';

describe('SignalCommand state machine', () => {
  it('rejects stale controller epoch (INV-09)', () => {
    const r = transitionSignalCommand(
      'proposed',
      'dispatch',
      baseCtx({ controllerEpoch: 1, activeControllerEpoch: 2 }),
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'STALE_EPOCH');
  });

  it('rejects expired command dispatch (INV-10)', () => {
    const r = transitionSignalCommand(
      'proposed',
      'dispatch',
      baseCtx({ commandExpired: true, controllerEpoch: 2, activeControllerEpoch: 2 }),
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'COMMAND_EXPIRED');
  });

  it('dispatches when epoch matches and not expired', () => {
    const r = transitionSignalCommand(
      'proposed',
      'dispatch',
      baseCtx({ controllerEpoch: 3, activeControllerEpoch: 3, commandExpired: false }),
    );
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.to, 'dispatched');
  });
});
