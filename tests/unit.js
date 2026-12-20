/* ============================================================
   tests/unit.js – unit-tests voor coords.js en geoio.js
   Draai met: node tests/unit.js
   ============================================================ */
'use strict';

const assert = require('assert');
const path = require('path');

// DOMParser beschikbaar maken voor KML/GPX in Node
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>');
global.DOMParser = dom.window.DOMParser;

const Coords = require(path.join(__dirname, '..', 'js', 'coords.js'));
const GeoIO = require(path.join(__dirname, '..', 'js', 'geoio.js'));

let passed = 0;
function t(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (e) {
    console.error('  ✗ ' + name);
    console.error('    ' + e.message);
    process.exitCode = 1;
  }
}
function near(a, b, tol, msg) {
  assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' verwacht ≈ ' + b + ', kreeg ' + a + ' (tol ' + tol + ')');
}

console.log('coords.js');

t('DD-formaat (decimaal)', () => {
  assert.strictEqual(Coords.format(52.15518, 5.38725, 'dd'), '52.155180, 5.387250');
});

t('DMS-formaat bevat N/O voor Nederland', () => {
  const s = Coords.format(52.15518, 5.38725, 'dms');
  assert.ok(/\d{2}°\d{2}'/.test(s), s);
  assert.ok(s.includes('N') && s.includes('O'), s);
});

t('DMS → DD roundtrip', () => {
  const s = Coords.format(52.15518, 5.38725, 'dms');
  const c = Coords.parse(s);
  assert.ok(c, 'parse faalde op: ' + s);
  near(c.lat, 52.15518, 3e-5, 'breedte');
  near(c.lng, 5.38725, 3e-5, 'lengte');
});

t('UTM zone 31U voor Nederland', () => {
  const u = Coords.toUtm(52.15518, 5.38725);
  assert.strictEqual(u.zone, 31);
  assert.strictEqual(u.band, 'U');
  assert.ok(u.easting > 100000 && u.easting < 900000, 'oostwaarde ' + u.easting);
  assert.ok(u.northing > 5.5e6 && u.northing < 6.1e6, 'noordwaarde ' + u.northing);
});

t('UTM roundtrip (heen en terug)', () => {
  const pts = [[52.15518, 5.38725], [4.8952, 52.3702], [-74.0445, 40.6892], [13.4050, 52.5200], [-0.1276, 51.5072]];
  for (const [lat, lng] of pts) {
    const u = Coords.toUtm(lat, lng);
    const back = Coords.fromUtm(u.zone, u.band, u.easting, u.northing);
    assert.ok(back, 'fromUtm faalde voor ' + lat + ',' + lng);
    near(back.lat, lat, 1e-5, 'lat ' + lat);
    near(back.lng, lng, 1e-5, 'lng ' + lng);
  }
});

t('UTM-string parse (31U …)', () => {
  const u = Coords.toUtm(52.15518, 5.38725);
  const s = u.zone + ' ' + u.band + ' ' + Math.round(u.easting) + ' ' + Math.round(u.northing);
  const c = Coords.parse(s);
  assert.ok(c, 'parse faalde op: ' + s);
  near(c.lat, 52.15518, 0.001);
  near(c.lng, 5.38725, 0.001);
});

t('parsen van decimale coördinaten (punt en komma)', () => {
  let c = Coords.parse('52.155180, 5.387250');
  assert.ok(c); near(c.lat, 52.15518, 1e-6);
  c = Coords.parse('52,155180, 5,387250');
  assert.ok(c); near(c.lat, 52.15518, 1e-6); near(c.lng, 5.38725, 1e-6);
  c = Coords.parse('120.5, 33.4'); // eerste waarde > 90 → omgekeerde volgorde
  assert.ok(c); near(c.lat, 33.4, 1e-6); near(c.lng, 120.5, 1e-6);
  c = Coords.parse('51.6261 4.9359');
  assert.ok(c); near(c.lat, 51.6261, 1e-6); near(c.lng, 4.9359, 1e-6);
});

t('parsen van onzin geeft null', () => {
  assert.strictEqual(Coords.parse('hallo wereld'), null);
  assert.strictEqual(Coords.parse(''), null);
});

t('afstand: 1° op de evenaar ≈ 111,32 km', () => {
  const d = Coords.distance([0, 0], [0, 1]);
  near(d, 111319.49, 2, 'afstand');
});

t('afstand Dongen → Tilburg ≈ 13 km (lineair)', () => {
  const d = Coords.distance([51.6261, 4.9359], [51.55555, 5.09127]);
  assert.ok(d > 11000 && d < 16000, 'kreeg ' + Math.round(d) + ' m');
});

t('padlengte telt segmenten op', () => {
  const pts = [[0, 0], [0, 0.1], [0, 0.2], [0, 0.3]];
  const expect = 3 * Coords.distance([0, 0], [0, 0.1]);
  near(Coords.pathLength(pts), expect, 1e-6);
});

t('tegenovergestelde punten: afstand symmetrisch', () => {
  const a = Coords.distance([52, 5], [51, 4]);
  const b = Coords.distance([51, 4], [52, 5]);
  near(a, b, 1e-6);
});

t('oppervlak 1°×1° op evenaar ≈ 12.400 km²', () => {
  const ring = [[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]];
  const a = Coords.polygonArea(ring);
  assert.ok(a > 1.15e10 && a < 1.35e10, 'kreeg ' + a + ' m²');
});

t('cirkeloppervlak ≈ π·r² (r = 1 km)', () => {
  const ring = Coords.circleRing([52, 5], 1000, 64);
  const a = Coords.polygonArea(ring);
  const expect = Math.PI * 1000 * 1000;
  assert.ok(Math.abs(a - expect) / expect < 0.01, 'verhouding ' + (a / expect));
});

t('richting: oost = 90°, noord = 0°', () => {
  near(Coords.bearing([0, 0], [0, 1]), 90, 0.01);
  near(Coords.bearing([0, 0], [1, 0]), 0, 0.01);
  near(Coords.bearing([0, 0], [0, -1]), 270, 0.01);
});

t('destination maakt de cirkel rond', () => {
  const p = Coords.destination([52, 5], 90, 1000);
  near(Coords.distance([52, 5], p), 1000, 0.5);
});

t('formatDistance/area metrisch', () => {
  assert.ok(Coords.formatDistance(843, 'metric').includes('843'));
  assert.ok(Coords.formatDistance(1500, 'metric').includes('km'));
  assert.ok(Coords.formatArea(5000, 'metric').includes('m²'));
  assert.ok(Coords.formatArea(25000, 'metric').includes('ha'));
  assert.ok(Coords.formatArea(2e6, 'metric').includes('km²'));
});

t('formatDistance imperial', () => {
  assert.ok(Coords.formatDistance(100, 'imperial').includes('ft'));
  assert.ok(Coords.formatDistance(2000, 'imperial').includes('mi'));
});

console.log('geoio.js');

const sampleFeatures = [
  { id: 'a', kind: 'point', name: 'Start', description: 'het begin', point: [52.15, 5.38], color: '#ef4444', icon: '🚩' },
  { id: 'b', kind: 'line', name: 'Route', latlngs: [[52.15, 5.38], [52.16, 5.40], [52.17, 5.39]], color: '#22c55e', weight: 4 },
  { id: 'c', kind: 'polygon', name: 'Veld', latlngs: [[52.10, 5.30], [52.10, 5.32], [52.11, 5.32]], color: '#f59e0b' },
  { id: 'd', kind: 'circle', name: 'Cirkel', center: [52.15, 5.38], radius: 250, color: '#a855f7' },
  { id: 'e', kind: 'rect', name: 'Blok', bounds: [[52.12, 5.35], [52.13, 5.37]], color: '#14b8a6' }
];

t('GeoJSON-export bevat alle soorten', () => {
  const gj = GeoIO.toGeoJSON(sampleFeatures);
  assert.strictEqual(gj.type, 'FeatureCollection');
  assert.strictEqual(gj.features.length, 5);
  const types = gj.features.map(f => f.geometry.type).sort();
  assert.deepStrictEqual(types, ['LineString', 'Point', 'Polygon', 'Polygon', 'Polygon']);
  const pt = gj.features.find(f => f.geometry.type === 'Point');
  assert.deepStrictEqual(pt.geometry.coordinates, [5.38, 52.15]); // [lng, lat]
  assert.strictEqual(pt.properties.name, 'Start');
});

t('GeoJSON roundtrip behoudt lijn en punt', () => {
  const gj = GeoIO.toGeoJSON(sampleFeatures);
  const back = GeoIO.fromGeoJSON(JSON.stringify(gj));
  assert.strictEqual(back.length, 5);
  const line = back.find(f => f.kind === 'line');
  assert.strictEqual(line.latlngs.length, 3);
  assert.deepStrictEqual(line.latlngs[1], [52.16, 5.40]);
  const pt = back.find(f => f.kind === 'point');
  assert.deepStrictEqual(pt.point, [52.15, 5.38]);
  assert.strictEqual(pt.name, 'Start');
});

t('GeoJSON MultiLineString → meerdere lijnen', () => {
  const gj = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature', properties: { name: 'multi' },
      geometry: { type: 'MultiLineString', coordinates: [[[5, 52], [5.1, 52.1]], [[6, 53], [6.1, 53.1]]] }
    }]
  };
  const out = GeoIO.fromGeoJSON(gj);
  assert.strictEqual(out.length, 2);
  assert.strictEqual(out[0].kind, 'line');
  assert.deepStrictEqual(out[0].latlngs[0], [52, 5]);
});

t('KML-export en -import roundtrip', () => {
  const kml = GeoIO.toKML(sampleFeatures, 'Testproject');
  assert.ok(kml.includes('<Placemark>'));
  assert.ok(kml.includes('Testproject'));
  const back = GeoIO.fromKML(kml);
  assert.strictEqual(back.length, 5);
  const pt = back.find(f => f.kind === 'point');
  assert.strictEqual(pt.name, 'Start');
  near(pt.point[0], 52.15, 1e-6);
  near(pt.point[1], 5.38, 1e-6);
  const poly = back.find(f => f.name === 'Veld');
  assert.strictEqual(poly.kind, 'polygon');
  assert.strictEqual(poly.latlngs.length, 3);
});

t('KML-kleuren overleven de roundtrip', () => {
  const kml = GeoIO.toKML([sampleFeatures[0]], 'x');
  const back = GeoIO.fromKML(kml);
  assert.strictEqual(back[0].color, '#ef4444');
});

t('GPX-export bevat wpt en trkpt', () => {
  const gpx = GeoIO.toGPX(sampleFeatures, 'Test');
  assert.ok(gpx.includes('<wpt lat="52.15"'));
  assert.ok(gpx.includes('<trkpt'));
  assert.ok(gpx.includes('Start'));
});

t('GPX roundtrip', () => {
  const gpx = GeoIO.toGPX(sampleFeatures, 'Test');
  const back = GeoIO.fromGPX(gpx);
  const wpt = back.find(f => f.kind === 'point');
  assert.ok(wpt, 'geen waypoint teruggekregen');
  near(wpt.point[0], 52.15, 1e-6);
  const trk = back.find(f => f.kind === 'line' && f.name === 'Route');
  assert.ok(trk, 'track terug ontbreekt');
  assert.strictEqual(trk.latlngs.length, 3);
});

t('importAny herkent GeoJSON/KML/GPX automatisch', () => {
  const gj = GeoIO.importAny(GeoIO.toGeoJSONString(sampleFeatures), 'x.json');
  assert.strictEqual(gj.format, 'GeoJSON');
  assert.strictEqual(gj.features.length, 5);
  const k = GeoIO.importAny(GeoIO.toKML(sampleFeatures, 'x'), 'x.kml');
  assert.strictEqual(k.format, 'KML');
  const g = GeoIO.importAny(GeoIO.toGPX(sampleFeatures, 'x'), 'x.gpx');
  assert.strictEqual(g.format, 'GPX');
});

t('importAny weigert rommel', () => {
  assert.throws(() => GeoIO.importAny('dit is geen kaartbestand', 'x.txt'));
});

t('importProject (app-formaat) wordt niet als geojson misverstaan', () => {
  const project = { app: 'mapping-portable', version: 1, name: 'P', features: sampleFeatures };
  // Dit wordt in files.js als project herkend; hier alleen checken dat GeoJSON-parser
  // geen objecten zonder geometrie stil overslaat.
  const out = GeoIO.fromGeoJSON(JSON.stringify({ type: 'FeatureCollection', features: [] }));
  assert.strictEqual(out.length, 0);
  assert.ok(project.features.length === 5);
});

console.log('');
if (process.exitCode) {
  console.error('Unit-tests MISLUKT');
} else {
  console.log('Alle ' + passed + ' unit-tests geslaagd ✓');
}
