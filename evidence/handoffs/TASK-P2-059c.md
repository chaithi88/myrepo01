# TASK-P2-059c — RG Architect handoff

- Branch: task/P2-059c-contracts, base main 3b391d8 (local only, no push, no remotes)
- Scope: packages/contracts (OpenAPI, fixtures, validate script), docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md, evidence. No product/server code.
- Contract tests: `npm test -w @rideguard/contracts`, passed=133 failed=0 (was 125)
- Codes for Backend: TASK-P2-059c-CODES.md
- Full rules, VERSION_* route table, server drift and open questions: RG016 doc, section "P2-059c".

Summary:
1. Family match (c) = an arriving party recorded on the visit, either a guardian with an active guardian_student_relationship or an active delegation for the student created by such a guardian. Not vehicle-based: visit/vehicle/invitation family_id are not used. The data model has no arriving-party link, so Backend has to add one (contracts note: visit_party). Until that row exists, the check fails closed with 409 VISIT_MISMATCH.
2. 409 DELEGATION_DATE_MISMATCH (new): delegation.school_date != session.school_date. Checked on reserve and on commit.
3. eligible-owners returns 200 [] when the case is resolved or its session is closed (reopened is not closed).
4. Any ownership change, including the first assignment, invalidates approvals. Resolve then gets 409 SECONDARY_APPROVAL_STALE.
5. maxLength 500 on 13 request reason fields plus retain safeDisposition. Over the cap is 422 VALIDATION.
6. Past owners are named in the secondary-approvals and secondary-review text.
A. VERSION_CONFLICT / STALE_VERSION / INVALID_TRANSITION are documented on 9 transition routes. Recommendation: fold VERSION_CONFLICT into STALE_VERSION later.
B. Drift fixes: past-owner text added, and retain staff is documented as RESPONSIBLE_STAFF_INVALID.
RG-016 and SEC-004 stay open.
