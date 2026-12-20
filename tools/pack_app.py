#!/usr/bin/env python3
"""
pack_app.py – voegt de héle Mapping-app toe aan release/Mapping.exe.

De launcher (tools/win32/launcher.c) leest deze payload bij het starten,
pakt de bestanden uit naar %LOCALAPPDATA%\\Mapping\\app en opent de kaart.
Daardoor is Mapping.exe één zelfstandig bestand dat je overal naartoe
kunt kopieëren.

Bestandsindeling na de PE-structuur:

    [ payload-bestanden achter elkaar ]
    [ index: versie, peSize, bestandslijst met paden+posities ]
    [ uint32  indexlengte ]
    [ 8 bytes magie "MAPAPP01" ]

Met --src MAP wordt de inhoud van die map gepakt (paden relatief
daaraan), bv. de Projectie-app:

    python tools/pack_app.py --exe release/Projectie.exe --src projection

Werken:
    python tools/pack_app.py --exe release/Mapping.exe          # inpakken
    python tools/pack_app.py --exe release/Mapping.exe --verify # controleren
"""
import argparse
import json
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAGIC = b"MAPAPP01"

# Wat erin moet: de bestanden die de browser-versie ook nodig heeft.
TOP_FILES = ["index.html"]
TOP_DIRS = ["css", "js"]
EXTRA_FILES = ["offline/manifest.js"]
VENDOR_DIR = os.path.join("vendor", "leaflet")
VENDOR_KEEP_PREFIXES = ("dist/",)          # alleen de runtime van Leaflet
VENDOR_EXTRA = ["LICENSE"]


def iter_dir(base_rel):
    """Alle bestanden onder map `base_rel` (vooruit-slash paden, gesorteerd)."""
    base = os.path.join(ROOT, base_rel)
    out = []
    for dirpath, dirnames, filenames in os.walk(base):
        dirnames.sort()
        for fn in sorted(filenames):
            full = os.path.join(dirpath, fn)
            rel = os.path.relpath(full, ROOT).replace(os.sep, "/")
            out.append(rel)
    return out


def collect_files(src_dir=None):
    """Gesorteerde, deterministische lijst van te embedden bestanden.

    src_dir: map t.o.v. ROOT waarvan ALLES ingepakt wordt (paden in de
    index zijn relatief daaraan). Zonder src_dir: de Mapping-app vanaf
    de repo-root volgens de lijsten hieronder.
    """
    if src_dir:
        base = os.path.join(ROOT, src_dir)
        if not os.path.isdir(base):
            sys.exit(f"Bronmap niet gevonden: {src_dir}")
        files = []
        for dirpath, dirnames, filenames in os.walk(base):
            dirnames[:] = sorted(
                d for d in dirnames
                if d not in {"__pycache__", ".git", "node_modules"})
            for fn in sorted(filenames):
                if fn.startswith(".") or fn.endswith((".pyc", ".swp", "~")):
                    continue
                full = os.path.join(dirpath, fn)
                rel = os.path.relpath(full, base).replace(os.sep, "/")
                files.append(rel)
        if not files:
            sys.exit(f"Geen bestanden gevonden in: {src_dir}")
        return files
    files = []
    for f in TOP_FILES:
        if not os.path.isfile(os.path.join(ROOT, f)):
            sys.exit(f"Ontbrekend bestand: {f}")
        files.append(f)
    for d in TOP_DIRS:
        files.extend(iter_dir(d))
    for f in EXTRA_FILES:
        if not os.path.isfile(os.path.join(ROOT, f)):
            sys.exit(f"Ontbrekend bestand: {f}")
        files.append(f)
    # Leaflet: alleen runtime (dist/) + licentie, geen src/maps/sourcemaps
    vendor = []
    for rel in iter_dir(VENDOR_DIR):
        sub = rel[len(VENDOR_DIR) + 1:]
        if not sub.startswith(VENDOR_KEEP_PREFIXES):
            continue
        name = os.path.basename(rel)
        if name.endswith(".map") or name.startswith("leaflet-src") or name.endswith(".esm.js"):
            continue
        vendor.append(rel)
    for extra in VENDOR_EXTRA:
        rel = f"{VENDOR_DIR}/{extra}"
        if os.path.isfile(os.path.join(ROOT, rel)):
            vendor.append(rel)
    files.extend(sorted(vendor))

    seen = set()
    unique = []
    for f in files:
        if f not in seen:
            seen.add(f)
            unique.append(f)
    return unique


def read_version():
    with open(os.path.join(ROOT, "package.json"), encoding="utf-8") as fh:
        return json.load(fh)["version"]


def build_index(version, pe_size, entries):
    """index = versie + peSize + bestandslijst (alle little-endian)."""
    ver = version.encode("utf-8")
    if len(ver) > 63:
        sys.exit("Versielangte te lang")
    out = struct.pack("<H", len(ver)) + ver
    out += struct.pack("<I", pe_size)
    out += struct.pack("<I", len(entries))
    for rel, off, size in entries:
        rel_b = rel.encode("utf-8")
        if len(rel_b) > 512:
            sys.exit(f"Pad te lang: {rel}")
        out += struct.pack("<H", len(rel_b)) + rel_b
        out += struct.pack("<QQ", off, size)
    return out


def find_footer(data):
    """Return (peSize, index_bytes) als de payload al aanwezig is, anders None."""
    if len(data) < 16 or data[-8:] != MAGIC:
        return None
    (idx_len,) = struct.unpack_from("<I", data, len(data) - 12)
    if idx_len <= 0 or idx_len > 8 * 1024 * 1024 or len(data) < 12 + idx_len:
        sys.exit("Ongeldige payload-footer gevonden")
    idx = data[len(data) - 12 - idx_len: len(data) - 12]
    ver_len = struct.unpack_from("<H", idx, 0)[0]
    pos = 2 + ver_len
    (pe_size,) = struct.unpack_from("<I", idx, pos)
    if pe_size <= 0 or pe_size > len(data):
        sys.exit("Ongeldig peSize in index")
    return pe_size, idx


def parse_index(idx):
    """Volledig index parsen → (version, [(path, off, size), ...])."""
    ver_len = struct.unpack_from("<H", idx, 0)[0]
    pos = 2
    version = idx[pos:pos + ver_len].decode("utf-8")
    pos += ver_len
    pe_size = struct.unpack_from("<I", idx, pos)[0]
    pos += 4
    (count,) = struct.unpack_from("<I", idx, pos)
    pos += 4
    entries = []
    for _ in range(count):
        (plen,) = struct.unpack_from("<H", idx, pos)
        pos += 2
        rel = idx[pos:pos + plen].decode("utf-8")
        pos += plen
        off, size = struct.unpack_from("<QQ", idx, pos)
        pos += 16
        entries.append((rel, off, size))
    if pos != len(idx):
        sys.exit("Indexlengte klopt niet met inhoud")
    return version, pe_size, entries


def pack(exe_path, src_dir=None):
    with open(exe_path, "rb") as fh:
        data = bytearray(fh.read())

    # Idempotent: bestaande payload eerst weghalen
    footer = find_footer(data)
    if footer:
        pe_size, _ = footer
        data = data[:pe_size]

    version = read_version()
    files = collect_files(src_dir)

    payload = bytearray()
    entries = []
    for rel in files:
        with open(os.path.join(ROOT, src_dir or "", rel), "rb") as fh:
            blob = fh.read()
        off = len(data) + len(payload)
        entries.append((rel, off, len(blob)))
        payload += blob

    idx = build_index(version, len(data), entries)
    data += payload + idx + struct.pack("<I", len(idx)) + MAGIC

    with open(exe_path, "wb") as fh:
        fh.write(data)

    total_kb = len(data) / 1024
    print(f"Payload: {len(files)} bestanden, "
          f"{len(payload) / 1024:.0f} KB ingebed → {exe_path} "
          f"({total_kb:.0f} KB totaal, versie {version})")


def verify(exe_path, src_dir=None):
    """Leest de exe zoals de launcher dat doet en vergelijkt elk bestand."""
    with open(exe_path, "rb") as fh:
        data = fh.read()

    footer = find_footer(data)
    if not footer:
        sys.exit("VERIFY FOUT: geen payload aanwezig in " + exe_path)
    _, idx = footer
    version, pe_size, entries = parse_index(idx)

    payload_end = len(data) - 12 - len(idx)
    if payload_end < pe_size:
        sys.exit("VERIFY FOUT: payload-regio ongeldig")

    for rel, off, size in entries:
        if off < pe_size or off + size > payload_end:
            sys.exit(f"VERIFY FOUT: buiten payload-regio: {rel}")
        embedded = data[off:off + size]
        src_path = os.path.join(ROOT, src_dir or "", rel)
        if not os.path.isfile(src_path):
            sys.exit(f"VERIFY FOUT: bronbestand ontbreekt: {rel}")
        with open(src_path, "rb") as fh:
            if fh.read() != embedded:
                sys.exit(f"VERIFY FOUT: inhoud wijkt af: {rel}")

    # magie + structuur al gecheckt door find_footer/parse_index
    print(f"Verify OK: {len(entries)} bestanden identiek aan bron, "
          f"versie {version}, payload {pe_size}→{payload_end} "
          f"({(payload_end - pe_size) / 1024:.0f} KB)")


def main():
    ap = argparse.ArgumentParser(description="Embed de Mapping-app in de exe")
    ap.add_argument("--exe", default=os.path.join(ROOT, "release", "Mapping.exe"))
    ap.add_argument("--src", default=None,
                    help="map met in te pakken app (t.o.v. repo-root), "
                         "bv. projection")
    ap.add_argument("--verify", action="store_true",
                    help="alleen controleren of de payload klopt")
    args = ap.parse_args()

    if not os.path.isfile(args.exe):
        sys.exit(f"Exe niet gevonden: {args.exe} (eerst compileren)")

    if args.verify:
        verify(args.exe, args.src)
    else:
        pack(args.exe, args.src)


if __name__ == "__main__":
    main()
