# P2-085u evidence — live-test guard (impl 69a13b8, base 26cf35b)
- typecheck.log pass · unit.log 121/121 (+ test/live-test-guard.test.ts) · build.log pass
- integration-unset.log / integration-empty.log / integration-4000.log: exit 1, LiveTestGuardError thrown at load (loud fail, no request made; :4000 never contacted)
- integration-4286.log: 13/13 against temp cloud-api 127.0.0.1:4286, AUTH_MODE=signed-synthetic, isolated /tmp/p2085u sqlite (fresh, deleted after; process killed, port freed)
