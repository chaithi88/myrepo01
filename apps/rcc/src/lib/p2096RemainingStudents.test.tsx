/**
 * TASK-P2-096 / RG-016 PRD-009.2 mocked tests (no network): the close panel names each remaining
 * student from 409 DISPOSITION_INCOMPLETE `details` (contract DispositionIncompleteError, frozen at
 * 3e45faa). Backend P2-094 is not built yet, so there is no real-API test for this; add one when
 * P2-094 lands.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CloudApiError } from '../api/client.js';
import type { SessionDto } from '../api/types.js';
import { SessionClosePanel } from '../components/SessionClosePanel.js';
import { REMAINING_STATE_WORDS, remainingStateWords, remainingStudentsFromError, remainingSummaryText } from './remainingStudents.js';
import { explainSessionError } from './sessionClose.js';

const session: SessionDto = { sessionId: '0c0c0c0c-0000-4000-8000-000000009601', schoolId: 's', schoolDate: '2026-10-25', mode: 'STANDARD', status: 'active', version: 3, policyRevision: 1 } as SessionDto;

// Synthetic, already in the server's order (displayName case-insensitive, then studentId).
const details = {
  remainingCount: 3,
  remainingStudents: [
    { studentId: '44444444-4444-4444-8444-000000009603', displayName: 'avery Synthetic', dismissalId: 'aaaaaaaa-0000-4000-8000-000000009603', state: 'ready_for_pickup' },
    { studentId: '44444444-4444-4444-8444-000000009601', displayName: 'Blake Synthetic', dismissalId: 'aaaaaaaa-0000-4000-8000-000000009601', state: 'expected' },
    { studentId: '44444444-4444-4444-8444-000000009602', displayName: 'Blake Synthetic', dismissalId: 'aaaaaaaa-0000-4000-8000-000000009602', state: 'release_authorized' },
  ],
};

function panel(roles: string[], remaining: ReturnType<typeof remainingStudentsFromError>, result: string | null = null) {
  return renderToStaticMarkup(<SessionClosePanel roles={roles} session={session} cases={[]} remaining={remaining} result={result} />);
}

describe('P2-096 PRD-009.2: remaining students on 409 DISPOSITION_INCOMPLETE', () => {
  it('CloudApiError keeps details untouched; names and plain-words states render in the server order', () => {
    const err = new CloudApiError(409, { code: 'DISPOSITION_INCOMPLETE', message: 'generic', details }, 'x');
    expect(err.details).toEqual(details);
    const remaining = remainingStudentsFromError(err.code, err.details)!;
    expect(remaining.remainingStudents.map((r) => r.dismissalId)).toEqual(details.remainingStudents.map((r) => r.dismissalId));
    const html = panel(['school_admin'], remaining);
    const items = [...html.matchAll(/<li data-testid="remaining-student" data-state="([^"]+)">([^<]*)<\/li>/g)].map((m) => [m[1], m[2]]);
    expect(items).toEqual([
      ['ready_for_pickup', `avery Synthetic: ${REMAINING_STATE_WORDS.ready_for_pickup}`],
      ['expected', `Blake Synthetic: ${REMAINING_STATE_WORDS.expected}`],
      ['release_authorized', `Blake Synthetic: ${REMAINING_STATE_WORDS.release_authorized}`],
    ]);
  });

  it('the count matches the list', () => {
    const remaining = remainingStudentsFromError('DISPOSITION_INCOMPLETE', details)!;
    expect(remaining.remainingCount).toBe(remaining.remainingStudents.length);
    expect(remainingSummaryText(remaining)).toBe('3 students still need a final disposition before close.');
    expect(panel(['school_admin'], remaining)).toContain('<p data-testid="remaining-count">3 students still need a final disposition before close.</p>');
    const one = remainingStudentsFromError('DISPOSITION_INCOMPLETE', { remainingCount: 1, remainingStudents: [details.remainingStudents[0]] })!;
    expect(remainingSummaryText(one)).toBe('1 student still needs a final disposition before close.');
    // A mismatch (contract says it cannot happen) is shown, not hidden.
    const off = remainingStudentsFromError('DISPOSITION_INCOMPLETE', { ...details, remainingCount: 4 })!;
    expect(remainingSummaryText(off)).toMatch(/remainingCount 4, which does not match the 3 listed/);
  });

  it('details absent (main 1fe6030 today): the existing generic message shows and no list renders', () => {
    const err = new CloudApiError(409, { code: 'DISPOSITION_INCOMPLETE', message: 'Dismissal x is expected and has no terminal disposition' }, 'x');
    expect(remainingStudentsFromError(err.code, err.details)).toBeNull();
    const result = explainSessionError(err.code, err.message);
    expect(result).toMatch(/^DISPOSITION_INCOMPLETE: A student has no terminal disposition yet\./);
    const html = panel(['school_admin'], null, result);
    expect(html).not.toContain('remaining-students');
    expect(html).toContain('DISPOSITION_INCOMPLETE: A student has no terminal disposition yet.');
    for (const bad of [null, {}, [], { remainingCount: 0, remainingStudents: [] }, { remainingCount: 1, remainingStudents: [{ displayName: 'x' }] }]) {
      expect(remainingStudentsFromError('DISPOSITION_INCOMPLETE', bad)).toBeNull();
    }
    // Other codes never produce a list, even with a details object.
    expect(remainingStudentsFromError('HELD_STAFF_REQUIRED', details)).toBeNull();
  });

  it('an unknown state value is shown raw, with no crash', () => {
    const remaining = remainingStudentsFromError('DISPOSITION_INCOMPLETE', {
      remainingCount: 1,
      remainingStudents: [{ ...details.remainingStudents[0]!, state: 'future_state_x' }],
    })!;
    expect(remainingStateWords('future_state_x')).toBe('Unrecognized state (future_state_x)');
    expect(panel(['school_admin'], remaining)).toContain('avery Synthetic: Unrecognized state (future_state_x)');
  });

  it('school_admin only: other roles never see the list', () => {
    const remaining = remainingStudentsFromError('DISPOSITION_INCOMPLETE', details)!;
    expect(panel(['rcc_operator', 'pickup_staff'], remaining)).not.toContain('remaining-students');
    expect(panel(['exception_operator'], remaining)).not.toContain('Blake Synthetic');
  });
});
