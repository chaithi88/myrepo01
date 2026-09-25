import { describe, expect, it, vi, afterEach } from 'vitest';
import { dispatchSseBuffer, openFetchSse, sessionEventsPath } from './sse.js';

describe('dispatchSseBuffer', () => {
  it('parses hello and snapshot frames', () => {
    const events: Array<{ event: string; data: string }> = [];
    const leftover = dispatchSseBuffer(
      'event: hello\ndata: {"sessionId":"s1"}\n\nevent: snapshot\ndata: {"etag":"\\"a\\""}\n\npartial',
      (event, data) => events.push({ event, data }),
    );
    expect(events).toEqual([
      { event: 'hello', data: '{"sessionId":"s1"}' },
      { event: 'snapshot', data: '{"etag":"\\"a\\""}' },
    ]);
    expect(leftover).toBe('partial');
  });

  it('joins multi-line data', () => {
    const events: Array<{ event: string; data: string }> = [];
    dispatchSseBuffer('event: ping\ndata: {"a":1}\ndata: {"b":2}\n\n', (event, data) =>
      events.push({ event, data }),
    );
    expect(events[0]).toEqual({ event: 'ping', data: '{"a":1}\n{"b":2}' });
  });
});

describe('sessionEventsPath', () => {
  it('encodes sessionId and optional query (no tokens)', () => {
    expect(sessionEventsPath('sess-1')).toBe('/v1/sessions/sess-1/events');
    expect(sessionEventsPath('sess-1', { heartbeatMs: 1000, maxDurationMs: 500 })).toBe(
      '/v1/sessions/sess-1/events?heartbeatMs=1000&maxDurationMs=500',
    );
  });
});

describe('openFetchSse', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends Accept + custom Authorization / X-School-Id headers', async () => {
    let captured: RequestInit | undefined;
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode('event: hello\ndata: {"sessionId":"s"}\n\n'),
        );
        controller.close();
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
        captured = init;
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }),
    );

    const seen: string[] = [];
    await openFetchSse({
      url: 'http://127.0.0.1:4000/v1/sessions/s/events',
      headers: {
        Authorization: 'Bearer aaa.bbb.ccc',
        'X-School-Id': 'school-1',
      },
      handlers: {
        onEvent: (event) => seen.push(event),
      },
    });

    const headers = captured?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer aaa.bbb.ccc');
    expect(headers['X-School-Id']).toBe('school-1');
    expect(headers.Accept).toBe('text/event-stream');
    expect(seen).toContain('hello');
  });

  it('rejects non-OK without hanging', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"code":"SESSION_NOT_FOUND"}', { status: 404 })),
    );
    await expect(
      openFetchSse({
        url: 'http://127.0.0.1:4000/v1/sessions/missing/events',
        headers: { Authorization: 'Bearer aaa.bbb.ccc', 'X-School-Id': 's' },
      }),
    ).rejects.toThrow(/SSE HTTP 404/);
  });
});
