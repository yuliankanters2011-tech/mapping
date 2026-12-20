#!/usr/bin/env python3
"""
download_tiles.py – download kaarttegels naar offline/tiles voor Mapping.

Werkt volledig met de Python-standaardbibliotheek (geen pip nodig).
Heeft één keer internet nodig; daarna werkt de kaart offline vanaf de stick.

Voorbeelden:
  python tools/download_tiles.py --place "Dongen" --radius 15 --zooms 8-16
  python tools/download_tiles.py --bbox 51.50 4.90 52.30 5.80 --zooms 8-15
  python tools/download_tiles.py --place "Dongen" --radius 10 --zooms 8-17 --source luchtfoto
  python tools/download_tiles.py --place "Dongen" --radius 15 --zooms 8-16 --name "Mijn regio"

Bronnen: osm (OpenStreetMap), brt (Nederlandse achtergrondkaart),
         luchtfoto (PDOK luchtfoto), satelliet (Esri).
"""

import argparse
import json
import math
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT_DEFAULT = os.path.join(ROOT, "offline", "tiles")

SOURCES = {
    "osm": {
        "url": "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        "delay": 0.12,
        "note": "OpenStreetMap (controleer het gebruikbeleid bij groot gebruik)",
    },
    "brt": {
        "url": "https://service.pdok.nl/brt/achtergrondkaart/wmts/v2_0/standaard/EPSG:3857/{z}/{x}/{y}.png",
        "delay": 0.05,
        "note": "PDOK BRT achtergrondkaart",
    },
    "luchtfoto": {
        "url": "https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0/Actueel_ortho25/EPSG:3857/{z}/{x}/{y}.jpeg",
        "delay": 0.05,
        "note": "PDOK luchtfoto (jpeg)",
    },
    "satelliet": {
        "url": "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        "delay": 0.1,
        "note": "Esri World Imagery",
    },
}

USER_AGENT = "Mapping-USB/1.0 (portable offline map pack; personal use)"


# ---------------- geo-math ----------------
def latlng_to_tile(lat, lng, zoom):
    lat = max(min(lat, 85.05112878), -85.05112878)
    n = 2 ** zoom
    x = int((lng + 180.0) / 360.0 * n)
    lat_rad = math.radians(lat)
    y = int((1.0 - math.log(math.tan(lat_rad) + 1.0 / math.cos(lat_rad)) / math.pi) / 2.0 * n)
    return max(0, min(n - 1, x)), max(0, min(n - 1, y))


def geocode_place(name):
    """Zoek een plaats op via Nominatim (internet nodig)."""
    url = ("https://nominatim.openstreetmap.org/search?format=json&limit=1"
           "&accept-language=nl&q=" + urllib.parse.quote(name))
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            data = json.loads(r.read().decode("utf-8"))
    except Exception as e:
        sys.exit(f"Zoeken naar '{name}' mislukt ({e}).\n"
                 "Geen internet? Gebruik dan --bbox in plaats van --place.")
    if not data:
        sys.exit(f"Plaats niet gevonden: {name}")
    return float(data[0]["lat"]), float(data[0]["lon"]), data[0].get("display_name", name)


def bbox_from_center(lat, lng, radius_km):
    dlat = radius_km / 111.32
    dlng = radius_km / (111.32 * max(0.15, math.cos(math.radians(lat))))
    return lat - dlat, lng - dlng, lat + dlat, lng + dlng


# ---------------- download ----------------
def download_tiles(bbox, zooms, source, out_dir, name, delay_override=None, dry_run=False):
    min_lat, min_lng, max_lat, max_lng = bbox
    src = SOURCES[source]
    delay = delay_override if delay_override is not None else src["delay"]

    manifest_path = os.path.join(ROOT, "offline", "manifest.js")

    jobs = []
    for z in zooms:
        x0, y0 = latlng_to_tile(max_lat, min_lng, z)
        x1, y1 = latlng_to_tile(min_lat, max_lng, z)
        for x in range(min(x0, x1), max(x0, x1) + 1):
            for y in range(min(y0, y1), max(y0, y1) + 1):
                jobs.append((z, x, y))

    total = len(jobs)
    if total == 0:
        sys.exit("Geen tegels berekend – controleer gebied/zoomlevels.")
    est_mb = total * 15 / 1024  # ruwe schatting ~15 kB per tegel
    print(f"Regio  : {min_lat:.4f},{min_lng:.4f} → {max_lat:.4f},{max_lng:.4f}")
    print(f"Zoom   : {min(zooms)}-{max(zooms)}   Bron: {source} ({src['note']})")
    print(f"Tegels : {total:,}  (geschat ≈ {est_mb:.0f} MB)".replace(",", "."))

    if dry_run:
        print("\nDRY-RUN – er wordt niets gedownload.")
        for z, x, y in jobs[:5]:
            ext = "jpeg" if source == "luchtfoto" else "png"
            rel = os.path.join(str(z), str(x), f"{y}.{ext}")
            print("  zou downloaden: " + src["url"].format(z=z, x=x, y=y))
            print("    → " + os.path.join(out_dir, rel))
        if total > 5:
            print(f"  … en nog {total - 5} tegels")
        return
    if total > 60000:
        answer = input("Dat is veel – doorgaan? [j/N] ").strip().lower()
        if answer not in ("j", "ja", "y", "yes"):
            sys.exit("Geannuleerd.")

    opener = urllib.request.build_opener()
    opener.addheaders = [("User-Agent", USER_AGENT)]
    done = skipped = failed = 0
    t_start = time.time()

    for i, (z, x, y) in enumerate(jobs, 1):
        ext = "jpeg" if source == "luchtfoto" else "png"
        path = os.path.join(out_dir, str(z), str(x), f"{y}.{ext}")
        # ook png-variant overslaan als die al bestaat
        alt = os.path.join(out_dir, str(z), str(x), f"{y}.png")
        if os.path.exists(path) or (ext == "jpeg" and os.path.exists(alt)):
            skipped += 1
            continue

        url = src["url"].format(z=z, x=x, y=y)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        ok = False
        for attempt in range(3):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
                with urllib.request.urlopen(req, timeout=20) as r:
                    data = r.read()
                if len(data) > 100:  # lege/HTML-foutpagina's negeren
                    with open(path, "wb") as f:
                        f.write(data)
                    ok = True
                break
            except urllib.error.HTTPError as e:
                if e.code in (404, 403):
                    break  # geen tegel op dit niveau
                time.sleep(1.5 * (attempt + 1))
            except Exception:
                time.sleep(1.5 * (attempt + 1))
        if ok:
            done += 1
        else:
            failed += 1

        if i % 25 == 0 or i == total:
            el = time.time() - t_start
            rate = i / el if el > 0 else 0
            eta = (total - i) / rate if rate > 0 else 0
            print(f"  [{i}/{total}] nieuw {done} · overslaan {skipped} · fout {failed}"
                  f" · {rate:.0f} teg/s · nog ≈ {int(eta // 60)}m{int(eta % 60):02d}s",
                  flush=True)
        if delay and ok:
            time.sleep(delay)

    # manifest schrijven
    manifest = {
        "name": name,
        "source": source,
        "bbox": [round(v, 5) for v in bbox],
        "minZoom": min(zooms),
        "maxZoom": max(zooms),
        "tileCount": done + skipped,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S"),
    }
    with open(manifest_path, "w", encoding="utf-8") as f:
        f.write("/* Automatisch gegenereerd door tools/download_tiles.py */\n")
        f.write("window.OFFLINE_MANIFEST = " + json.dumps(manifest, ensure_ascii=False, indent=2) + ";\n")

    print()
    print(f"Klaar: {done} tegels gedownload, {skipped} bestonden al, {failed} mislukt.")
    print(f"Pad   : {out_dir}")
    print(f"Manifest geschreven: {manifest_path}")
    print("Open daarna index.html en kies Kaartlagen → 'Offline (USB-stick)'.")


def parse_zooms(s):
    if "-" in s:
        a, b = s.split("-", 1)
        return list(range(int(a), int(b) + 1))
    return [int(v) for v in s.split(",")]


def main():
    ap = argparse.ArgumentParser(description="Download kaarttegels voor offline gebruik")
    ap.add_argument("--place", help='plaatsnaam, bv. "Dongen"')
    ap.add_argument("--radius", type=float, default=10, help="straal in km rond --place (standaard 10)")
    ap.add_argument("--bbox", nargs=4, type=float, metavar=("MINLAT", "MINLNG", "MAXLAT", "MAXLNG"),
                    help="rechthoekgebied in graden")
    ap.add_argument("--zooms", default="8-16", help="zoomniveaus, bv. 8-16 (standaard 8-16)")
    ap.add_argument("--source", default="osm", choices=list(SOURCES.keys()), help="tegelbron")
    ap.add_argument("--name", default=None, help="label voor het pakket")
    ap.add_argument("--out", default=OUT_DEFAULT, help="uitvoermap (standaard offline/tiles)")
    ap.add_argument("--delay", type=float, default=None, help="pauze tussen tegels in seconden")
    ap.add_argument("--dry-run", action="store_true", help="alleen berekenen en tonen, niets downloaden")
    args = ap.parse_args()

    zooms = parse_zooms(args.zooms)

    if args.bbox:
        bbox = tuple(args.bbox)
        name = args.name or f"bbox {bbox[0]:.2f},{bbox[1]:.2f}"
    elif args.place:
        lat, lng, disp = geocode_place(args.place)
        bbox = bbox_from_center(lat, lng, args.radius)
        name = args.name or disp.split(",")[0]
        print(f"Gevonden: {disp} ({lat:.5f}, {lng:.5f})")
    else:
        ap.error("Geef --place of --bbox op (zie --help)")

    download_tiles(bbox, zooms, args.source, args.out, name, args.delay, dry_run=args.dry_run)


if __name__ == "__main__":
    main()
