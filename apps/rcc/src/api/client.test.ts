import { describe, expect, it, vi, afterEach } from 'vitest';
import { CloudApiClient, CloudApiError } from './client.js';
import { mintSyntheticTokenWeb } from './syntheticAuth.js';

function bearerLooksLikeJwt(authorization: string | undefined): void {
  expect(authorization).toMatch(/^Bearer\s+[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  const token = authorization!.slice('Bearer '.length);
  expect(token.split('.')).toHaveLength(3);
  expect(token).not.toBe('actor-1');
}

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

    const accessToken = await mintSyntheticTokenWeb('actor-1');
    const client = new CloudApiClient({
      baseUrl: 'http://127.0.0.1:4000',
      actorId: 'actor-1',
      schoolId: 'school-1',
      accessToken,
    });
    await client.request('POST', '/v1/sessions', {
      body: { schoolId: 'school-1' },
      idempotencyKey: 'idem-1',
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const headers = captured?.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${accessToken}`);
    bearerLooksLikeJwt(headers.Authorization);
    expect(headers['X-School-Id']).toBe('school-1');
    expect(headers['Idempotency-Key']).toBe('idem-1');
  });

  it('mints JWT from actorId when accessToken omitted', async () => {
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
    await client.me();
    const headers = captured?.headers as Record<string, string>;
    bearerLooksLikeJwt(headers.Authorization);
    expect(headers.Authorization).not.toBe('Bearer actor-1');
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
      accessToken: await mintSyntheticTokenWeb('a'),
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
      accessToken: await mintSyntheticTokenWeb('a'),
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
      accessToken: await mintSyntheticTokenWeb('a'),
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
      accessToken: await mintSyntheticTokenWeb('a'),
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
      accessToken: await mintSyntheticTokenWeb('a'),
    });
    await client.holdBatch('b1', { expectedVersion: 2, reason: 'test' });
    expect(urls[0]).toContain('/v1/batches/b1/hold');
    expect(idems[0]).toMatch(/^batch-hold-/);

    await client.holdDismissal('d1', { expectedVersion: 1 });
    expect(urls[1]).toContain('/v1/dismissals/d1/hold');
  });

  it('openSessionEvents uses fetch SSE with JWT auth headers (no token query)', async () => {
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
    const accessToken = await mintSyntheticTokenWeb('actor-1');
    const client = new CloudApiClient({
      baseUrl: 'http://127.0.0.1:4000',
      actorId: 'actor-1',
      schoolId: 'school-1',
      accessToken,
    });
    await client.openSessionEvents('sess-1', { query: { maxDurationMs: 500 } });
    expect(calledUrl).toContain('/v1/sessions/sess-1/events');
    expect(calledUrl).toContain('maxDurationMs=500');
    expect(calledUrl).not.toMatch(/Bearer|actor-1|token=/i);
    const headers = captured?.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${accessToken}`);
    bearerLooksLikeJwt(headers.Authorization);
    expect(headers['X-School-Id']).toBe('school-1');
    expect(headers.Accept).toBe('text/event-stream');
  });

  it('resolveException posts only to the exception route with a signed bearer', async () => {
    let calledUrl = '';
    let captured: RequestInit | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        calledUrl = String(url);
        captured = init;
        return new Response(JSON.stringify({ exception: { status: 'open' } }), { status: 200 });
      }),
    );
    const accessToken = await mintSyntheticTokenWeb('actor-1');
    const client = new CloudApiClient({
      baseUrl: 'http://127.0.0.1:4000',
      actorId: 'actor-1',
      schoolId: 'school-1',
      accessToken,
    });
    await client.resolveException('dismissal:held', {
      expectedVersion: 2,
      resolution: 'reject_invalid_delegation',
      reason: 'expired',
    });
    expect(calledUrl).toContain('/v1/exceptions/dismissal%3Aheld/resolve');
    expect(calledUrl).not.toMatch(/handoff|signal|authorize-exit/);
    const headers = captured?.headers as Record<string, string>;
    bearerLooksLikeJwt(headers.Authorization);
    expect(headers['X-School-Id']).toBe('school-1');
    expect(headers['Idempotency-Key']).toMatch(/^exception-resolve-/);
  });

  it('listExceptions and listAuditEvents call the real paths with a signed bearer', async () => {
    const urls: string[] = [];
    let captured: RequestInit | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        urls.push(String(url));
        captured = init;
        return new Response(JSON.stringify({ exceptions: [], auditEvents: [] }), { status: 200 });
      }),
    );
    const accessToken = await mintSyntheticTokenWeb('actor-1');
    const client = new CloudApiClient({
      baseUrl: 'http://127.0.0.1:4000',
      actorId: 'actor-1',
      schoolId: 'school-1',
      accessToken,
    });
    const sessionId = 'bbbb2222-2222-4222-8222-222222222201';
    await client.listExceptions(sessionId);
    await client.listAuditEvents(sessionId);
    expect(urls[0]).toContain(`/v1/exceptions?sessionId=${sessionId}`);
    expect(urls[1]).toContain(`/v1/audit-events?sessionId=${sessionId}`);
    for (const url of urls) {
      expect(url).not.toMatch(/token=|Bearer /);
    }
    const headers = captured?.headers as Record<string, string>;
    bearerLooksLikeJwt(headers.Authorization);
    expect(headers['X-School-Id']).toBe('school-1');
  });

  it('getException surfaces other-school 404 instead of an empty body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ code: 'NOT_FOUND', message: 'Exception not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    const accessToken = await mintSyntheticTokenWeb('actor-1');
    const client = new CloudApiClient({
      baseUrl: 'http://127.0.0.1:4000',
      actorId: 'actor-1',
      schoolId: '22222222-2222-4222-8222-222222222201',
      accessToken,
    });
    const otherSchoolId = '99999999-9999-4999-8999-999999999999';
    await expect(client.getException(otherSchoolId)).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    const { interpretScopedRead } = await import('../lib/exceptionBind.js');
    const read = interpretScopedRead(404, 0);
    expect(read.kind).toBe('not_found');
    if (read.kind === 'not_found') {
      expect(read.message).toMatch(/not found/i);
      expect(read.message).not.toMatch(/^No open exceptions/);
    }
  });

  it('assignMembershipRole posts /v1/memberships only as a school-admin call shape', async () => {
    let calledUrl = '';
    let body: string | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        calledUrl = String(url);
        body = typeof init?.body === 'string' ? init.body : undefined;
        return new Response(JSON.stringify({ code: 'ROLE_DENIED', message: 'denied' }), { status: 403 });
      }),
    );
    const accessToken = await mintSyntheticTokenWeb('actor-1');
    const client = new CloudApiClient({
      baseUrl: 'http://127.0.0.1:4000',
      actorId: 'actor-1',
      schoolId: 'school-1',
      accessToken,
    });
    await expect(
      client.assignMembershipRole({
        userId: 'actor-1',
        schoolId: 'school-1',
        role: 'exception_operator',
        reason: 'coverage',
        expectedVersion: 1,
      }),
    ).rejects.toBeInstanceOf(CloudApiError);
    expect(calledUrl).toContain('/v1/memberships');
    expect(calledUrl).not.toMatch(/token=/);
    expect(JSON.parse(body ?? '{}')).toMatchObject({
      role: 'exception_operator',
      expectedVersion: 1,
    });
  });

});
