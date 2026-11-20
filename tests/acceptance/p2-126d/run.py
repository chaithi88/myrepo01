#!/usr/bin/env python3
"""P2-126d QA runner. Logs to .txt. Unsets inherited RG_QA_PG_* unless --pg."""
from __future__ import annotations
import json, os, subprocess, sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

CT = ZoneInfo("America/Chicago")
ROOT = Path(__file__).resolve().parents[3]
EVID = ROOT / "evidence/test-runs/2026-11-12-P2-126d"
FORBIDDEN = {5432, 4000, 3002, 3003, 5173, 4100, 3004}
PG_PORT = int(os.environ.get("RG_QA_PG_PORT", "55780"))
USER = os.environ.get("RG_QA_PG_USER", "rg_qa_p2126d")
PG_ROOT = Path(os.environ.get("RG_QA_PG_ROOT", "/tmp/rg-qa-p2126d-pg"))
COMMIT = "86c7b76f9e61f7648e06a7ce968057c59bbf6bbb"


def now():
    return datetime.now(CT)


def redact(s: str) -> str:
    pw_file = PG_ROOT / "pw"
    if pw_file.exists():
        pw = pw_file.read_text().strip()
        if pw:
            s = s.replace(pw, "<redacted>")
    return s


def admin_url() -> str:
    pw = (PG_ROOT / "pw").read_text().strip()
    return f"postgresql://{USER}:{pw}@127.0.0.1:{PG_PORT}/postgres"


def base_env(pg: bool) -> dict[str, str]:
    env = os.environ.copy()
    for k in list(env):
        if k.startswith("RG_QA_PG_") or k in {"CLOUD_DATABASE_URL", "DATABASE_URL"}:
            env.pop(k, None)
    env["TZ"] = "America/Chicago"
    env["AUTH_MODE"] = "signed-synthetic"
    if pg:
        if PG_PORT in FORBIDDEN:
            sys.exit(f"REFUSED: port {PG_PORT}")
        env["RG_QA_PG_ADMIN_URL"] = admin_url()
        env["RG_QA_PG_PORT"] = str(PG_PORT)
        env["RG_QA_PG_USER"] = USER
        env["RG_QA_PG_ROOT"] = str(PG_ROOT)
        env["RG_QA_PG_GUARD_LOG"] = str(EVID / "pg-guard.txt")
        env["RG_QA_PG_MIGRATE_CLI"] = "1"
        env["RG_TEST_TCP_PG"] = "1"
    return env


def main() -> int:
    args = sys.argv[1:]
    pg = False
    if args[:1] == ["--pg"]:
        pg = True
        args = args[1:]
    if len(args) < 2:
        print("usage: run.py [--pg] <name> <cmd...>", file=sys.stderr)
        return 2
    name, cmd = args[0], args[1:]
    env = base_env(pg)
    EVID.mkdir(parents=True, exist_ok=True)
    log_path = EVID / f"{name}.txt"
    start = now()
    with log_path.open("w") as log:
        log.write(f"# {name}\n# start {start.isoformat()}\n# command {redact(' '.join(cmd))}\n# pg {pg}\n\n")
        log.flush()
        proc = subprocess.run(cmd, cwd=str(ROOT), env=env, stdout=log, stderr=subprocess.STDOUT, text=True)
        end = now()
        log.write(f"\n# end {end.isoformat()} exit {proc.returncode}\n")
    db = f"TCP PostgreSQL 127.0.0.1:{PG_PORT}" if pg else "in-process (no throwaway PG inherited)"
    row = {
        "qaHead": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
        "name": name,
        "command": [redact(c) for c in cmd],
        "exit": proc.returncode,
        "start_CT": start.isoformat(),
        "end_CT": end.isoformat(),
        "commit": COMMIT,
        "db": db,
        "pg": pg,
        "evidence": str(log_path),
    }
    with (EVID / "commands.jsonl").open("a") as f:
        f.write(json.dumps(row) + "\n")
    print(json.dumps(row), flush=True)
    return proc.returncode


if __name__ == "__main__":
    raise SystemExit(main())
