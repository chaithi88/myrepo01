import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { transitionVehicleVisit } from '../../packages/domain/src/states/vehicleVisit.ts';
import { assertNoBayField } from '../../packages/domain/src/guards.ts';
import { baseCtx } from './helpers.ts';

describe('VehicleVisit state machine', () => {
  it('happy path detected → queued → assigned → loading → pickup_resolved → exited', () => {
    const sequence: Array<[Parameters<typeof transitionVehicleVisit>[0], string]> = [
      ['detected', 'resolve'],
      ['queued', 'assign_batch'],
      ['assigned_to_batch', 'begin_loading'],
      ['loading', 'resolve_pickup'],
      ['pickup_resolved', 'exit'],
    ];
    let version = 1;
    let state = 'detected' as Parameters<typeof transitionVehicleVisit>[0];
    for (const [, cmd] of sequence) {
      const r = transitionVehicleVisit(
        state,
        cmd,
        baseCtx({ currentVersion: version, expectedVersion: version }),
      );
      assert.equal(r.ok, true, JSON.stringify(r));
      if (r.ok) {
        state = r.to;
        version = r.version;
      }
    }
    assert.equal(state, 'exited');
  });

  it('forbids pickup-bay fields (PRD-004)', () => {
    assert.throws(() => assertNoBayField({ bayId: 'B1' }), /PRD-004/);
  });
});
