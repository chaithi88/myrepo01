import { describe, expect, it, vi, afterEach } from 'vitest';
import { CloudApiClient, CloudApiError } from './client.js';

describe('CloudApiClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends auth, school, and idempotency headers on mutations', async () => {
    let captured: RequestInit | undefined;
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      captured = init;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const client = new CloudApiClient({
      baseUrl: 'http://127.0.0.1:4000',
      actorId: 'actor-1',
      schoolId: 'school-1',
    });
    await client.request('POST', '/v1/sessions', {
      body: { schoolId: 'school-1' },
      idempotencyKey: 'idem-1',
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const headers = captured?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer actor-1');
    expect(headers['X-School-Id']).toBe('school-1');
    expect(headers['Idempotency-Key']).toBe('idem-1');
  });

  it('maps network failure to OFFLINE', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    const client = new CloudApiClient({
      baseUrl: 'http://127.0.0.1:4000',
      actorId: 'a',
      schoolId: 's',
    });
    await expect(client.health()).rejects.toMatchObject({
      code: 'OFFLINE',
      status: 0,
    } satisfies Partial<CloudApiError>);
  });

  it('flags version conflict', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ code: 'VERSION_CONFLICT', message: 'stale' }), {
            status: 409,
          }),
      ),
    );
    const client = new CloudApiClient({
      baseUrl: 'http://127.0.0.1:4000',
      actorId: 'a',
      schoolId: 's',
    });
    try {
      await client.lockBatch('b', { expectedVersion: 0, physicalOrderConfirmed: true });
      expect.fail('should throw');
    } catch (err) {
      expect(err).toBeInstanceOf(CloudApiError);
      expect((err as CloudApiError).isConflict).toBe(true);
    }
  });

  it('listBatches GETs sessionId query', async () => {
    let calledUrl = '';
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      calledUrl = String(url);
      return new Response(JSON.stringify({ batches: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new CloudApiClient({
      baseUrl: 'http://127.0.0.1:4000',
      actorId: 'a',
      schoolId: 's',
    });
    await client.listBatches('sess-1');
    expect(calledUrl).toContain('/v1/batches?sessionId=sess-1');
  });

  it('getSessionSnapshot sends If-None-Match and returns null on 304', async () => {
    let captured: RequestInit | undefined;
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      captured = init;
      return new Response(null, { status: 304, headers: { etag: '"abc"' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new CloudApiClient({
      baseUrl: 'http://127.0.0.1:4000',
      actorId: 'a',
      schoolId: 's',
    });
    const snap = await client.getSessionSnapshot('sess-1', '"abc"');
    expect(snap).toBeNull();
    const headers = captured?.headers as Record<string, string>;
    expect(headers['If-None-Match']).toBe('"abc"');
  });

  it('holdBatch and holdDismissal POST with idempotency', async () => {
    const urls: string[] = [];
    const idems: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      urls.push(String(url));
      const headers = init?.headers as Record<string, string>;
      idems.push(headers['Idempotency-Key'] ?? '');
      if (String(url).includes('/dismissals/')) {
        return new Response(JSON.stringify({ dismissalId: 'd', state: 'held', version: 2 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ batchId: 'b', state: 'held', version: 3 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new CloudApiClient({
      baseUrl: 'http://127.0.0.1:4000',
      actorId: 'a',
      schoolId: 's',
    });
    await client.holdBatch('b1', { expectedVersion: 2, reason: 'test' });
    expect(urls[0]).toContain('/v1/batches/b1/hold');
    expect(idems[0]).toMatch(/^batch-hold-/);

    await client.holdDismissal('d1', { expectedVersion: 1 });
    expect(urls[1]).toContain('/v1/dismissals/d1/hold');
  });
});

  it('openSessionEvents uses fetch SSE with auth headers (no token query)', async () => {
    let calledUrl = '';
    let captured: RequestInit | undefined;
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('event: hello\ndata: {"sessionId":"s"}\n\n'));
        controller.close();
      },
    });
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calledUrl = String(url);
      captured = init;
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new CloudApiClient({
      baseUrl: 'http://127.0.0.1:4000',
      actorId: 'actor-1',
      schoolId: 'school-1',
    });
    await client.openSessionEvents('sess-1', { query: { maxDurationMs: 500 } });
    expect(calledUrl).toContain('/v1/sessions/sess-1/events');
    expect(calledUrl).toContain('maxDurationMs=500');
    expect(calledUrl).not.toMatch(/Bearer|actor-1|token=/i);
    const headers = captured?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer actor-1');
    expect(headers['X-School-Id']).toBe('school-1');
    expect(headers.Accept).toBe('text/event-stream');
  });
