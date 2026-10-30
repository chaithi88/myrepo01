#!/bin/bash
# secret scan: fail if any credential-looking content
grep -rInE "postgres(ql)?://[^:/@ ]+:[^@ ]+@|password[\"']?\s*[:=]\s*[\"']?[^\s\"'*]{4,}|BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}" "$1" && exit 1 || exit 0
