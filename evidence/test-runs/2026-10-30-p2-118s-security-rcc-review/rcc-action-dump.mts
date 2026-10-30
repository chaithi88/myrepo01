// P2-118s (RG Security): independent RCC role / action / button-state dump. Usage: tsx rcc-action-dump.mts <apps/rcc/src root>
// Renders the real BatchCard (react-dom/server) for every dismissal state x refusal-block kind x highImpactDisabled and
// records each button's label/disabled/title; dumps rccRoles gates per role; dumps the server-code copy and error class.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { pathToFileURL } from 'node:url';
const root = process.argv[2];
if (!root) throw new Error('usage: rcc-action-dump.mts <src root>');
const imp = (p: string) => import(pathToFileURL(`${root}/${p}`).href);
const roles = await imp('lib/rccRoles.ts');
const { BatchCard } = await imp('components/BatchCard.tsx');
const sc = await imp('lib/serverCodes.ts');
const lec = await imp('lib/liveErrorClass.ts');
const { CloudApiError } = await imp('api/client.ts');
const scr = await imp('lib/screenState.ts');
const out: Record<string, unknown> = {};
// 1) role gates
const roleList = Object.values(roles.Roles) as string[];
out.roleGates = Object.fromEntries(roleList.map((r) => [r, {
  canResolveExceptions: roles.canResolveExceptions([r]),
  canSeeRestrictionDetail: roles.canSeeRestrictionDetail([r]),
  canAssignRoles: roles.canAssignRoles([r]),
}]));
out.roleConsts = { EXCEPTION_RESOLVE_ROLES: roles.EXCEPTION_RESOLVE_ROLES, RESTRICTION_DETAIL_ROLES: roles.RESTRICTION_DETAIL_ROLES, ROLE_ASSIGN_ROLES: roles.ROLE_ASSIGN_ROLES };
// 2) BatchCard button states (same input text on both trees)
const AC_TEXT = 'ALREADY_CONSUMED: Already released today. This student already has a release on this school date. (This student already has a release on this school date)';
const VD_TEXT = 'VISIT_DISASSOCIATED: Handoff refused (synthetic)';
const states = ['not_requested','staging_requested','staging_acknowledged','ready_for_pickup','release_authorized','held','handed_over','dismissed_other_method','absent'];
const blocks: Record<string, { refusal?: string; disassociated?: boolean }> = {
  none: {}, already_consumed: { refusal: AC_TEXT }, visit_disassociated_refusal: { refusal: VD_TEXT }, visit_read_disassociated: { disassociated: true },
};
const rows: unknown[] = [];
for (const hid of [false, true]) for (const st of states) for (const [bk, b] of Object.entries(blocks)) {
  const d = { dismissalId: 'd-1', sessionId: 's', schoolId: 'sch', studentId: '44444444-4444-4444-8444-444444444405', visitId: 'v-1', state: st, releaseCommitId: st === 'release_authorized' ? 'rc' : null, version: 3 };
  const html = renderToStaticMarkup(createElement(BatchCard, {
    batch: { batchId: 'b-1', sessionId: 's', schoolId: 'sch', laneId: 'L1', state: 'locked', version: 1, visitIds: ['v-1'] },
    visits: [{ visitId: 'v-1', sessionId: 's', schoolId: 'sch', laneId: 'L1', vehicleId: null, familyId: null, state: 'arrived', version: 1, studentIds: [d.studentId], disassociated: !!b.disassociated }],
    dismissals: [d], actionPhase: 'idle', highImpactDisabled: hid,
    onStage() {}, onAuthorizeExit() {}, onHoldBatch() {}, onHoldDismissal() {}, onRetainDismissal() {}, onAdvanceDismissal() {}, onDemoStale() {},
    handoffBlocks: b.refusal ? { 'd-1': b.refusal } : {},
  }));
  const rowHtml = html.slice(html.indexOf('data-testid="batch-outcome-d-1"'));
  const btn = (label: string) => {
    const m = rowHtml.match(new RegExp(`<button[^>]*>${label.replace(/[()]/g, '\\$&')}`));
    if (!m) return 'absent';
    return (/ disabled=""/.test(m[0]) ? 'DISABLED' : 'enabled') + (/title="([^"]*)"/.exec(m[0])?.[1]?.startsWith('ALREADY_CONSUMED') ? ' [tooltip=refusal]' : '');
  };
  const label = /<span>([^<]*) · v3<\/span>/.exec(rowHtml)?.[1];
  rows.push({ highImpactDisabled: hid, state: st, block: bk, advance: btn('Advance handoff (sim)'), hold: btn('Hold student'), retain: btn('Retain (not collected)'), rowLabel: label, blockShown: rowHtml.includes('data-testid="handoff-blocked-d-1"') });
}
out.batchCardRows = rows;
// 3) copy + classification
out.alreadyConsumedCopy = sc.SERVER_CODE_COPY?.ALREADY_CONSUMED ?? null;
out.nonConflict409 = [...sc.NON_CONFLICT_409].sort();
const cls = (status: number, code: string) => lec.classifyLiveError(new CloudApiError(status, { code, message: 'm' }, 'm'));
out.errorClass = { 'ALREADY_CONSUMED 409': cls(409, 'ALREADY_CONSUMED'), 'OFFLINE 0': cls(0, 'OFFLINE'), 'VERSION_CONFLICT 409': cls(409, 'VERSION_CONFLICT'), 'ROLE_DENIED 403': cls(403, 'ROLE_DENIED') };
out.liveHighImpactDisabled = { offline: scr.liveHighImpactDisabled({ stale: false, offline: true, screenState: 'ready' }), stale: scr.liveHighImpactDisabled({ stale: true, offline: false, screenState: 'ready' }), none: scr.liveHighImpactDisabled({ stale: false, offline: false, screenState: 'ready' }) };
console.log(JSON.stringify(out, null, 1));
