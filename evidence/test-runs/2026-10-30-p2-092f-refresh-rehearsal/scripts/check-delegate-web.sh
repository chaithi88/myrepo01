#!/bin/bash
# Check delegate-web: loopback-only bind on :3004, listener PID, env flags, HTTP 200 on /.
ss -ltnp | grep -E ':3004\b' || { echo "delegate-web: NOT listening on :3004"; exit 1; }
B=$(ss -ltnH 'sport = :3004' | awk '{print $4}' | sort -u | tr '\n' ' ')
echo "bind: $B"; [ "$B" = "127.0.0.1:3004 " ] || { echo "FAIL: not 127.0.0.1-only"; exit 2; }
P=$(ss -ltnpH 'sport = :3004' | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2)
echo "listener pid: $P ($(ps -o args= -p $P | cut -c1-80))"
tr '\0' '\n' < /proc/$P/environ 2>/dev/null | grep -E '^(SIGNAL_ACTUATION_ENABLED|NEXT_PUBLIC_API_MODE|NEXT_PUBLIC_CLOUD_API_URL|NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS)=' || true
echo "GET / -> $(curl -s -o /dev/null -w '%{http_code}' --max-time 60 http://127.0.0.1:3004/)"
