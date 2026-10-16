/** TASK-P2-085r: 409 NOT_ASSOCIATED (P2-086 R-2) mapping. VISIT_DISASSOCIATED mapping kept. */
import { describe, expect, it } from 'vitest';
import { SERVER_CODE_COPY, explainServerCode, isRefusalNotConflict } from './serverCodes.js';

describe('P2-085r NOT_ASSOCIATED mapping', () => {
  it('maps NOT_ASSOCIATED to a clear "CODE: plain words" message with the server text appended', () => {
    expect(explainServerCode('NOT_ASSOCIATED', 'Student is not associated with the active visit')).toBe(
      'NOT_ASSOCIATED: This student is not associated with that visit in this session, so the handoff was refused. Nothing changed. Refresh to see the current state. (Student is not associated with the active visit)',
    );
    expect(explainServerCode('NOT_ASSOCIATED')).not.toMatch(/server refused the request/);
  });
  it('is a 409 refusal, not a version conflict; VISIT_DISASSOCIATED is unchanged', () => {
    expect(isRefusalNotConflict(409, 'NOT_ASSOCIATED')).toBe(true);
    expect(isRefusalNotConflict(409, 'STALE_VERSION')).toBe(false);
    expect(explainServerCode('VISIT_DISASSOCIATED')).toMatch(/^VISIT_DISASSOCIATED: This visit observation was disassociated/);
    expect(SERVER_CODE_COPY.VISIT_DISASSOCIATED).toBeDefined();
  });
});
