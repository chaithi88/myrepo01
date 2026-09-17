/**
 * SIMULATED two-lane scenario fixture tests (W1-003 / RG-007).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runFixtureFile } from '../../services/edge/src/scenario-runner.ts';

describe('SIMULATED scenario fixtures', () => {
  it('two-lane arrival/exit accepts paired observations and observes exit feedback', async () => {
    const report = await runFixtureFile('two-lane-arrival-exit.json');
    assert.equal(report.simulationMode, true);
    assert.ok(report.acceptedCount >= 6, `expected >=6 accepted, got ${report.acceptedCount}`);
    assert.equal(report.conflictCount, 0);
    const exit = report.signalResults.find(
      (s) => s.commandId === '11111111-1111-4111-8111-111111111111',
    );
    assert.ok(exit);
    // First result is ack; second from observe_feedback
    const phases = report.signalResults
      .filter((s) => s.commandId === '11111111-1111-4111-8111-111111111111')
      .map((s) => s.phase);
    assert.ok(phases.includes('acknowledged') || phases.includes('observed'));
    assert.ok(phases.includes('observed'));
    assert.equal(report.health.simulationMode, true);
  });

  it('duplicate reads are duplicate-safe', async () => {
    const report = await runFixtureFile('duplicate-reads.json');
    assert.equal(report.simulationMode, true);
    assert.equal(report.acceptedCount, 2, 'one rfid + one lpr accepted');
    assert.equal(report.duplicateCount, 3);
  });

  it('identification conflict flags human resolution — no auto-authorize', async () => {
    const report = await runFixtureFile('identification-conflict.json');
    assert.ok(report.conflictCount >= 1);
    const c = report.conflicts[0]!;
    assert.equal(c.requiresHumanResolution, true);
    assert.equal(c.autoAuthorize, false);
    assert.equal(c.simulationMode, true);
    assert.equal(c.laneId, 'L2');
  });

  it('missed exit feedback ends in failed/unverified path (not silent success)', async () => {
    const report = await runFixtureFile('missed-exit-feedback.json');
    const results = report.signalResults.filter(
      (s) => s.commandId === '22222222-2222-4222-8222-222222222222',
    );
    assert.ok(results.length >= 1);
    assert.equal(results[0]!.phase, 'unverified');
    assert.equal(results[0]!.code, 'FEEDBACK_MISSING');
    const failed = results.find((r) => r.phase === 'failed');
    assert.ok(failed, 'expected failed path after feedback timeout');
    assert.equal(failed!.ok, false);
  });

  it('stale epoch and expired commands are rejected', async () => {
    const report = await runFixtureFile('stale-command.json');
    const stale = report.signalResults.find(
      (s) => s.commandId === '33333333-3333-4333-8333-333333333333',
    );
    const expired = report.signalResults.find(
      (s) => s.commandId === '44444444-4444-4444-8444-444444444444',
    );
    assert.ok(stale);
    assert.equal(stale!.ok, false);
    assert.equal(stale!.code, 'STALE_EPOCH');
    assert.equal(stale!.phase, 'rejected');
    assert.ok(expired);
    assert.equal(expired!.ok, false);
    assert.equal(expired!.code, 'COMMAND_EXPIRED');
    assert.equal(expired!.phase, 'rejected');
  });

  it('conflicting feedback → FEEDBACK_MISMATCH failed (not silent success)', async () => {
    const report = await runFixtureFile('conflicting-feedback.json');
    const results = report.signalResults.filter(
      (s) => s.commandId === '55555555-5555-4555-8555-555555555555',
    );
    assert.ok(results.length >= 2);
    assert.equal(results[0]!.phase, 'acknowledged');
    const failed = results.find((r) => r.phase === 'failed');
    assert.ok(failed);
    assert.equal(failed!.ok, false);
    assert.equal(failed!.code, 'FEEDBACK_MISMATCH');
  });
});
