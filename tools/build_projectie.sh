#!/bin/sh
# ============================================================
# Bouwt release/Projectie.exe – zelfstandige Windows-exe voor
# projection mapping (de héle app als payload).
#
#   0. tests draaien (warp-wiskunde + url-encoder)
#   1. compileren (launcher + urlbuild + icoon/versie, met
#      Projectie-namen via -D)
#   2. inpakken (tools/pack_app.py --src projection)
#   3. verifiëren
#
# Vereist: Python 3 met `ziglang` (pip install ziglang) + node.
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

echo "0/3 Tests…"
node tests/proj.js
TESTBIN="url_test_bin"
"$PYTHON" -m ziglang cc -fshort-wchar -o "$TESTBIN" \
  tests/url_test.c tools/win32/urlbuild.c
"./$TESTBIN" || { echo "URL-test MISLUKT – build afgebroken"; exit 1; }
rm -f "$TESTBIN" "$TESTBIN.exe"

echo "1/3 Compileren…"
"$PYTHON" -m ziglang cc -target x86_64-windows-gnu -Oz \
  -Wl,--subsystem,windows \
  '-DAPP_NAME=L"Projectie"' \
  '-DAPP_TITLE=L"Projectie - projection mapping"' \
  '-DEXE_NAME=L"Projectie.exe"' \
  -o release/Projectie.exe \
  tools/win32/launcher.c tools/win32/urlbuild.c \
  electron/projectie.rc -lshell32 -luser32

echo "2/3 App inpakken in de exe…"
"$PYTHON" tools/pack_app.py --exe release/Projectie.exe --src projection

echo "3/3 Payload verifiëren…"
"$PYTHON" tools/pack_app.py --exe release/Projectie.exe --src projection --verify

echo "Klaar: release/Projectie.exe"
