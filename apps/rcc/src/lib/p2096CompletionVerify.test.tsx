/**
 * TASK-P2-096 mocked tests (jsdom, no network): Live error classification (403 Enhanced handoff
 * refusals are not role denials), party-neutral Enhanced copy, read-only Hold detail, the shared
 * high-impact gate, and the school date from the server-reported school timezone (no guessing).
 * Real cloud-api coverage: apps/rcc/realapi/p2096.realapi.test.ts.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import hookSource from '../hooks/useLiveWorkspace.ts?raw';
import appSource from '../App.tsx?raw';
import { CloudApiError } from '../api/client.js';
import type { BatchDto, DismissalDto, MeResponse, SessionDto, VisitDto } from '../api/types.js';
import { BatchCard } from '../components/BatchCard.js';
import { SchoolDateNotice } from '../components/SchoolDateNotice.js';
import { VisitCard } from '../components/VisitCard.js';
import { HandoffVisitDisassociatedError } from './handoffBlock.js';
import { HOLD_READ_ONLY_NOTE, holdView } from './holdVisibility.js';
import { classifyLiveError } from './liveErrorClass.js';
import { SCHOOL_TIMEZONE_UNKNOWN_COPY, canOpenSession, resolveSchoolDate, schoolTimezoneFromServer } from './schoolDate.js';
import { liveHighImpactDisabled } from './screenState.js';
import { explainServerCode, isBusinessRefusal } from './serverCodes.js';

const SCHOOL = '22222222-2222-4222-8222-222222222201';
const STAFF = '33333333-3333-4333-8333-333333333301';

function dis(extra: Partial<DismissalDto> = {}): DismissalDto {
  return {
    dismissalId: 'd-1',
    sessionId: 's-1',
    schoolId: SCHOOL,
    studentId: '44444444-4444-4444-8444-444444444404',
    visitId: 'v-1',
    state: 'ready_for_pickup',
    releaseCommitId: null,
    version: 3,
    ...extra,
  };
}

const visit: VisitDto = {
  visitId: 'v-1',
  sessionId: 's-1',
  schoolId: SCHOOL,
  laneId: 'L1',
  vehicleId: null,
  familyId: null,
  state: 'queued',
  version: 1,
  studentIds: ['44444444-4444-4444-8444-444444444404'],
} as VisitDto;

const batch: BatchDto = { batchId: 'b-1', sessionId: 's-1', schoolId: SCHOOL, laneId: 'L1', state: 'locked', version: 2, visitIds: ['v-1'] };

const err = (status: number, code: string) => new CloudApiError(status, { code, message: `${code} msg` }, 'x');

describe('P2-096 D1: Live error classification', () => {
  it('403 AUTHORIZATION_INVALID / DRIVER_VERIFICATION_REQUIRED are refusals, not denials; ROLE_DENIED stays denied', () => {
    expect(classifyLiveError(err(403, 'AUTHORIZATION_INVALID'))).toBe('refusal');
    expect(classifyLiveError(err(403, 'DRIVER_VERIFICATION_REQUIRED'))).toBe('refusal');
    expect(classifyLiveError(err(403, 'ROLE_DENIED'))).toBe('denied');
    expect(classifyLiveError(err(401, 'UNAUTHENTICATED'))).toBe('denied');
    expect(classifyLiveError(err(409, 'STALE_VERSION'))).toBe('conflict');
    expect(classifyLiveError(err(409, 'NOT_ASSOCIATED'))).toBe('refusal');
    expect(classifyLiveError(err(0, 'OFFLINE'))).toBe('offline');
    expect(classifyLiveError(new HandoffVisitDisassociatedError('d', 'v', 'm'))).toBe('handoff_disassociated');
    expect(isBusinessRefusal(403, 'ROLE_DENIED')).toBe(false);
    expect(explainServerCode('AUTHORIZATION_INVALID')).toMatch(/guardian or delegate party/);
    expect(explainServerCode('AUTHORIZATION_INVALID')).toMatch(/not a role problem/);
    expect(explainServerCode('DRIVER_VERIFICATION_REQUIRED')).toMatch(/driver verification/);
  });

  it('useLiveWorkspace uses the shared classifier and the shared high-impact gate', () => {
    expect(hookSource).toContain('classifyLiveError(err)');
    expect(hookSource).toContain('liveHighImpactDisabled({ stale, offline, screenState })');
    expect(hookSource).not.toContain("timeZone: 'America/Chicago'");
  });

  it('high-impact actions are disabled on stale, offline, or denied, and enabled on a refusal-only error screen', () => {
    expect(liveHighImpactDisabled({ stale: true, offline: false, screenState: 'stale' })).toBe(true);
    expect(liveHighImpactDisabled({ stale: false, offline: true, screenState: 'offline' })).toBe(true);
    expect(liveHighImpactDisabled({ stale: false, offline: false, screenState: 'denied' })).toBe(true);
    expect(liveHighImpactDisabled({ stale: false, offline: false, screenState: 'error' })).toBe(false);
  });
});

describe('P2-096 D2: party-neutral Enhanced visit copy', () => {
  it('names no delegation and no party; same outcome labels as the batch row', () => {
    const d = dis({ state: 'release_authorized', releaseCommitId: 'rc-1', version: 4 });
    const v = renderToStaticMarkup(<VisitCard visit={visit} enhanced selected={false} onToggle={() => undefined} dismissals={[d]} />);
    expect(v).not.toMatch(/Delegation:/);
    expect(v).toContain('Enhanced release: handoff needs a committed release for the recorded arriving party (guardian or delegate; not shown here)');
    const b = renderToStaticMarkup(
      <BatchCard batch={batch} visits={[visit]} dismissals={[d]} actionPhase="idle" highImpactDisabled={false}
        onStage={() => undefined} onAuthorizeExit={() => undefined} onHoldBatch={() => undefined}
        onHoldDismissal={() => undefined} onRetainDismissal={() => undefined} onAdvanceDismissal={() => undefined} onDemoStale={() => undefined} />,
    );
    for (const label of ['Release authorized', 'release_authorized']) {
      expect(v).toContain(label);
      expect(b).toContain(label);
    }
  });
});

describe('P2-096 D3: read-only Hold detail', () => {
  it('shows the server reason and responsible staff; honest text when absent; nothing for non-held rows', () => {
    expect(holdView(dis())).toBeNull();
    const shown = holdView(dis({ state: 'held', reason: 'Office check', responsibleStaffId: STAFF }))!;
    expect(shown.text).toBe(`Held · Reason: Office check · Responsible staff: ${STAFF}. ${HOLD_READ_ONLY_NOTE}`);
    const bare = holdView(dis({ state: 'held' }))!;
    expect(bare.reasonText).toBe('Reason: not recorded on the server');
    expect(bare.staffText).toBe('Responsible staff: none named');
  });

  it('a held row renders the detail with no clear/override control, Hold disabled and no handoff advance', () => {
    const d = dis({ state: 'held', reason: 'Office check', responsibleStaffId: STAFF, disposition: 'held' });
    const b = renderToStaticMarkup(
      <BatchCard batch={batch} visits={[visit]} dismissals={[d]} actionPhase="idle" highImpactDisabled={false}
        onStage={() => undefined} onAuthorizeExit={() => undefined} onHoldBatch={() => undefined}
        onHoldDismissal={() => undefined} onRetainDismissal={() => undefined} onAdvanceDismissal={() => undefined} onDemoStale={() => undefined} />,
    );
    expect(b).toContain('data-testid="batch-hold-d-1"');
    expect(b).toContain('Reason: Office check');
    expect(b).not.toMatch(/Advance handoff/);
    expect(b).not.toMatch(/>(Clear|Release|Override|Unhold|Edit)[^<]*hold/i);
    expect(b).toMatch(/<button[^>]*disabled=""[^>]*title="Already held"[^>]*>Hold student<\/button>/);
    const v = renderToStaticMarkup(<VisitCard visit={visit} enhanced={false} selected={false} onToggle={() => undefined} dismissals={[d]} />);
    expect(v).toContain('data-testid="hold-detail-d-1"');
  });
});

describe('P2-096 school date from the server-reported school timezone', () => {
  it('non-Chicago schools around a date boundary get their own date, not Chicago’s', () => {
    // 2026-10-26T05:30Z: Chicago 00:30 on Oct 26; Los Angeles 22:30 on Oct 25.
    const t1 = new Date('2026-10-26T05:30:00.000Z');
    expect(resolveSchoolDate('America/Chicago', t1)).toEqual({ ok: true, timeZone: 'America/Chicago', schoolDate: '2026-10-26' });
    expect(resolveSchoolDate('America/Los_Angeles', t1)).toEqual({ ok: true, timeZone: 'America/Los_Angeles', schoolDate: '2026-10-25' });
    // 2026-10-26T09:30Z: Chicago 04:30 on Oct 26; Honolulu 23:30 on Oct 25.
    const t2 = new Date('2026-10-26T09:30:00.000Z');
    expect(resolveSchoolDate('Pacific/Honolulu', t2)).toMatchObject({ ok: true, schoolDate: '2026-10-25' });
    expect(resolveSchoolDate('America/Chicago', t2)).toMatchObject({ ok: true, schoolDate: '2026-10-26' });
  });

  it('a missing timezone is an explicit unavailable state (no Chicago, no browser timezone); an invalid one too', () => {
    for (const tz of [null, undefined, '', '  ']) {
      const r = resolveSchoolDate(tz, new Date('2026-10-26T05:30:00.000Z'));
      expect(r).toEqual({ ok: false, code: 'SCHOOL_TIMEZONE_UNKNOWN', message: SCHOOL_TIMEZONE_UNKNOWN_COPY });
    }
    expect(resolveSchoolDate('Not/AZone')).toMatchObject({ ok: false, code: 'SCHOOL_TIMEZONE_INVALID' });
    const html = renderToStaticMarkup(<SchoolDateNotice result={resolveSchoolDate(null)} />);
    expect(html).toContain('data-testid="school-timezone-unavailable"');
    expect(html).toContain('SCHOOL_TIMEZONE_UNKNOWN: School timezone unknown');
    const ok = renderToStaticMarkup(<SchoolDateNotice result={resolveSchoolDate('Pacific/Honolulu', new Date('2026-10-26T09:30:00.000Z'))} />);
    expect(ok).toContain('School date 2026-10-25 (Pacific/Honolulu)');
  });

  const OTHER_SCHOOL = '22222222-2222-4222-8222-222222222202';
  const meWith = (memberships: Array<Record<string, unknown>>) =>
    ({ actorId: STAFF, displayName: 'Synthetic RCC', memberships }) as unknown as MeResponse;
  const member = (schoolId: string, extra: Record<string, unknown> = {}) => ({
    tenantId: '11111111-1111-4111-8111-111111111101', schoolId, roles: ['rcc_operator'], version: 1, ...extra,
  });
  const live = { offline: false, screenState: 'ready' };

  it('1dd6c52 contract: picks the membership matching the selected X-School-Id, never another school', () => {
    const me = meWith([member(OTHER_SCHOOL, { timezone: 'America/New_York' }), member(SCHOOL, { timezone: 'America/Los_Angeles' })]);
    expect(schoolTimezoneFromServer(me, SCHOOL)).toBe('America/Los_Angeles');
    expect(schoolTimezoneFromServer(me, OTHER_SCHOOL)).toBe('America/New_York');
    // Selected school has no timezone: do not borrow the other membership's.
    const onlyOther = meWith([member(OTHER_SCHOOL, { timezone: 'America/New_York' }), member(SCHOOL)]);
    expect(schoolTimezoneFromServer(onlyOther, SCHOOL)).toBeNull();
    // No membership for the selected school, or no /me yet.
    expect(schoolTimezoneFromServer(meWith([member(OTHER_SCHOOL, { timezone: 'America/New_York' })]), SCHOOL)).toBeNull();
    expect(schoolTimezoneFromServer(null, SCHOOL)).toBeNull();
    // The hook binds to the client's X-School-Id and creates the session for that same school.
    expect(hookSource).toContain('schoolTimezoneFromServer(me, client.schoolId)');
    expect(hookSource).toContain('schoolId: client.schoolId,');
  });

  it('valid non-Chicago membership timezone near a date boundary: school date from that zone, open session enabled', () => {
    const me = meWith([member(SCHOOL, { timezone: 'Pacific/Honolulu' })]);
    const now = new Date('2026-10-26T09:30:00.000Z'); // Honolulu 23:30 Oct 25; Chicago 04:30 Oct 26
    const r = resolveSchoolDate(schoolTimezoneFromServer(me, SCHOOL), now);
    expect(r).toEqual({ ok: true, timeZone: 'Pacific/Honolulu', schoolDate: '2026-10-25' });
    expect(canOpenSession({ ...live, schoolDate: r })).toBe(true);
    const la = resolveSchoolDate(schoolTimezoneFromServer(meWith([member(SCHOOL, { timezone: 'America/Los_Angeles' })]), SCHOOL), new Date('2026-10-26T05:30:00.000Z'));
    expect(la).toMatchObject({ ok: true, schoolDate: '2026-10-25' });
    // Still gated on offline/loading.
    expect(canOpenSession({ offline: true, screenState: 'ready', schoolDate: r })).toBe(false);
    expect(canOpenSession({ offline: false, screenState: 'loading', schoolDate: r })).toBe(false);
  });

  it('missing, null, empty and invalid membership timezone: unavailable, open session disabled, no Chicago/device fallback', () => {
    const cases: Array<[string, Record<string, unknown>, string]> = [
      ['missing (legacy server, e.g. 1fe6030)', {}, 'SCHOOL_TIMEZONE_UNKNOWN'],
      ['null', { timezone: null }, 'SCHOOL_TIMEZONE_UNKNOWN'],
      ['empty', { timezone: '' }, 'SCHOOL_TIMEZONE_UNKNOWN'],
      ['invalid IANA', { timezone: 'Mars/Olympus_Mons' }, 'SCHOOL_TIMEZONE_INVALID'],
      ['non-IANA garbage', { timezone: 'not a zone' }, 'SCHOOL_TIMEZONE_INVALID'],
    ];
    for (const [label, extra, code] of cases) {
      const r = resolveSchoolDate(schoolTimezoneFromServer(meWith([member(SCHOOL, extra)]), SCHOOL), new Date('2026-10-26T05:30:00.000Z'));
      expect(r, label).toMatchObject({ ok: false, code });
      expect(canOpenSession({ ...live, schoolDate: r }), label).toBe(false);
      const html = renderToStaticMarkup(<SchoolDateNotice result={r} />);
      expect(html, label).toContain('data-testid="school-timezone-unavailable"');
      expect(html, label).not.toContain('America/Chicago');
    }
    // App wires the button to the gate; the hook has no Chicago or device-timezone path.
    expect(appSource).toContain('disabled={!canOpenSession(');
    expect(hookSource).not.toMatch(/America\/Chicago|resolvedOptions\(\)\.timeZone/);
  });
});
