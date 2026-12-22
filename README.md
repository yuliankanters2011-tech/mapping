# 🗺️ Mapping – portable kaartsoftware op een USB-stick

**Mapping** is volledig zelfstandige kaartsoftware die *rechtstreeks vanaf een USB-stick* draait.
Geen installatie, geen beheerdersrechten, geen internet nodig voor de basisfuncties:
kopieer de map naar je stick, dubbelklik `START.bat` (Windows) of `start.sh` (macOS/Linux)
en je werkt in elke computer met een moderne browser (Chrome, Edge, Firefox, Safari).

> Al je gegevens blijven op je eigen computer/stick. Er wordt niets geüpload.

**Nieuw:** dit repo bevat ook **Projectie** – een projection-mapping-tool voor
een projector (zie hieronder), eveneens als zelfstandige `Projectie.exe`.

---

## ✨ Functies

### Kaart & navigatie
- 7 standaard achtergrondkaarten: OpenStreetMap, **BRT achtergrondkaart (PDOK)**,
  **luchtfoto NL (PDOK)**, satelliet (Esri), topografisch met hoogtelijnen, donker en licht
- **Offline tegelpakket van je eigen regio** (zie hieronder) – volledig zonder internet
- Eigen kaartlaag toevoegen (elke XYZ/TMS-tegel-URL, bv. PDOK, MapTiler, eigen server)
- Pan/zoom, schaalbalk, coördinatenraster-overlay, alles-in-beeld, printen/PDF
- Plaats zoeken via OpenStreetMap (internet) – met directe plaatsing van een markering
- Coördinaten invoeren in **DD, DMS of UTM**, inclusief plakken van meerdere coördinaten

### Tekenen & meten
- **Markeringen** met symbool (📍🚩🏥🌲…), kleur, naam en omschrijving
- **Lijnen, vlakken, rechthoeken en cirkels** – slepen om te tekenen
- Objecten **bewerken**: sleep punten, voeg punten toe (klik op tussenpunt), wijzig kleur/dikte/radius
- **Meten**: afstand (met bochten) en oppervlak, live terwijl je tekent, opslaan als object
- Selecteren, dupliceren, verwijderen, ongedaan maken (Ctrl+Z)

### GPS & veldwerk
- **Mijn locatie** – GPS-positie met nauwkeurigheidscirkel
- **GPS-track opnemen** – live afstand, tijd en aantal punten, daarna opslaan als lijn
- Rechtsklik-snelmenu: markering plaatsen, coördinaten kopiëren, zoomen, importeren

### Gegevens
- Importeren (slepen & neerzetten of knop): **GeoJSON, KML, GPX**
- Exporteren: **projectbestand** (.map.json), **GeoJSON** (QGIS), **GPX** (GPS-toestellen),
  **KML** (Google Earth), **afdrukken/PDF**
- Automatisch lokaal bewaren + herstel bij het opnieuw openen
- Objectlijst met filter, statistieken en projectnaam

### Nettigheid
- Sneltoetsen: `V M L P R C T` (gereedschappen), `G` GPS, `O` opnemen, `F` alles in beeld,
  `Enter`/`Esc`/`Backspace` bij tekenen, `Delete` wissen, `?` = hulp
- Coördinaatformat wisselen in de statusbalk (klik op `DD`)
- Hoogte opvragen bij een punt (open-meteo, internet)

---

## 🚀 Snelstart

1. **Kopieer deze hele map** naar je USB-stick (naar keuze in een map `Mapping`).
2. Open `START.bat` (Windows) of `start.sh` (macOS/Linux) – of dubbelklik `index.html`.
3. Kies linksboven een gereedschap en teken op de kaart.
4. Druk op **?** voor hulp en alle sneltoetsen.

> **Tip:** bewaar je werk regelmatig met *Project → Project opslaan op stick*.
> Dan ligt er een `.map.json`-bestand op je stick dat je op elke computer weer opent.

---

## 💻 Windows-exe: `Mapping.exe` (hele app ingebouwd)

`release/Mapping.exe` (~410 KB) is **volledig zelfstandig**: de héle applicatie
(index.html, css, js, Leaflet, manifest) zit als payload íín het bestand.

- **Dubbelklik `Mapping.exe`** – klaar. Geen andere bestanden nodig, geen installatie,
  geen beheerdersrechten. Je kunt het losse exe-bestand naar elke pc of stick kopieëren.
- Bij de **eerste start** pakt de exe zichzelf uit naar
  `%LOCALAPPDATA%\Mapping\app` (enkele honderden KB, direct gebeurd). Bij een
  nieuwere versie wordt dat automatisch bijgewerkt; je eigen gegevens (projecten
  in de browser-opslag) blijven bewaard.
- Mapping opent in een *eigen app-venster* (Edge of Chrome in app-modus, dus geen
  browserbalk); zonder Edge/Chrome opent je standaardbrowser.
- Kaartbronnen (OpenStreetMap, PDOK, satelliet), zoeken en hoogte vragen **internet**;
  tekenen, meten, GPS, import/export en projectopslaan werken ook offline.
- **Offline tegels** horen bij de mapversie (draai daar `tools/download_tiles.py`);
  de losse exe bevat de basis-app zonder gedownloade tegels.

Herbuilden (eenmalig `pip install ziglang`, werkt op Linux/macOS/Windows):

```bash
sh tools/build_win_exe.sh    # 1) compileren  2) app inpakken  3) verifiëren
```

Los te draaien: `python tools/pack_app.py --exe release/Mapping.exe` pakt de huidige
app opnieuw in; `--verify` leest de payload terug en vergelijkt elk bestand met de bron.

### Optioneel: exe mét ingebouwde browser (Electron, ~85 MB)

Wil je een exe die *geen enkele* browser op de doelcomputer nodig heeft (eigen
Chromium-engine ingebouwd)? Dat bouwt met Electron op een computer mét internet:

```bash
npm install            # haalt Electron op
npm run build:win      # → release/Mapping-Portable-1.1.0.exe
```

## 🎬 Projectie – projection mapping met een projector

Naast de kaart-app zit er een **projection-mapping-tool** in dit repo: afbeeldingen
en video's projecteren op een oppervlak (muur, object, podium) met perspectief-correctie.

- **Oppervlakken met hoeken slepen** – sleep de vier hoeken tot de projectie precies
  op je vlak past (corner-pin/keystone, met verstelbare mesh-fijnheid tot 24×24 voor
  sterke vervormingen). **Magnetisch snap** op randen, midden, andere hoeken en een
  10-px-raster (groene stippellijnen; `Alt` = vrij slepen).
- **🧪 Testpatroon** – kalibreerpatroon (kleurbalken, raster, cirkels, kruis) zonder
  enig mediabestand: direct projecteren om de projector uit te lijnen.
- **Afbeeldingen én video's** per oppervlak, met loop, geluid, 90°-draaien, spiegelen
  en `▭ Rechthoek` (hoeken rechtzetten).
- **Zoomen en pannen** in het bewerkvenster: muiswiel zoomt rond de muis, `Shift`+sleep
  of middelste muisknop pant, `⊕ Inpakken`/`Ctrl+0` reset naar 100%.
- **Mediapreview** in het eigenschappenpaneel: thumbnail van de afbeelding of het
  actuele videoframe, met afmetingen, duur en speel-status.
- **Vier vormen** per oppervlak (Vormtype in de eigenschappen): **vierhoek** (echte
  perspectief-homografie), **driehoek** (het beeld vult de driehoek volledig),
  **veelhoek** met 4–8 punten — *dubbelklik op een rand voegt een punt toe,
  Backspace verwijdert het actieve punt* — en **cirkel** (middelpunt + straal slepen).
  De vormwissel behoudt je positionering en `▭ Rechthoek` reset per vorm.
- **Ongedaan maken** (`Ctrl+Z`, tot 40 stappen) voor hoekslepen en wijzigingen.
- **🖥 Schermkeuze** – knop in de toolbar toont je monitoren (Window-management-API)
  en verplaatst het output-venster naar het gekozen scherm; ook "gewoon venster"
  en "huidig scherm vullen" als optie. Na het plaatsen klikt een knopje in het
  output-venster naar volledig scherm op dát scherm (browsers eisen een klik daar).
- **Twee vensters** met betrouwbare synchronisatie via drie kanalen (directe
  postMessage mét media-Blobs, BroadcastChannel, localStorage): bewerken op je
  laptopscherm, het **output-venster** op je tweede scherm/projector (`F` = volledig
  scherm, `Spacie` = beeld zwart, muispijl verdwijnt vanzelf). Het output-venster
  toont een verbindingsstatus en duidelijke meldingen (ipv. een doodzwart beeld)
  zodra media niet wil laden of het bewerkvenster weg is.
- Meerdere oppervlakken met zichtbaarheid, opacity en composiet (normaal/screen/
  additief/vermenigvuldig) voor overlappende projecties.
- Resolutie 720p t/m 4K én staand; achtergrond zwart/raster/schaakbord.
- Projecten opslaan als `.projectie.json` (Ctrl+S), automatisch herstel in de browser,
  slepen & loslaten van bestanden.
- Sneltoetsen: `N` nieuw · `I` afbeelding · `V` video · `P` testpatroon · `O` output ·
  `Ctrl+Z` ongedaan · `Ctrl+0` inpakken · `Del` · `Ctrl+D` · `Ctrl+S` · `Tab` ·
  pijltjes (hoek verplaatsen, `Shift` = ×10) · muiswiel zoom · `Spacie` beeld zwart.

```bash
# Projectie.exe bouwen (Python3 + `pip install ziglang` + node):
PYTHON=python3 sh tools/build_projectie.sh     # → release/Projectie.exe (~156 KB)
```

De exe werkt exact zoals `Mapping.exe`: de hele app zit ingebouwd, eerste start
pakt uit naar `%LOCALAPPDATA%\Projectie`, daarna dubbelklikken en gaan.

---

## 📴 Offline kaarten (één keer instellen, daarna overal zonder internet)

De standaardkaarten hebben internet nodig. Met het meegeleverde script download je een
regio tegels naar je stick:

```bash
# Nederlandse achtergrondkaart, 15 km rond Dongen, zoom 8-16 (≈ 100-400 MB)
python tools/download_tiles.py --place "Dongen" --radius 15 --zooms 8-16

# Of een rechthoekgebied opgeven
python tools/download_tiles.py --bbox 51.58 4.89 51.67 4.98 --zooms 8-16

# Luchtfoto/satelliet in plaats van stratenkaart
python tools/download_tiles.py --place "Dongen" --radius 10 --zooms 8-17 --source luchtfoto

# Alleen uitrekenen wat er zou worden gedownload (niets doen)
python tools/download_tiles.py --place "Dongen" --radius 15 --zooms 8-16 --dry-run
```

- Bronnen: `osm`, `brt` (Nederland), `luchtfoto` (Nederland), `satelliet`
- Er is maar één keer Python + internet nodig; daarna staat alles op de stick.
- Na het draaien verschijnt **Kaartlagen → 💾 Offline (USB-stick)** automatisch in de app
  (het script schrijft `offline/manifest.js`).
- Te groot geworden regio? Verwijder de map `offline/tiles` en draai het script opnieuw
  met lagere zoomlevels.

---

## 📁 Structuur

```
Mapping/
├── index.html              ← open dit (of START.bat / start.sh / Mapping.exe)
├── release/Mapping.exe     ← Windows-exe mét de hele app erin (dubbelklikken)
├── release/Projectie.exe   ← projection-mapping-exe (dubbelklikken)
├── projection/             ← projection-mapping-app (index + output + js)
├── START.bat               ← start op Windows (via browser)
├── start.sh                ← start op macOS/Linux
├── css/app.css             ← opmaak
├── js/                     ← de applicatie (losse modules, geen build nodig)
├── vendor/leaflet/         ← kaartbibliotheek (vendord, werkt offline)
├── electron/               ← desktop-config (icoon, main.js, versie-info)
├── offline/
│   ├── manifest.js         ← wordt geschreven door de tegel-downloader
│   └── tiles/              ← gedownloade tegels (niet in git)
├── tools/
│   ├── download_tiles.py   ← offline tegels maken
│   ├── build_win_exe.sh    ← Mapping.exe opnieuw bouwen (compile + pack + verify)
│   ├── build_projectie.sh  ← Projectie.exe opnieuw bouwen
│   ├── pack_app.py         ← steekt de hele app in de exe (payload, --src voor Projectie)
│   └── win32/              ← launcher.c + urlbuild.c (broncode van de exe's)
└── tests/                  ← unit.js + boot.js (kaart), proj.js (warp), url_test.c (exe)
```

---

## 🔧 Techniek

- **Geen build, geen framework, geen installatie.** Gewoon HTML/CSS/JavaScript met
  [Leaflet](https://leafletjs.com/) (BSD-2-Clause) lokaal in `vendor/`.
- Werkt via `file://` (dubbelklik) én via een webserver; alle bestandsinvoer gaat via
  bestandskiezers/slepen-neerzetten, dus geen server nodig.
- Import/export volgt GeoJSON, KML (OGC) en GPX 1.1.
- Tests: `npm install && npm test` (unit-tests voor wiskunde/import, een volledige
  boot-test van de kaart-app in jsdom, plus de projection-warp-wiskunde). De exe-builds
  draaien vóór elke build ook hun eigen C-tests (`tests/url_test.c`).

## ⚠️ Kanten & aandacht

- Zoeken, satellietkaarten, hoogte en standaardkaarten vragen **internet**; offline tegels,
  GPS, tekenen en je eigen gegevens werken altijd.
- Sommige browsers staan GPS alleen toe op `https://` of lokaal bestand – beide werkt hier;
  sta locatie toe bij de eerste vraag.
- OpenStreetMap-verkeer: gebruik bij grootschalig downloaden een redelijke pauze
  (`--delay`) en bekijk het [gebruiksbeleid](https://operations.osmfoundation.org/policies/tiles/).
- Bewaar de stick veilig: je projectbestanden bevatten mogelijk gevoelige locaties.

## 📄 Licentie

MIT – vrij te gebruiken, kopiëren en aan te passen. Leaflet valt onder BSD-2-Clause.
Kaartbronnen vallen onder hun eigen voorwaarden (zie de bronvermelding in de kaart).
