# P2-085t evidence — teacher /pickup school scope
Impl c4f82d3 on task/P2-085t-teacher-pickup-school-scope (base 696b45c). Local only.
- typecheck.log: tsc pass
- unit.log: 106/106 (incl. test/pickup-school-scope.test.ts)
- build.log: next build pass
- integration-4285.log: 13/13. Temp cloud-api on 127.0.0.1:4285, AUTH_MODE=signed-synthetic, isolated /tmp/p2085t sqlite (fresh; deleted after). Signed mint JWTs only.
  Pine (userPineRcc) observed: sessions=0 visits=0 picked=''; listVisits(Oak session) 404 SESSION_NOT_FOUND;
  validate(Oak Jordan QR) 200 valid:false WRONG_SCOPE; Pine token + X-School-Id Oak -> 403 CROSS_SCHOOL_DENIED.
- Note: the first integration run passed 12/12 on a fresh DB. A rerun on the same DB failed the Enhanced test because the grant had already been consumed (DB pollution, a known issue). The rerun on a fresh DB passed 13/13.
