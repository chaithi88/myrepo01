# P2-085v evidence — seed guard + live test fails when unreachable
Base 5c11eab · impl afef1ed. Local only. Demo :4000/:3002 never contacted.
- typecheck.log pass · unit.log 137/137 · build.log pass
- integration-unreachable-46383.log: live test against an unused port → exit 1, ApiUnreachableError (ECONNREFUSED), 0/13 pass, no SKIP
- integration-4289.log: 13/13 against temp cloud-api 127.0.0.1:4289 (AUTH_MODE=signed-synthetic, isolated /tmp/p2085v sqlite)
- seed-temp-4289.log: `npm run seed:demo -- --base-url=http://127.0.0.1:4289` → exit 0, session/visit/batch/staged dismissal created
- seed-refuse-no-url.log / seed-refuse-demo-4000-env.log / seed-refuse-demo-3002-flag.log: exit 2 with a clear error, run with no-network-probe.mjs preloaded (fetch and TCP connects trapped, exit 99 on any attempt). No attempt was logged.
- probe-selfcheck.log: the same probe does trap a real fetch (to the unused port), so it's armed. The first probe version also trapped tsx's local unix-socket IPC; the final version allows {path} sockets and traps TCP and fetch only.
- Cleanup: temp API killed, port 4289 free, DB deleted.
