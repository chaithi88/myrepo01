import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { transitionBatch } from '../../packages/domain/src/states/batch.ts';
import { baseCtx } from './helpers.ts';

describe('Batch state machine', () => {
  it('blocks authorize_exit when dispositions unresolved (INV-07)', () => {
    const r = transitionBatch(
      'release_ready',
      'authorize_exit',
      baseCtx({ allVisitDispositionsResolved: false }),
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'BATCH_UNRESOLVED');
  });

  it('allows authorize_exit when dispositions resolved', () => {
    const r = transitionBatch(
      'release_ready',
      'authorize_exit',
      baseCtx({ allVisitDispositionsResolved: true }),
    );
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.to, 'exit_authorized');
  });

  it('close requires physical exit confirmation', () => {
    const r = transitionBatch(
      'clearing',
      'close',
      baseCtx({ physicalExitConfirmed: false }),
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'EXIT_NOT_CONFIRMED');
  });

  it('hold moves batch to held from locked', () => {
    const r = transitionBatch('locked', 'hold', baseCtx({}));
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.to, 'held');
  });
});
