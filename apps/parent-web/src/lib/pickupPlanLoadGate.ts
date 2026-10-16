/**
 * P2-068 — bounded loading for PickupPlanPanel.
 *
 * Effect-driven loads claim a key (api identity + schoolDate [+ studentId]).
 * Re-renders with the same key do NOT refetch; only a changed key or an
 * explicit `force` (Refresh button, after submit/cancel) does. This stops a
 * render → effect → setState → render loop from turning into an unbounded
 * GET stream even if a callback identity changes.
 */
export class PickupPlanLoadGate {
  private plansKey: { api: unknown; schoolDate: string } | null = null;
  private requestsKey: { api: unknown; schoolDate: string; studentId: string } | null = null;

  claimPlans(api: unknown, schoolDate: string, force = false): boolean {
    if (!api) return false;
    const k = this.plansKey;
    if (!force && k && k.api === api && k.schoolDate === schoolDate) return false;
    this.plansKey = { api, schoolDate };
    return true;
  }

  claimRequests(api: unknown, schoolDate: string, studentId: string, force = false): boolean {
    if (!api || !studentId) return false;
    const k = this.requestsKey;
    if (!force && k && k.api === api && k.schoolDate === schoolDate && k.studentId === studentId) {
      return false;
    }
    this.requestsKey = { api, schoolDate, studentId };
    return true;
  }
}
