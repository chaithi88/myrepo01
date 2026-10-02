import { describe, expect, it } from 'vitest';
import { ADMIN_SECTIONS, hasSignalActuationToggle, livePolicyLocked } from './adminSections.js';

describe('admin section ceiling', () => {
  it('covers spec sections and does not add a live-signal toggle', () => {
    const ids = ADMIN_SECTIONS.map((section) => section.id);
    expect(ids).toContain('roles');
    expect(ids).toContain('audit');
    expect(ids).toContain('future_mode');
    expect(ids).not.toContain('pickup_bay');
    expect(hasSignalActuationToggle()).toBe(false);
    expect(ADMIN_SECTIONS.find((section) => section.id === 'edge')?.summary).toMatch(
      /SIGNAL_ACTUATION_ENABLED stays false/,
    );
  });

  it('locks live-restricted policy while a session is active', () => {
    expect(livePolicyLocked('active')).toBe(true);
    expect(livePolicyLocked('paused')).toBe(true);
    expect(livePolicyLocked('closed')).toBe(false);
    expect(livePolicyLocked(null)).toBe(false);
    expect(ADMIN_SECTIONS.find((section) => section.id === 'relationships')?.liveRestricted).toBe(
      true,
    );
  });
});
