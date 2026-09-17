/**
 * SIMULATED durable event log tests (W1-007).
 */
import assert from 'node:assert/strict';
import { describe, it, afterEach } from 'node:test';
import { existsSync, rmSync } from 'node:fs';
import { DurableEventLog } from '../src/durable-event-log.ts';
import { StorageInhibitError } from '../src/event-log.ts';
import { ObservationPipeline } from '../src/observation-pipeline.ts';
import { simObs, tempDataDir } from './helpers.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const d of dirs.splice(0)) {
    if (existsSync(d)) rmSync(d, { recursive: true, force: true });
  }
});

describe('DurableEventLog — restart + inhibit (SIMULATED)', () => {
  it('persists and reloads journal; duplicates remain duplicate-safe', () => {
    const dataDir = tempDataDir();
    dirs.push(dataDir);

    const log1 = new DurableEventLog({
      dataDir,
      journalMaxBytes: 1024 * 1024,
      queueMaxPending: 100,
    });
    const pipeline1 = new ObservationPipeline(log1);
    const obs = simObs({
      deviceId: 'sim-rfid-1',
      deviceSequence: 1,
      laneId: 'L1',
      observationType: 'rfid',
      credentialRef: 'TAG-SIM-1',
    });
    const r1 = pipeline1.ingest([obs]);
    assert.equal(r1.accepted.length, 1);
    assert.equal(log1.accepted().length, 1);
    assert.equal(log1.pendingForwardEventIds().length, 1);

    // "Restart": new instance on same journal
    const log2 = new DurableEventLog({
      dataDir,
      journalMaxBytes: 1024 * 1024,
      queueMaxPending: 100,
    });
    assert.equal(log2.accepted().length, 1);
    assert.equal(log2.accepted()[0]!.deviceSequence, 1);
    assert.equal(log2.pendingForwardEventIds().length, 1);

    const pipeline2 = new ObservationPipeline(log2);
    const r2 = pipeline2.ingest([obs]);
    assert.equal(r2.accepted.length, 0);
    assert.equal(r2.duplicates.length, 1);
    assert.equal(log2.accepted().length, 1, 'still one accepted after duplicate');
  });

  it('inhibits critical accepts when journal over max bytes', () => {
    const dataDir = tempDataDir();
    dirs.push(dataDir);

    const log = new DurableEventLog({
      dataDir,
      journalMaxBytes: 200, // tiny — fills quickly
      queueMaxPending: 1000,
    });

    // Fill journal past limit
    let inhibited = false;
    for (let i = 0; i < 50; i++) {
      try {
        log.persist(
          simObs({
            deviceId: 'sim-rfid-fill',
            deviceSequence: i,
            laneId: 'L1',
            observationType: 'rfid',
            credentialRef: `TAG-${i}`,
          }),
          false,
        );
      } catch (err) {
        assert.ok(err instanceof StorageInhibitError);
        assert.equal(err.code, 'CRITICAL_STORAGE_INHIBIT');
        assert.equal(err.pressure.inhibitCritical, true);
        inhibited = true;
        break;
      }
    }
    assert.equal(inhibited, true);
    const pressure = log.diskPressure();
    assert.equal(pressure.inhibitCritical, true);
    assert.ok(pressure.usedBytes >= pressure.limitBytes);
  });

  it('inhibits when pending forward queue over limit', () => {
    const dataDir = tempDataDir();
    dirs.push(dataDir);
    const log = new DurableEventLog({
      dataDir,
      journalMaxBytes: 10 * 1024 * 1024,
      queueMaxPending: 2,
    });
    log.persist(
      simObs({
        deviceId: 'd',
        deviceSequence: 1,
        laneId: 'L1',
        observationType: 'loop',
      }),
      false,
    );
    log.persist(
      simObs({
        deviceId: 'd',
        deviceSequence: 2,
        laneId: 'L1',
        observationType: 'loop',
      }),
      false,
    );
    assert.equal(log.diskPressure().inhibitCritical, true);
    assert.throws(
      () =>
        log.persist(
          simObs({
            deviceId: 'd',
            deviceSequence: 3,
            laneId: 'L1',
            observationType: 'loop',
          }),
          false,
        ),
      (err: unknown) => err instanceof StorageInhibitError,
    );
  });

  it('markForwardResult acked clears pending and survives reload', () => {
    const dataDir = tempDataDir();
    dirs.push(dataDir);
    const log = new DurableEventLog({ dataDir });
    const entry = log.persist(
      simObs({
        deviceId: 'd',
        deviceSequence: 9,
        laneId: 'L2',
        observationType: 'lpr',
        plateNormalized: 'SIM999',
      }),
      false,
    );
    log.markForwardResult(entry.eventId, {
      status: 'acked',
      receiptId: 'receipt-sim',
      duplicateReceipt: false,
    });
    assert.equal(log.pendingForwardEventIds().length, 0);

    const log2 = new DurableEventLog({ dataDir });
    assert.equal(log2.accepted().length, 1);
    assert.equal(log2.pendingForwardEventIds().length, 0);
  });
});
