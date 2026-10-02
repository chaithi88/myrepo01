/**
 * Admin section ceiling from docs/design/screens/rcc-admin.md (spec 07).
 * First slice is read-only plus audited probes. No signal-actuation toggle.
 */

export interface AdminSection {
  id: string;
  title: string;
  /** Live session soft-locks this section (mode, policy, custody, capacity). */
  liveRestricted: boolean;
  summary: string;
}

export const ADMIN_SECTIONS: readonly AdminSection[] = [
  {
    id: 'timezone',
    title: 'School timezone & calendars',
    liveRestricted: false,
    summary: 'IANA timezone and calendar. Do not substitute the browser timezone.',
  },
  {
    id: 'future_mode',
    title: 'Modes for future sessions',
    liveRestricted: true,
    summary: 'Standard or Enhanced for a future session. Live change needs pause, reconcile, audit, and resume.',
  },
  {
    id: 'roles',
    title: 'Roles & memberships',
    liveRestricted: false,
    summary: 'Staff roles for this school. UI visibility is not authorization.',
  },
  {
    id: 'classes',
    title: 'Class assignments',
    liveRestricted: false,
    summary: 'Teacher to class linkage. Not loaded in this slice.',
  },
  {
    id: 'pickup_policy',
    title: 'Pickup policies',
    liveRestricted: true,
    summary: 'School release policy. Needs school-owner approval before real use.',
  },
  {
    id: 'batch_capacity',
    title: 'Batch capacities',
    liveRestricted: true,
    summary: 'Positive integer per lane. No pickup-bay assignment.',
  },
  {
    id: 'devices',
    title: 'Device / zone mappings',
    liveRestricted: false,
    summary: 'Enrolled devices are not human operators.',
  },
  {
    id: 'vehicles',
    title: 'Vehicle / tag enrollment',
    liveRestricted: false,
    summary: 'School enrollment records. Other schools stay hidden.',
  },
  {
    id: 'relationships',
    title: 'Authorized relationships',
    liveRestricted: true,
    summary: 'Unaudited custody-restriction edits are not offered.',
  },
  {
    id: 'jobs',
    title: 'Integration jobs',
    liveRestricted: false,
    summary: 'Job status only. No production outreach from this demo.',
  },
  {
    id: 'templates',
    title: 'Message templates',
    liveRestricted: false,
    summary: 'No student names in unauthenticated previews.',
  },
  {
    id: 'retention',
    title: 'Retention configuration',
    liveRestricted: false,
    summary: 'Synthetic only. Not a production privacy approval.',
  },
  {
    id: 'audit',
    title: 'Audit exports',
    liveRestricted: false,
    summary: 'Actor, time, and action. Append-only application logs are not tamper-proof against database admins.',
  },
  {
    id: 'edge',
    title: 'Edge software versions',
    liveRestricted: false,
    summary: 'Controller epoch is not user-editable. SIGNAL_ACTUATION_ENABLED stays false here.',
  },
] as const;

export function sectionById(id: string): AdminSection | undefined {
  return ADMIN_SECTIONS.find((section) => section.id === id);
}

export function hasSignalActuationToggle(): boolean {
  return ADMIN_SECTIONS.some((section) => /signal actuation|enable live signals/i.test(section.title + section.summary) && /toggle/.test(section.summary));
}

/** Active (and paused) sessions lock live-restricted sections. */
export function livePolicyLocked(sessionStatus: string | null | undefined): boolean {
  return sessionStatus === 'active' || sessionStatus === 'paused';
}
