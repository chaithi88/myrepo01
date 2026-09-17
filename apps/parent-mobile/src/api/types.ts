/** Conceptual guardian API shapes shared with parent-web (kept local to parent-mobile). */

export type ApiMode = 'auto' | 'cloud' | 'synthetic';

export interface TodayChildRow {
  studentId: string;
  displayName: string;
  planLabel: string;
  statusLabel: string;
}

export interface TodaySnapshot {
  schoolDate: string;
  schoolName: string;
  operatingModeLabel: 'Standard' | 'Enhanced';
  guardianLabel: string;
  children: TodayChildRow[];
  privacyNote: string;
  source: 'cloud' | 'synthetic';
  pendingInvitationCount?: number;
}

export interface GuardianApiConfig {
  baseUrl: string;
  actorId: string;
  schoolId: string;
  schoolDate?: string;
}
