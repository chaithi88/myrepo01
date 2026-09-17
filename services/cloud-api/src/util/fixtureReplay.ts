/**
 * Backend-owned Edge fixture → cloud-api observation mapper (SIMULATED).
 * Reads tests/device-fixtures/*.json event shapes and maps to ingest payloads.
 * Does not call Edge host; signal_command / feedback events are skipped.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ObservationIngestBody } from '../services/visitService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../../../');
const FIXTURE_DIR = path.join(REPO_ROOT, 'tests/device-fixtures');

/** Device IDs aligned with services/edge EdgeHost SIMULATED adapters */
export const EDGE_DEVICE_IDS = {
  rfid: 'sim-rfid-p1p2',
  lpr: 'sim-lpr-p1p2',
  loop: 'sim-loop-l1l2',
} as const;

export interface FixtureEvent {
  at: string;
  kind: string;
  laneId?: string;
  credentialRef?: string;
  plateNormalized?: string;
  plateJurisdiction?: string | null;
  occupied?: boolean;
  deviceSequence?: number;
  quality?: number;
  note?: string;
}

export interface ScenarioFixture {
  name: string;
  description?: string;
  simulationMode: boolean;
  label?: string;
  events: FixtureEvent[];
}

export function loadEdgeFixture(fileName: string): ScenarioFixture {
  const filePath = path.join(FIXTURE_DIR, fileName);
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as ScenarioFixture;
  if (!raw.simulationMode) {
    throw new Error(`Fixture ${fileName} must set simulationMode: true (SIMULATED)`);
  }
  return raw;
}

/**
 * Map fixture observation-like events to Edge-shaped ingest bodies.
 * Skips signal_command / observe_feedback / fail_feedback.
 */
export function fixtureEventsToObservations(
  fixture: ScenarioFixture,
  sessionId: string,
): ObservationIngestBody[] {
  const out: ObservationIngestBody[] = [];
  for (const ev of fixture.events) {
    if (ev.kind === 'signal_command' || ev.kind === 'observe_feedback' || ev.kind === 'fail_feedback') {
      continue;
    }
    if (ev.kind !== 'rfid' && ev.kind !== 'lpr' && ev.kind !== 'loop' && ev.kind !== 'manual') {
      continue;
    }
    const deviceId =
      ev.kind === 'rfid'
        ? EDGE_DEVICE_IDS.rfid
        : ev.kind === 'lpr'
          ? EDGE_DEVICE_IDS.lpr
          : ev.kind === 'loop'
            ? EDGE_DEVICE_IDS.loop
            : 'sim-manual';

    out.push({
      sessionId,
      deviceId,
      deviceSequence: ev.deviceSequence ?? 0,
      observedAt: ev.at,
      receivedAt: ev.at,
      laneId: ev.laneId ?? 'L1',
      observationType: ev.kind,
      credentialRef: ev.credentialRef ?? null,
      plateNormalized: ev.plateNormalized ?? null,
      plateJurisdiction: ev.plateJurisdiction ?? null,
      quality: ev.quality ?? 0.9,
      evidencePointer: `sim://fixture/${fixture.name}/${ev.kind}/${ev.deviceSequence ?? 0}`,
      simulationMode: true,
      loopOccupied: ev.kind === 'loop' ? Boolean(ev.occupied) : undefined,
      rawPayload: { note: ev.note ?? null, label: 'SIMULATED', fixture: fixture.name },
    });
  }
  return out;
}

export function loadFixtureObservations(fileName: string, sessionId: string): ObservationIngestBody[] {
  return fixtureEventsToObservations(loadEdgeFixture(fileName), sessionId);
}
