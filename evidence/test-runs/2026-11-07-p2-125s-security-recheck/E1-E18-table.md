# P2-125s E1–E18 disposition table (target a2227ecb)

Source inventory: `docs/security/RF-5-inventory.md` (merged ac6fc9a5). Evidence: independent Security probe + Backend focused P2-123c/b/d/116b/115b/123a on sql.js, PGlite, TCP pg.

| # | Result | Evidence |
|---|--------|----------|
| E1 | **PASS** | Restricted/unlinked by-id GET → 404 NOT_FOUND, no writes; grant history not voided. Control: GET 200 while restricted. |
| E2 | **PASS** | Restricted revoke → 404; history retained (state stays active until explicit revoke). |
| E3 | **PASS** | Claim resolve/approve/mint after restriction → outcome `unavailable`; no presentation write. |
| E4 | **PASS** | QR after restriction → valid:false; party/delegation/reservation/presentation unchanged. |
| E5 | **PASS** | Delegation reserve fresh+replay after ineligibility → 409; no writes. |
| E6 | **PASS** | Party-neutral reserve fresh+replay → 409; no writes. |
| E7 | **PASS** | Both commit routes fresh after ineligibility → 409; no consumption. |
| E8 | **PASS** | Enhanced handoff/confirm after restriction → 403 AUTHORIZATION_INVALID; commit history kept. |
| E9 | **PASS (C1)** | Standard: eligible no ID/QR; restricted/unlinked refused; sibling batch one restricted child refused; Hold keeps NOT_READY. Control: Standard while restricted succeeded. |
| E10 | **PASS (fail-closed)** | Q-RF5-B working rule: create/reserve/commit/verify/handoff replays after ineligibility refuse; no new writes. Pending Chandra. |
| E11 | **PASS** | return-to-class from release_authorized invalidates permission; old handoff refused; physical handoff never erased (Backend races). **Residual:** held not accepted (NEW-STRAND-HOLD). |
| E12 | **PASS** | Takeover only when delegate dead; live takeover refused; grant not revived to active; commit of revoked grant refused. |
| E13 | **PASS** | Q3 second party → 409 VISIT_PARTY_CONFLICT; no silent overwrite. |
| E14 | **PASS** | Invitation accept after deny/expiry covered in Backend P2-123a / P2-107 regressions (focused suite). |
| E15 | **PASS (Q5)** | Approve without accept → 409 INVITATION_NOT_ACCEPTED; atomic no relationship/idem. Control: approve 200. |
| E16 | **PASS (NF-14)** | Mismatch → 422 DRIVER_PERSON_MISMATCH before insert; guardian/delegate binding; stale replay after takeover refused. Control: forged 201. |
| E17 | **PASS** | Cross-guardian 404; malformed id 404 (no pg 500); malformed school CROSS_SCHOOL_DENIED. |
| E18 | **PASS (NF-18)** | P2-115b still closed on all 3 drivers incl. pg races. |

