#!/bin/sh
# ============================================================
# Bouwt release/Mapping.exe – native Windows x64 launcher.
# Werkt vanaf Linux, macOS én Windows; er is alleen Python met
# het `ziglang`-pakket nodig (eenmalig: pip install ziglang).
#
# De exe is klein (~77 KB), vraagt geen installatie en opent
# Mapping in een eigen app-venster (Edge/Chrome app-modus).
# ============================================================
set -e
cd "$(dirname "$0")/.."

PYTHON="${PYTHON:-python3}"
command -v "$PYTHON" >/dev/null 2>&1 || PYTHON=python

"$PYTHON" -c "import ziglang" 2>/dev/null || {
  echo "ziglang niet gevonden – installeer met:  pip install ziglang"
  exit 1
}

mkdir -p release
"$PYTHON" -m ziglang cc -target x86_64-windows-gnu -Oz \
  -Wl,--subsystem,windows \
  -o release/Mapping.exe tools/win32/launcher.c electron/app.rc \
  -lshell32 -luser32

echo "Klaar: release/Mapping.exe"
