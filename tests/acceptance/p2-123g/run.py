#!/usr/bin/env python3
"""P2-123g QA runner. Throwaway TCP PG only. Never 5432/demo ports. Logs to .txt."""
from __future__ import annotations

import json, os, subprocess, sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

CT = ZoneInfo("America/Chicago")
ROOT = Path(__file__).resolve().parents[3]
EVID = ROOT / "evidence/test-runs/2026-11-12-P2-123g"
FORBIDDEN = {5432, 4000, 3002, 3003, 5173, 4100, 3004}
PG_PORT = int(os.environ.get("RG_QA_PG_PORT", "55760"))
CLOSED_PORT = int(os.environ.get("RG_QA_CLOSED_PORT", "55761"))
API_PORT = int(os.environ.get("P2045_PG_PORT", "45760"))
USER = os.environ.get("RG_QA_PG_USER", "rg_qa_p2123g")
PG_ROOT = Path(os.environ.get("RG_QA_PG_ROOT", "/tmp/rg-qa-p2123g-pg"))
NATIVE = os.environ.get(
    "RG_QA_PG_NATIVE",
    "/workspace/rideguard-tools/embedded-pg-18.4/node_modules/@embedded-postgres/linux-x64/native",
)
FAKE_SO = os.environ.get("RG_QA_FAKETIME_SO", "/tmp/libfaketime/src/libfaketime.so.1")
COMMIT = "cdbfd3545808e0aaf989d3fe1dfd0d46ece7036d"

for p in (PG_PORT, CLOSED_PORT, API_PORT):
    if p in FORBIDDEN:
        sys.exit(f"REFUSED: port {p} is a demo/forbidden port")


def now() -> datetime:
    return datetime.now(CT)


def redact(s: str) -> str:
    pw_file = PG_ROOT / "pw"
    if pw_file.exists():
        pw = pw_file.read_text().strip()
        if pw:
            s = s.replace(pw, "<redacted>")
    return s


def append_cmd(name: str, command: list[str], exit_code: int, start: datetime, end: datetime, evidence: str, db: str):
    EVID.mkdir(parents=True, exist_ok=True)
    row = {
        "qaHead": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
        "name": name,
        "command": [redact(c) for c in command],
        "exit": exit_code,
        "start_CT": start.isoformat(),
        "end_CT": end.isoformat(),
        "commit": COMMIT,
        "db": db,
        "evidence": evidence,
    }
    with (EVID / "commands.jsonl").open("a") as f:
        f.write(json.dumps(row) + "\n")
    print(json.dumps(row), flush=True)


def run(name: str, command: list[str], env: dict[str, str] | None, log_path: Path, cwd: Path | None = None) -> int:
    log_path.parent.mkdir(parents=True, exist_ok=True)
    start = now()
    with log_path.open("w") as log:
        log.write(f"# {name}\n# start {start.isoformat()}\n# command {redact(' '.join(command))}\n\n")
        log.flush()
        proc = subprocess.run(command, cwd=str(cwd or ROOT), env=env, stdout=log, stderr=subprocess.STDOUT, text=True)
        end = now()
        log.write(f"\n# end {end.isoformat()} exit {proc.returncode}\n")
    db = f"TCP PostgreSQL 127.0.0.1:{PG_PORT}"
    append_cmd(name, command, proc.returncode, start, end, str(log_path), db)
    return proc.returncode


def admin_url() -> str:
    pw = (PG_ROOT / "pw").read_text().strip()
    return f"postgresql://{USER}:{pw}@127.0.0.1:{PG_PORT}/postgres"


def base_env() -> dict[str, str]:
    env = os.environ.copy()
    # Do not inherit leftover demo/QA URLs.
    for k in list(env):
        if k.startswith("RG_QA_PG_") or k in {"CLOUD_DATABASE_URL", "DATABASE_URL"}:
            env.pop(k, None)
    env["TZ"] = "America/Chicago"
    env["AUTH_MODE"] = "signed-synthetic"
    env["CLOUD_DB_DRIVER"] = "pg"
    env["RG_QA_PG_ADMIN_URL"] = admin_url()
    env["RG_QA_PG_PORT"] = str(PG_PORT)
    env["RG_QA_PG_USER"] = USER
    env["RG_QA_PG_ROOT"] = str(PG_ROOT)
    env["RG_QA_PG_NATIVE"] = NATIVE
    env["P2045_PG_PORT"] = str(API_PORT)
    env["RG_QA_PG_GUARD_LOG"] = str(EVID / "pg-guard.txt")
    env["RG_QA_PG_MIGRATE_CLI"] = "1"
    return env


def with_faketime(env: dict[str, str], stamp: str | None) -> dict[str, str]:
    if not stamp:
        return env
    env = env.copy()
    env["LD_PRELOAD"] = FAKE_SO
    env["FAKETIME"] = stamp if stamp.startswith("@") else f"@{stamp}"
    env["FAKETIME_DONT_FAKE_MONOTONIC"] = "1"
    env["TZ"] = "America/Chicago"
    return env


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: run.py <name> ...", file=sys.stderr)
        return 2
    name = sys.argv[1]
    rest = sys.argv[2:]
    env = base_env()
    # optional: --faketime '2027-02-01 12:00:00'
    faketime = None
    if rest[:1] == ["--faketime"]:
        faketime = rest[1]
        rest = rest[2:]
        env = with_faketime(env, faketime)
    if not rest:
        print("missing command", file=sys.stderr)
        return 2
    log = EVID / f"{name}.txt"
    return run(name, rest, env, log)


if __name__ == "__main__":
    raise SystemExit(main())
