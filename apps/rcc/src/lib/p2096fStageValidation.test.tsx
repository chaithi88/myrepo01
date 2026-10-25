/**
 * TASK-P2-096f: Stage never sends an empty studentIds, de-dupes before sending, and renders the
 * server's 422 VALIDATION (Backend P2-103, contract P2-097g 11e0899) readably. Synthetic data only.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import hookSource from '../hooks/useLiveWorkspace.ts?raw';
import appSource from '../App.tsx?raw';
import { CloudApiClient, CloudApiError } from '../api/client.js';
import type { BatchDto, VisitDto } from '../api/types.js';
import { BatchCard } from '../components/BatchCard.js';
import { classifyLiveError } from './liveErrorClass.js';
import {
  STAGE_NO_STUDENTS_COPY,
  STAGE_VALIDATION_COPY,
  explainStageError,
  isStageValidationError,
  planStageBatch,
  stageStudentIds,
} from './stageBatch.js';

const SCHOOL = '11111111-1111-4111-8111-111111111111';
const S1 = '44444444-4444-4444-8444-444444444401';
const S2 = '44444444-4444-4444-8444-444444444402';
const S3 = '44444444-4444-4444-8444-444444444403';

const visit = (visitId: string, studentIds: string[]): VisitDto =>
  ({ visitId, sessionId: 's-1', schoolId: SCHOOL, laneId: 'L1', vehicleId: null, familyId: null, state: 'queued', version: 1, studentIds }) as VisitDto;

const batch = (visitIds: string[], over: Partial<BatchDto> = {}): BatchDto =>
  ({ batchId: 'b-1', sessionId: 's-1', schoolId: SCHOOL, laneId: 'L1', state: 'locked', version: 2, visitIds, ...over }) as BatchDto;

const card = (b: BatchDto, visits: VisitDto[], onStage: () => void = () => undefined, highImpactDisabled = false) =>
  renderToStaticMarkup(
    <BatchCard batch={b} visits={visits} dismissals={[]} actionPhase="idle" highImpactDisabled={highImpactDisabled}
      onStage={onStage} onAuthorizeExit={() => undefined} onHoldBatch={() => undefined}
      onHoldDismissal={() => undefined} onRetainDismissal={() => undefined} onAdvanceDismissal={() => undefined} onDemoStale={() => undefined} />,
  );

/** The rendered "Request staging" <button ...> tag. */
const stageButton = (html: string): string => {
  const i = html.indexOf('Request staging');
  expect(i).toBeGreaterThan(-1);
  return html.slice(html.lastIndexOf('<button', i), i);
};

const mockFetch = () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ batch: { batchId: 'b-1' } }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchFn);
  return { calls, fetchFn };
};

describe('P2-096f: an empty student list disables Stage and nothing is sent', () => {
  it('a locked batch whose visits carry no students: planner refuses, button disabled, reason visible', () => {
    const b = batch(['v-1', 'v-2']);
    const visits = [visit('v-1', []), visit('v-2', []), visit('v-other', [S1])];
    expect(stageStudentIds(b, visits)).toEqual([]);
    const plan = planStageBatch(b, visits);
    expect(plan).toEqual({ send: false, code: 'STAGE_NO_STUDENTS', message: STAGE_NO_STUDENTS_COPY });
    expect(STAGE_NO_STUDENTS_COPY).toBe("No students on this batch's visits, so there's nothing to stage.");

    const onStage = vi.fn();
    const html = card(b, visits, onStage);
    const btn = stageButton(html);
    expect(btn).toContain('disabled');
    expect(btn).toContain('title="No students on this batch&#x27;s visits, so there&#x27;s nothing to stage."');
    expect(html).toContain('data-testid="stage-blocked-b-1"');
    expect(html).toContain('STAGE_NO_STUDENTS: No students on this batch&#x27;s visits, so there&#x27;s nothing to stage.');
    expect(onStage).not.toHaveBeenCalled();
  });

  it('a batch with no visits at all is refused the same way', () => {
    expect(planStageBatch(batch([]), [visit('v-1', [S1])]).send).toBe(false);
  });

  it('the hook returns before any client call when the planner refuses (no request is ever built)', () => {
    const start = hookSource.indexOf('const stageBatch = useCallback(');
    const body = hookSource.slice(start, hookSource.indexOf('[applyError, client, highImpactDisabled, reloadSessionLists, session, visits]', start));
    const refuse = body.indexOf('if (!plan.send)');
    const ret = body.indexOf('return;', refuse);
    const call = body.indexOf('client.stageBatch(');
    expect(body).toContain('planStageBatch(batch, visits)');
    expect(refuse).toBeGreaterThan(-1);
    expect(ret).toBeGreaterThan(refuse);
    expect(call).toBeGreaterThan(ret);
    expect(body).toContain('client.stageBatch(batch.batchId, plan.body)');
  });

  it('the App no longer assembles the list itself; it hands the batch to the hook', () => {
    expect(appSource).toContain('onStage={() => void live.stageBatch(b)}');
    expect(appSource).not.toMatch(/flatMap\(\(v\) => v\.studentIds\)/);
  });

  it('an existing not-ok eligibility reason still wins the title; the empty hint only shows when staging is otherwise allowed', () => {
    const held = batch(['v-1'], { state: 'held' } as Partial<BatchDto>);
    const html = card(held, [visit('v-1', [])]);
    expect(stageButton(html)).toContain('disabled');
    expect(html).not.toContain('stage-blocked-b-1');
  });
});

describe('P2-096f: duplicates are removed before sending, first-seen order kept', () => {
  it('a student on two visits (and twice on one) is sent once', async () => {
    const b = batch(['v-1', 'v-2']);
    const visits = [visit('v-1', [S2, S1, S2]), visit('v-2', [S1, S3])];
    expect(stageStudentIds(b, visits)).toEqual([S2, S1, S3]);
    const plan = planStageBatch(b, visits);
    expect(plan).toEqual({ send: true, body: { expectedVersion: 2, studentIds: [S2, S1, S3] } });

    const { calls } = mockFetch();
    try {
      const client = new CloudApiClient({ baseUrl: 'http://synthetic.invalid', actorId: 'actor', schoolId: SCHOOL });
      if (!plan.send) throw new Error('unreachable');
      await client.stageBatch(b.batchId, plan.body);
      expect(calls).toHaveLength(1);
      expect(calls[0]!.url).toContain('/v1/batches/b-1/stage');
      expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ expectedVersion: 2, studentIds: [S2, S1, S3] });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('P2-096f: case-only repeats count as duplicates (the server compares uuid values)', () => {
  it('an upper-case spelling of a student already listed is dropped', () => {
    const b = batch(['v-1', 'v-2']);
    expect(stageStudentIds(b, [visit('v-1', [S1]), visit('v-2', [S1.toUpperCase(), S2])])).toEqual([S1, S2]);
  });
});

describe('P2-096f: 422 VALIDATION from stageBatch renders readably', () => {
  it('"VALIDATION: plain words (server detail: ...)" when the server sent a message', () => {
    const e = new CloudApiError(422, { code: 'VALIDATION', message: 'studentIds must not contain duplicates' }, 'Unprocessable Entity');
    expect(isStageValidationError(e)).toBe(true);
    expect(explainStageError(e)).toBe(
      'VALIDATION: The server rejected the staging request: the student list must name at least one student, with no repeats. (server detail: studentIds must not contain duplicates)',
    );
    expect(explainStageError(e).startsWith(`VALIDATION: ${STAGE_VALIDATION_COPY}`)).toBe(true);
    // A body refusal: not a denial, not a version conflict, so no role wording and no retry.
    expect(classifyLiveError(e)).toBe('other');
  });

  it('no server message: plain words only, the HTTP status text is not passed off as server detail', () => {
    const e = new CloudApiError(422, { code: 'VALIDATION' }, 'Unprocessable Entity');
    expect(explainStageError(e)).toBe(`VALIDATION: ${STAGE_VALIDATION_COPY}`);
  });

  it('other codes are not treated as stage validation', () => {
    expect(isStageValidationError(new CloudApiError(409, { code: 'STALE_VERSION', message: 'x' }, 'x'))).toBe(false);
    expect(isStageValidationError(new CloudApiError(403, { code: 'ROLE_DENIED', message: 'x' }, 'x'))).toBe(false);
    expect(isStageValidationError(new Error('x'))).toBe(false);
  });

  it('the hook shows the readable text for 422 VALIDATION and leaves every other error to applyError', () => {
    const start = hookSource.indexOf('const stageBatch = useCallback(');
    const body = hookSource.slice(start, start + 2000);
    expect(body).toContain('isStageValidationError(err)');
    expect(body).toContain('explainStageError(err)');
    expect(body).toContain('applyError(err)');
  });
});

describe('P2-096f: the normal path is unchanged', () => {
  it('distinct students: same ids, same order as the old App flatMap; Stage enabled; no hint', () => {
    const b = batch(['v-1', 'v-2']);
    const visits = [visit('v-1', [S1]), visit('v-x', [S3]), visit('v-2', [S2])];
    const old = visits.filter((v) => b.visitIds.includes(v.visitId)).flatMap((v) => v.studentIds);
    const plan = planStageBatch(b, visits);
    expect(plan).toEqual({ send: true, body: { expectedVersion: 2, studentIds: old } });
    const html = card(b, visits);
    expect(stageButton(html)).not.toContain('disabled');
    expect(html).not.toContain('stage-blocked-');
  });

  it('who sees Stage is unchanged: still rendered, still disabled by highImpactDisabled', () => {
    const b = batch(['v-1']);
    const html = card(b, [visit('v-1', [S1])], () => undefined, true);
    expect(stageButton(html)).toContain('disabled');
  });
});
