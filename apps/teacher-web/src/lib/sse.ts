/**
 * Fetch-based SSE client (EventSource cannot set Authorization / X-School-Id).
 * Parses text/event-stream via ReadableStream; does not put tokens in query strings.
 */

export type SseHandlers = {
  onEvent?: (event: string, data: string) => void;
  onError?: (err: unknown) => void;
  onOpen?: () => void;
};

export type OpenFetchSseOptions = {
  url: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  handlers?: SseHandlers;
};

/**
 * Open an SSE stream with custom headers. Resolves when the stream ends or aborts.
 * Rejects on non-OK HTTP response (before body consume).
 */
export async function openFetchSse(opts: OpenFetchSseOptions): Promise<void> {
  const { url, headers = {}, signal, handlers } = opts;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'text/event-stream',
        ...headers,
      },
      signal,
    });
  } catch (err) {
    handlers?.onError?.(err);
    throw err;
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const err = new Error(`SSE HTTP ${res.status}: ${text.slice(0, 200)}`);
    handlers?.onError?.(err);
    throw err;
  }

  handlers?.onOpen?.();

  if (!res.body) {
    const err = new Error('SSE response missing body');
    handlers?.onError?.(err);
    throw err;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      buffer = dispatchSseBuffer(buffer, handlers?.onEvent);
    }
    // Flush trailing decoder state
    buffer += decoder.decode();
    dispatchSseBuffer(buffer + '\n\n', handlers?.onEvent);
  } catch (err) {
    if (signal?.aborted) return;
    handlers?.onError?.(err);
    throw err;
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* ignore */
    }
  }
}

/**
 * Parse complete SSE frames from buffer; return leftover incomplete tail.
 * Spec: events separated by blank line; fields event:/data:/id:/retry:
 */
export function dispatchSseBuffer(
  buffer: string,
  onEvent?: (event: string, data: string) => void,
): string {
  // Normalize CRLF → LF for split
  const normalized = buffer.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const parts = normalized.split('\n\n');
  const incomplete = parts.pop() ?? '';
  for (const block of parts) {
    if (!block.trim() || block.startsWith(':')) continue;
    let event = 'message';
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith(':')) continue;
      if (line.startsWith('event:')) {
        event = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        // Keep leading space after colon per SSE (optional single space)
        const raw = line.slice(5);
        dataLines.push(raw.startsWith(' ') ? raw.slice(1) : raw);
      }
    }
    if (dataLines.length > 0 || event !== 'message') {
      onEvent?.(event, dataLines.join('\n'));
    }
  }
  return incomplete;
}

export type SessionHelloPayload = {
  sessionId: string;
  serverTime: string;
  recommendedStaleAfterMs: number;
  heartbeatIntervalMs: number;
  pollIntervalMs: number;
};

export type SessionPingPayload = {
  serverTime: string;
  etag: string;
  recommendedStaleAfterMs: number;
};

export type SessionEventsQuery = {
  heartbeatMs?: number;
  pollMs?: number;
  maxDurationMs?: number;
  /** Classroom staff scope. Omit for pickup / broader roles. */
  classroomId?: string | null;
};

export function sessionEventsPath(
  sessionId: string,
  query?: SessionEventsQuery,
): string {
  const params = new URLSearchParams();
  if (query?.heartbeatMs != null) params.set('heartbeatMs', String(query.heartbeatMs));
  if (query?.pollMs != null) params.set('pollMs', String(query.pollMs));
  if (query?.maxDurationMs != null) params.set('maxDurationMs', String(query.maxDurationMs));
  const room = query?.classroomId?.trim();
  if (room) params.set('classroomId', room);
  const qs = params.toString();
  return `/v1/sessions/${encodeURIComponent(sessionId)}/events${qs ? `?${qs}` : ''}`;
}
