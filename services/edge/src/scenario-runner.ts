/**
 * SIMULATED two-lane arrival/exit scenario runner.
 * Plays fixtures: duplicate reads, RFID/LPR conflict, missed feedback, stale epoch.
 * Synthetic data only — not hardware verified.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SignalCommandEnvelope } from '@rideguard/device-adapters';
import { EdgeHost } from './edge-host.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface FixtureEvent {
  at: string;
  kind: 'rfid' | 'lpr' | 'loop' | 'signal_command' | 'observe_feedback' | 'fail_feedback';
  laneId?: string;
  credentialRef?: string;
  plateNormalized?: string;
  plateJurisdiction?: string | null;
  occupied?: boolean;
  deviceSequence?: number;
  quality?: number;
  command?: SignalCommandEnvelope;
  commandId?: string;
  observedState?: string;
  note?: string;
}

export interface ScenarioFixture {
  name: string;
  description: string;
  simulationMode: true;
  label: string;
  controllerEpoch: number;
  suppressSignalFeedback?: boolean;
  events: FixtureEvent[];
}

export interface ScenarioReport {
  name: string;
  simulationMode: true;
  acceptedCount: number;
  duplicateCount: number;
  conflictCount: number;
  signalResults: Array<{
    commandId: string;
    ok: boolean;
    phase: string;
    code?: string;
  }>;
  health: ReturnType<EdgeHost['health']>;
  conflicts: ReturnType<EdgeHost['pipeline']['getConflicts']>;
}

function loadFixture(name: string): ScenarioFixture {
  const path = join(__dirname, '../../../tests/device-fixtures', name);
  const raw = JSON.parse(readFileSync(path, 'utf8')) as ScenarioFixture;
  if (!raw.simulationMode) {
    throw new Error(`Fixture ${name} must set simulationMode: true`);
  }
  return raw;
}

export async function runScenario(fixture: ScenarioFixture): Promise<ScenarioReport> {
  // Drive controller clock from fixture event timestamps so INV-10 expiry
  // is deterministic (wall-clock must not auto-fail fixtures).
  let clockMs = fixture.events[0]
    ? Date.parse(fixture.events[0].at)
    : Date.parse('2026-09-17T15:00:00.000Z');
  if (!Number.isFinite(clockMs)) {
    clockMs = Date.parse('2026-09-17T15:00:00.000Z');
  }

  const host = new EdgeHost({
    controllerEpoch: fixture.controllerEpoch,
    suppressSignalFeedback: fixture.suppressSignalFeedback ?? false,
    now: () => new Date(clockMs),
  });
  await host.start();

  const signalResults: ScenarioReport['signalResults'] = [];

  for (const ev of fixture.events) {
    const atMs = Date.parse(ev.at);
    if (Number.isFinite(atMs)) {
      clockMs = atMs;
    }
    switch (ev.kind) {
      case 'rfid':
        host.rfid.emitRead({
          laneId: ev.laneId!,
          credentialRef: ev.credentialRef!,
          observedAt: ev.at,
          deviceSequence: ev.deviceSequence,
          quality: ev.quality,
        });
        break;
      case 'lpr':
        host.lpr.emitRead({
          laneId: ev.laneId!,
          plateNormalized: ev.plateNormalized!,
          plateJurisdiction: ev.plateJurisdiction,
          observedAt: ev.at,
          deviceSequence: ev.deviceSequence,
          quality: ev.quality,
        });
        break;
      case 'loop':
        host.loop.emitEvent({
          laneId: ev.laneId!,
          occupied: ev.occupied ?? true,
          observedAt: ev.at,
          deviceSequence: ev.deviceSequence,
          quality: ev.quality,
        });
        break;
      case 'signal_command': {
        const result = await host.signals.dispatch(ev.command!);
        signalResults.push({
          commandId: result.commandId,
          ok: result.ok,
          phase: result.phase,
          code: result.code,
        });
        break;
      }
      case 'observe_feedback': {
        const fb = host.signals.observeFeedback(ev.commandId!, ev.observedState!);
        if (fb) {
          signalResults.push({
            commandId: fb.commandId,
            ok: fb.phase === 'observed',
            phase: fb.phase,
            code: fb.phase === 'failed' ? 'FEEDBACK_MISMATCH' : undefined,
          });
        }
        break;
      }
      case 'fail_feedback': {
        const fb = host.signals.failMissingFeedback(ev.commandId!);
        if (fb) {
          signalResults.push({
            commandId: fb.commandId,
            ok: false,
            phase: fb.phase,
            code: 'FEEDBACK_TIMEOUT',
          });
        }
        break;
      }
      default:
        break;
    }
  }

  const flush = host.flush();
  const report: ScenarioReport = {
    name: fixture.name,
    simulationMode: true,
    acceptedCount: flush.accepted.length,
    duplicateCount: flush.duplicates.length,
    conflictCount: flush.conflicts.length,
    signalResults,
    health: host.health(),
    conflicts: host.pipeline.getConflicts(),
  };

  await host.stop();
  return report;
}

export async function runFixtureFile(fileName: string): Promise<ScenarioReport> {
  return runScenario(loadFixture(fileName));
}

async function main(): Promise<void> {
  const files = [
    'two-lane-arrival-exit.json',
    'duplicate-reads.json',
    'identification-conflict.json',
    'missed-exit-feedback.json',
    'stale-command.json',
    'conflicting-feedback.json',
  ];
  console.log('=== SIMULATED RideGuard edge scenario runner ===');
  for (const f of files) {
    const report = await runFixtureFile(f);
    console.log(JSON.stringify(report, null, 2));
  }
}

const isMain =
  process.argv[1] &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (isMain || process.argv[1]?.endsWith('scenario-runner.ts')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
