// P2-109f: feed the COPY's actual 409 response (s2 commit, verified on an identical post-restart copy, not live) through the
// ff0554ab RCC mapping (apps/rcc/src/lib/serverCodes.ts) — the same functions useLiveWorkspace.ts / BatchCard.tsx call.
import { readFileSync } from 'node:fs';
const W = '/workspace/rideguard-wt-devops-p2109f-serve';
const sc = await import(`${W}/apps/rcc/src/lib/serverCodes.ts`);
const probe = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const err = { status: probe.status, code: probe.body.code, message: probe.body.message };
const text = sc.explainAlreadyConsumed(err.message);
const out = {
  copyResponse: err,
  isAlreadyConsumed: sc.isAlreadyConsumed(err),
  isRefusalNotConflict: sc.isRefusalNotConflict(err.status, err.code),
  rowBlockText: text,
  isAlreadyConsumedBlock: sc.isAlreadyConsumedBlock(text),
  startsWithAlreadyReleasedToday: sc.SERVER_CODE_COPY?.ALREADY_CONSUMED?.startsWith('Already released today') ?? null,
};
console.log(JSON.stringify(out, null, 2));
if (!(out.isAlreadyConsumed && out.isRefusalNotConflict && out.isAlreadyConsumedBlock && text.includes('Already released today'))) process.exit(1);
