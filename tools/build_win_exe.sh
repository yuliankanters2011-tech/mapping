#!/bin/sh
# ============================================================
# Bouwt release/Mapping.exe – volledig zelfstandige Windows exe.
#
#   1. compileren  (tools/win32/launcher.c + icoon/versie-info)
#   2. inpakken    (tools/pack_app.py steekt de héle app erin)
#   3. verifiëren  (payload teruggelezen en met bron vergeleken)
#
# Vereist: Python 3 met het `ziglang`-pakket (pip install ziglang).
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

echo "1/3 Compileren…"
"$PYTHON" -m ziglang cc -target x86_64-windows-gnu -Oz \
  -Wl,--subsystem,windows \
  -o release/Mapping.exe tools/win32/launcher.c electron/app.rc \
  -lshell32 -luser32

echo "2/3 App inpakken in de exe…"
"$PYTHON" tools/pack_app.py --exe release/Mapping.exe

echo "3/3 Payload verifiëren…"
"$PYTHON" tools/pack_app.py --exe release/Mapping.exe --verify

echo "Klaar: release/Mapping.exe"
