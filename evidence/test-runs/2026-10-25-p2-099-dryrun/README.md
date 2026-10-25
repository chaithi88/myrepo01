# P2-092b: P2-099 fixed-0018 dry-run (2026-10-25 CT, local synthetic, scratch DBs only)

- **Code:** the `task/P2-092-refresh-prep` branch, with main `c1ff2c8` merged in (merge commit `1727bcf`). The P2-099 0018 is from `c8def5f`. My earlier commits (`a63a5f2`) and the Coordinator's (`8d6a961`, `a909bfc`) are kept.
- **Demo untouched:**
  - Postgres 34180, cloud-api 36168, edge 36175, RCC 36143, Teacher 36212 and Parent 36213 are unchanged (`serving-before.txt` = `serving-after.txt`).
  - Counts for `rideguard_cloud` (49 tables) and `rideguard_edge` (47 tables) are identical before and after.
  - 0018 is not on live (`live-0018-absent.txt`).
  - The demo `.migrated` marker is unchanged.
- **How migrate.mjs was run:**
  - Always with `CLOUD_DATABASE_URL=<scratch>` only, so it never targeted the edge DB or a demo DB.
  - It used the p2089 `infra/tcp-postgres/node_modules` through a temporary symlink, which I removed afterwards.
- **Object check:** `scripts/objects.sql` (read-only).

## 1. Restored copy at 0017 (`p2092_scratch_cloud_p2099`, from the 14:19 CT P2-092 backup)
| | exit | counts (49 tables) | objects |
|---|---|---|---|
| before | n/a | `counts-p2099-before.txt` (= live) | no check; `delegation_id` NOT NULL; 6 FKs |
| run 1 | **0** (`p2099-run1.txt`) | identical | check present, `convalidated=true`; partial unique index; FKs `guardian_user_id→app_user`, `visit_party_id→visit_party`; all three columns nullable; 8 FKs |
| run 2 | **0** (`p2099-run2.txt`) | identical | identical to run 1. There is still exactly 1 check and no duplicate FKs. |

## 2. Fresh empty DB (`p2092_scratch_cloud_fresh_p2099`: schema.sql + 0002..0018)
- **Run 1:** exit **0**.
- **Run 2:** exit **0**. It skips schema.sql because `tenant` already exists, then re-applies 0002..0018 without errors.
- **Tables:** 48, all with 0 rows. Both runs give the same counts.
- **Why 48, not 49:** the demo's extra table is `rg_lock_probe`, from locking-test.mjs. It is not part of the schema.
- **Objects:** the same as §1 after both runs.
- **P2-092 comparison:** this replaces the P2-092 failure (`../2026-10-25-p2-092-refresh-prep/runner-fresh-run*.txt`, exit 1).

## 3. e453dc0 code against the fixed 0018 schema
- **Setup:**
  - Scratch DB `p2092_scratch_cloud_compat_e453dc0`, a TEMPLATE copy of `p2092_scratch_cloud_p2099` after run 2.
  - A throwaway cloud-api from `/workspace/rideguard-wt-devops-p2089` (product e453dc0), running `tsx src/index.ts`.
  - Env: `HOST=127.0.0.1 PORT=4900 CLOUD_DB_DRIVER=pg`, `SIGNAL_ACTUATION_ENABLED=false`, and `CLOUD_DATABASE_URL` pointing at the compat DB.
  - The boot seed skipped because the tenant already exists. Log: `throwaway-cloud-api-4900.log`.
  - `scripts/req.mjs` defaults to :4900 and refuses the demo ports.
- **Reads:** health → 200 (`persistence: pg`). All of these returned 200:
  - c01/c02 `/v1/me` (RCC, Avery)
  - c03/c04 `/v1/parent/today` (10-25, 09-25)
  - c05 session snapshot
  - c06/c07 sessions list
  - c08 change-request list
- **Write:**
  - c09 create CR for Jordan on 2026-10-27 → **201**.
  - c10 cancel (`expectedVersion` 1) → **200**, `cancelled`, v2.
  - c11 list → 200.
  - c12 guardian-arrival duplicate → 200 `created:false`.
- **Helper bug (mine, not 0018):** `probes/c10x-…json` is a first cancel attempt sent with the literal id `undefined`. It came back 500, which is the known e453dc0 non-UUID defect (P2-089 defect 1, fixed at 1fe6030+).
- **Row deltas on compat:** `counts-compat-delta.txt` shows `pickup_plan_change_request` +1, `idempotency_record` +2 and `outbox_event` +1. This is what the create+cancel should produce. XOR violations: 0.
- **Shutdown:** I stopped the throwaway process. :4900 is closed and the compat DB has 0 backends.
- **Not exercised end-to-end:** an e453dc0 delegation reserve (an insert into `release_reservation`). The seeded grant is past its window, so a reserve would return GRANT_EXPIRED. The P2-092 rolled-back test showed that a legacy delegation-only row satisfies the XOR check (`../2026-10-25-p2-092-refresh-prep/dryrun-0018-xor-nonempty.txt`).

## Scratch DBs added (left in place)
- `p2092_scratch_cloud_p2099`: now migrated with the fixed 0018.
- `p2092_scratch_cloud_fresh_p2099`
- `p2092_scratch_cloud_compat_e453dc0`

The P2-092 and p2089 scratch DBs were not touched.
