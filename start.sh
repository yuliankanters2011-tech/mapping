#!/bin/sh
# Mapping - start de kaartsoftware (macOS / Linux)
# Dubbelklik dit bestand of draai: sh start.sh
cd "$(dirname "$0")" || exit 1

if command -v xdg-open >/dev/null 2>&1; then
  xdg-open index.html
elif command -v open >/dev/null 2>&1; then
  open index.html
else
  echo "Open index.html handmatig in je browser."
fi
