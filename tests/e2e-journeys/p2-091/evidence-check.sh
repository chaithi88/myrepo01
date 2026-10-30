#!/usr/bin/env bash
# P2-091 evidence integrity + secret scan.
#   evidence-check.sh scan <dir>   secret scan (exit 1 on any hit); prints the patterns and per-pattern hit counts
#   evidence-check.sh git  <dir>   after `git add`: `git status --ignored --short <dir>` must be empty AND
#                                   the file list on disk must equal `git ls-files <dir>` (index); exit 1 otherwise
# Patterns: JWT (eyJ..), Bearer tokens, connection strings with an unredacted password, password=/password:,
# the throwaway PG password (from $RG_QA_PG_ROOT/pw if present), SYNTHETIC_AUTH_HMAC_SECRET value if set,
# raw presentation tokens (pres_...), claim/opaque token values (unredacted, >12 chars), *.log files (gitignored).
# P2-108d: also /v1/claims/<token> and /d/claim_<token> URLs, acceptToken/claimToken values in any syntax, raw claim_/inv_ tokens.
set -uo pipefail
mode=${1:?scan|git}; dir=${2:?dir}; cd "$(git -C "$dir" rev-parse --show-toplevel)" || exit 2
rel=$(realpath --relative-to=. "$dir")
case $mode in
scan)
  declare -A P=(
    [jwt]='eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}'
    [bearer]='Bearer [A-Za-z0-9._~+/-]{12,}'
    [conn-with-password]='[a-z][a-z0-9+]*://[^:/@[:space:]"]+:[^*@[:space:]"/]+@'
    [password-assign]='(password|passwd|pwd)["'"'"']?[[:space:]]*[=:][[:space:]]*["'"'"']?[^*[:space:]"'"'"',}]{3,}'
    [presentation-token]='pres_[A-Za-z0-9_-]{12,}'
    [claim-or-opaque-token-value]='"(claimToken|opaqueToken|token)"[[:space:]]*:[[:space:]]*"[^"…]{13,}"'
    # P2-108d: token-bearing URLs and accept/claim token values in any form (JSON, key=value, key: value, log lines)
    [claims-url-token]='/v1/claims/[A-Za-z0-9_%-]{12,}'
    [delegate-pass-url-token]='/d/claim_[A-Za-z0-9_-]{6,}'
    [accept-or-claim-token-value]='"?(acceptToken|claimToken)"?[[:space:]]*[:=][[:space:]]*"?[A-Za-z0-9_-]{12,}'
    [raw-claim-or-invite-token]='(^|[^A-Za-z0-9])(claim|inv)_[A-Za-z0-9_-]{16,}'
  )
  PW=${RG_QA_PG_ROOT:-/tmp/rg-qa-p2091-pg}/pw; [ -s "$PW" ] && P[throwaway-pg-password]=$(sed 's/[][\.*^$+?(){}|/]/\\&/g' "$PW" | head -1)
  [ -n "${SYNTHETIC_AUTH_HMAC_SECRET:-}" ] && P[hmac-secret]=$SYNTHETIC_AUTH_HMAC_SECRET
  total=0; echo "secret scan of $rel at $(date '+%Y-%m-%d %H:%M:%S %Z') (binary files included via grep -a)"
  for k in $(printf '%s\n' "${!P[@]}" | sort); do
    n=$(grep -rEaoi -- "${P[$k]}" "$rel" 2>/dev/null | wc -l); total=$((total+n))
    shown=${P[$k]}; [[ $k == throwaway-pg-password || $k == hmac-secret ]] && shown='<value from file/env, not printed>'
    echo "  $k: $n hit(s)   pattern: $shown"
    [ "$n" -gt 0 ] && grep -rEali -- "${P[$k]}" "$rel" | sed 's/^/      in: /'
  done
  nlog=$(find "$rel" -name '*.log' | wc -l); echo "  *.log files (root .gitignore drops them): $nlog"; total=$((total+nlog))
  echo "secret-scan result: $([ $total -eq 0 ] && echo CLEAN || echo "HITS=$total")"; [ $total -eq 0 ] ;;
git)
  full=$(git status --ignored --short -- "$rel"); st=$(echo "$full" | grep -E '^(\?\?|!!)' || true); staged=$(echo "$full" | grep -cE '^[AM]' || true); disk=$(cd "$rel" && find . -type f | sed 's|^\./||' | sort)
  idx=$(git ls-files -- "$rel" | sed "s|^$rel/||" | sort); d=$(diff <(echo "$disk") <(echo "$idx"))
  echo "git integrity of $rel at $(date '+%Y-%m-%d %H:%M:%S %Z')"
  if [ -z "$st" ]; then echo "  git status --ignored --short: no ignored (!!) or untracked (??) entries ($staged staged-not-yet-committed A/M entries; 0 after commit)"; else echo "  git status --ignored --short: IGNORED/UNTRACKED:"; echo "$st" | sed 's/^/    /'; fi
  echo "  files on disk: $(echo "$disk" | grep -c .)   git ls-files: $(echo "$idx" | grep -c .)   diff: $([ -z "$d" ] && echo '(none)' || { echo; echo "$d" | sed 's/^/    /'; })"
  [ -z "$st" ] && [ -z "$d" ] && echo "git-integrity result: MATCH" || { echo "git-integrity result: MISMATCH"; exit 1; } ;;
*) echo "usage: $0 scan|git <dir>"; exit 2 ;;
esac
