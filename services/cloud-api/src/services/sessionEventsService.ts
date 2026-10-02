import { Readable } from 'node:stream';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { DbClient } from '../db/client.js';
import type { ActorContext } from '../auth/actor.js';
import { requireRole } from '../auth/actor.js';
import { LIVE_SESSION_READ_ROLES } from '../auth/roles.js';
import {
  RECOMMENDED_STALE_AFTER_MS,
  buildPingPayload,
  getSessionSnapshot,
} from './snapshotService.js';

export const DEFAULT_HEARTBEAT_MS = 15_000;
export const DEFAULT_POLL_MS = 2_000;

function clampInt(raw: unknown, fallback: number, min: number, max: number): number  {
  const n = typeof raw === 'string' || typeof raw === 'number' ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function formatSse(event: string, data: unknown): string  {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export type SessionEventsQuery = {
  /** Heartbeat / ping interval (ms). Default 15000. */
  heartbeatMs?: string;
  /** Snapshot etag poll interval (ms). Default 2000. */
  pollMs?: string;
  /** Optional: close the stream after this many ms (tests / bounded live). */
  maxDurationMs?: string;
  /** Assigned classroom for classroom_staff. Omitted does not union rooms. */
  classroomId?: string;
};

/**
 * Open an SSE stream for a school-scoped session.
 * Emits:
 * - `hello` — contract metadata (once)
 * - `snapshot` — full poll aggregate + freshness fields (initial + on etag change)
 * - `ping` — heartbeat with serverTime + last etag (stalled-connection detection)
 */
export async function openSessionEventStream(
  db: DbClient,
  actor: ActorContext,
  sessionId: string,
  query: SessionEventsQuery,
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply>  {
  // Defense in depth (SEC-008 / P2-021b) — fail closed before opening stream body.
  requireRole(actor, LIVE_SESSION_READ_ROLES);
  const heartbeatMs = clampInt(query.heartbeatMs, DEFAULT_HEARTBEAT_MS, 50, 120_000);
  const pollMs = clampInt(query.pollMs, DEFAULT_POLL_MS, 50, 120_000);
  const maxDurationMs =
    query.maxDurationMs != null && query.maxDurationMs !== ''
      ? clampInt(query.maxDurationMs, 0, 50, 600_000)
      : null;

  // Validate session exists / school scope before opening the stream body.
  let snap = await getSessionSnapshot(db, actor, sessionId, { classroomId: query.classroomId });
  let lastEtag = snap.etag;

  const stream = new Readable({
    read() {
      /* push-driven */
    },
  });

  const intervals: ReturnType<typeof setInterval>[] = [];
  const timeouts: ReturnType<typeof setTimeout>[] = [];
  let ended = false;

  const cleanup = () => {
    for (const t of intervals) clearInterval(t);
    for (const t of timeouts) clearTimeout(t);
    intervals.length = 0;
    timeouts.length = 0;
  };

  const endStream = () => {
    if (ended) return;
    ended = true;
    cleanup();
    if (!stream.destroyed && !stream.readableEnded) {
      stream.push(null);
    }
  };

  const pushEvent = (event: string, data: unknown) => {
    if (ended || stream.destroyed) return;
    stream.push(formatSse(event, data));
  };

  pushEvent('hello', {
    sessionId,
    serverTime: new Date().toISOString(),
    recommendedStaleAfterMs: RECOMMENDED_STALE_AFTER_MS,
    heartbeatIntervalMs: heartbeatMs,
    pollIntervalMs: pollMs,
  });
  pushEvent('snapshot', snap);

  intervals.push(
    setInterval(() => {
      void (async () => {
        try {
          snap = await getSessionSnapshot(db, actor, sessionId, { classroomId: query.classroomId });
          if (snap.etag !== lastEtag) {
            lastEtag = snap.etag;
            pushEvent('snapshot', snap);
          }
        } catch {
          endStream();
        }
      })();
    }, pollMs),
  );

  intervals.push(
    setInterval(() => {
      pushEvent('ping', buildPingPayload(lastEtag));
    }, heartbeatMs),
  );

  if (maxDurationMs != null && maxDurationMs > 0) {
    timeouts.push(setTimeout(() => endStream(), maxDurationMs));
  }

  const onClose = () => {
    endStream();
  };
  req.raw.on('close', onClose);
  stream.on('close', () => {
    cleanup();
    req.raw.off('close', onClose);
  });

  return reply
    .header('Content-Type', 'text/event-stream; charset=utf-8')
    .header('Cache-Control', 'no-cache, no-transform')
    .header('Connection', 'keep-alive')
    .header('X-Accel-Buffering', 'no')
    .status(200)
    .send(stream);
}
