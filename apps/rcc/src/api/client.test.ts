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
});
