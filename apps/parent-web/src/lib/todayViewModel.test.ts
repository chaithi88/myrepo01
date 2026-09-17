import { describe, expect, it } from 'vitest';
import type { TodaySnapshot } from '../api/types.js';
import { resolveTodayContent } from './todayViewModel.js';

const baseSnap = (over: Partial<TodaySnapshot>): TodaySnapshot => ({
  schoolId: 's',
  schoolName: 'Harborview Elementary (synthetic)',
  schoolDate: '2026-09-17',
  timezone: 'America/Chicago',
  operatingMode: 'STANDARD',
  guardianDisplayName: 'Avery Quinn (demo)',
  etag: 'e1',
  generatedAt: new Date().toISOString(),
  children: [],
  emptyDay: false,
  pendingLink: false,
  synthetic: true,
  ...over,
});

describe('resolveTodayContent', () => {
  it('does not flash empty or denied while loading', () => {
    expect(
      resolveTodayContent({
        screenState: 'loading',
        snapshot: baseSnap({ pendingLink: true }),
      }),
    ).toBe('loading');
  });

  it('maps denied screen state', () => {
    expect(resolveTodayContent({ screenState: 'denied', snapshot: null })).toBe('denied');
  });

  it('maps pending-link and empty-day', () => {
    expect(
      resolveTodayContent({
        screenState: 'normal',
        snapshot: baseSnap({ pendingLink: true, children: [] }),
      }),
    ).toBe('pending-link');
    expect(
      resolveTodayContent({
        screenState: 'normal',
        snapshot: baseSnap({ emptyDay: true, children: [] }),
      }),
    ).toBe('empty-day');
  });

  it('maps children roster', () => {
    expect(
      resolveTodayContent({
        screenState: 'normal',
        snapshot: baseSnap({
          children: [
            {
              studentId: '1',
              displayName: 'Jordan Quinn',
              relationshipStatus: 'active',
              pickupMethod: 'car_pickup',
              broadStatus: 'expected',
              planChangeStatus: 'none',
            },
          ],
        }),
      }),
    ).toBe('children');
  });
});
