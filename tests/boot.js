/* ============================================================
   tests/boot.js – laadt index.html in jsdom en controleert of
   de app foutloos start en kernfuncties werken.
   Draai met: node tests/boot.js
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { JSDOM, ResourceLoader, VirtualConsole } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const BASE = 'https://mapping.test/';

/* Laadt lokale bronnen vanaf schijf; externe URL's (tegels, APIs) negeren. */
class LocalLoader extends ResourceLoader {
  fetch(url, options) {
    let u;
    try { u = new URL(url); } catch (e) { return null; }
    if (u.origin !== BASE.replace(/\/$/, '')) return null; // geen netwerk
    const file = path.join(ROOT, decodeURIComponent(u.pathname));
    if (!file.startsWith(ROOT)) return null;
    return fs.promises.readFile(file).catch(() => null);
  }
}

const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => {
  const msg = String(e.message || e);
  // geluids-/layoutdingen die voor ons niet relevant zijn negeren
  if (/Could not load|css/i.test(msg) && !/SyntaxError/i.test(msg)) return;
  errors.push('jsdomError: ' + msg + (e.stack ? '\n' + e.stack.split('\n').slice(0, 4).join('\n') : ''));
});
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));
vc.on('warn', (...a) => {
  const s = a.join(' ');
  if (/Error: Not implemented/i.test(s)) return; // canvas/getContext in jsdom
  errors.push('console.warn: ' + s);
});

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const dom = new JSDOM(html, {
  url: BASE,
  runScripts: 'dangerously',
  resources: new LocalLoader(),
  pretendToBeVisual: true,
  virtualConsole: vc,
  beforeParse(window) {
    // Layout-stubs: jsdom rekent geen layout, Leaflet heeft maten nodig
    const sizeStub = (proto, prop, val) => {
      try {
        Object.defineProperty(proto, prop, { configurable: true, get: () => val });
      } catch (e) {}
    };
    sizeStub(window.HTMLElement.prototype, 'clientWidth', 1024);
    sizeStub(window.HTMLElement.prototype, 'clientHeight', 768);
    sizeStub(window.HTMLElement.prototype, 'offsetWidth', 1024);
    sizeStub(window.HTMLElement.prototype, 'offsetHeight', 768);
    sizeStub(window.Element.prototype, 'scrollWidth', 1024);
    sizeStub(window.Element.prototype, 'scrollHeight', 768);
    window.HTMLElement.prototype.getBoundingClientRect = function () {
      return { x: 0, y: 0, top: 0, left: 0, right: 1024, bottom: 768, width: 1024, height: 768, toJSON() {} };
    };
    // geen canvas in jsdom → stille null i.p.v. "not implemented"-meldingen
    window.HTMLCanvasElement.prototype.getContext = function () { return null; };
    window.scrollTo = function () {};
    // jsdom mist SVG-metingen die Leaflet voor de renderer-detectie gebruikt
    if (window.SVGSVGElement && !window.SVGSVGElement.prototype.createSVGRect) {
      window.SVGSVGElement.prototype.createSVGRect = function () {
        return { x: 0, y: 0, width: 0, height: 0 };
      };
    }
  }
});

const win = dom.window;

function fail(msg) {
  console.error('  ✗ ' + msg);
  process.exitCode = 1;
}
function ok(msg) {
  console.log('  ✓ ' + msg);
}

win.addEventListener('load', () => {
  setTimeout(runTests, 300);
});

function runTests() {
  console.log('boot.js – app starten in jsdom');

  /* --- fouten bij het starten --- */
  if (errors.length) {
    errors.slice(0, 10).forEach(e => fail('fout bij starten: ' + e));
  } else {
    ok('index.html laadt zonder fouten');
  }

  const w = win;
  try {
    /* --- kernobjecten --- */
    assert.ok(w.App, 'App ontbreekt');
    assert.ok(w.L, 'Leaflet ontbreekt');
    assert.ok(w.App.map, 'kaart niet aangemaakt');
    assert.ok(w.Draw && w.Render && w.UI && w.Files && w.GPS && w.Search && w.Measure && w.Basemaps,
      'module ontbreekt');
    ok('alle modules geladen en kaart geïnitialiseerd');

    /* --- basisinstellingen --- */
    assert.strictEqual(w.Basemaps.current.id, 'osm', 'standaardkaart is niet osm');
    ok('achtergrondkaart actief: ' + w.Basemaps.current.name);
    assert.ok(w.document.getElementById('st-zoom').textContent.includes('13'), 'zoomweergave');
    ok('statusbalk gevuld: ' + w.document.getElementById('st-zoom').textContent);

    /* --- object toevoegen → wordt automatisch getekend --- */
    const f1 = w.App.addFeature({ kind: 'point', point: [51.6261, 4.9359], name: 'Testpunt' });
    assert.strictEqual(w.App.features.length, 1);
    assert.ok(w.Render.layers.has(f1.id), 'geen leaflet-laag voor punt');
    w.UI.renderList();
    assert.strictEqual(w.document.querySelectorAll('#feature-list .fl-item').length, 1, 'lijst toont geen item');
    ok('markering toevoegen + objectlijst werkt');

    /* --- lijn tekenen via de teken-gereedschappen --- */
    w.Draw.setTool('line');
    assert.strictEqual(w.App.tool, 'line');
    w.Draw._onClick({ lat: 51.63, lng: 4.94 });
    w.Draw._onClick({ lat: 51.635, lng: 4.945 });
    w.Draw._onClick({ lat: 51.64, lng: 4.942 });
    w.Draw.finish();
    assert.strictEqual(w.App.tool, 'select', 'gereedschap keert niet terug naar selecteren');
    const line = w.App.features.find(f => f.kind === 'line');
    assert.ok(line, 'lijn niet aangemaakt');
    assert.strictEqual(line.latlngs.length, 3);
    ok('lijn tekenen (3 klikken + afronden) werkt');

    /* --- selectie + eigenschappenpaneel --- */
    w.App.select(line.id);
    assert.strictEqual(w.App.selectedId, line.id);
    assert.strictEqual(w.document.getElementById('properties').hidden, false, 'eigenschappenpaneel verborgen');
    assert.strictEqual(w.document.getElementById('props-name').value, line.name);
    ok('selectie toont eigenschappenpaneel');

    /* --- naam wijzigen via het paneel --- */
    const nameInput = w.document.getElementById('props-name');
    nameInput.value = 'Mijn route';
    nameInput.dispatchEvent(new w.Event('input', { bubbles: true }));
    assert.strictEqual(w.App.getFeature(line.id).name, 'Mijn route');
    ok('naam wijzigen werkt');

    /* --- cirkel + rechthoek --- */
    w.Draw.setTool('circle');
    w.Draw._onDown({ latlng: { lat: 51.62, lng: 4.93 }, originalEvent: { button: 0 } });
    w.Draw._onUp({ lat: 51.625, lng: 4.935 });
    const circle = w.App.features.find(f => f.kind === 'circle');
    assert.ok(circle, 'cirkel niet aangemaakt');
    assert.ok(circle.radius > 100, 'cirkelradius te klein: ' + circle.radius);

    w.Draw.setTool('rect');
    w.Draw._onDown({ latlng: { lat: 51.62, lng: 4.93 }, originalEvent: { button: 0 } });
    w.Draw._onUp({ lat: 51.63, lng: 4.95 });
    const rect = w.App.features.find(f => f.kind === 'rect');
    assert.ok(rect, 'rechthoek niet aangemaakt');
    ok('cirkel en rechthoek tekenen (slepen) werkt');

    /* --- meten --- */
    w.Draw.setTool('measure');
    w.Draw._onClick({ lat: 51.63, lng: 4.94 });
    w.Draw._onClick({ lat: 51.64, lng: 4.95 });
    w.Draw.finish();
    const val = w.document.getElementById('measure-value').textContent;
    assert.ok(/km|meter| m/.test(val), 'meetwaarde onleesbaar: ' + val);
    assert.strictEqual(w.document.getElementById('measure-badge').hidden, false);
    w.Measure.save();
    assert.ok(w.App.features.some(f => f.kind === 'line' && /Meting/.test(f.name)), 'meting niet opgeslagen');
    w.Draw.setTool('select');
    ok('meten van afstand + opslaan werkt (' + val.trim().split('\n')[0] + ')');

    /* --- undo --- */
    const before = w.App.features.length;
    w.App.undo();
    assert.ok(w.App.features.length < before, 'undo verwijderde niets');
    w.App.undo();
    ok('ongedaan maken (Ctrl+Z) werkt');

    /* --- exports --- */
    const gj = JSON.parse(w.GeoIO.toGeoJSONString(w.App.features));
    assert.strictEqual(gj.type, 'FeatureCollection');
    assert.ok(gj.features.length >= 1);
    assert.ok(w.GeoIO.toKML(w.App.features, 't').includes('<Placemark>'));
    assert.ok(w.GeoIO.toGPX(w.App.features, 't').includes('<gpx'));
    ok('GeoJSON/KML/GPX-export vanuit de app werkt');

    /* --- import --- */
    const importBefore = w.App.features.length;
    const gjIn = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { name: 'Geïmporteerd' }, geometry: { type: 'Point', coordinates: [4.94, 51.63] } },
        { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[4.9, 51.6], [4.95, 51.62]] } }
      ]
    });
    w.Files.importText(gjIn, 'test.geojson');
    assert.strictEqual(w.App.features.length, importBefore + 2, 'import voegde niet toe');
    ok('GeoJSON-import werkt');

    /* --- project opslaan/herstellen in localStorage --- */
    const saved = w.App.saveProject({ toStorage: true });
    assert.ok(saved && saved.features.length === w.App.features.length, 'project niet opgeslagen');
    const name = w.App.project.name;
    w.App.features = [];
    w.Render.clear();
    w.App.emit('features-restored');
    const restored = w.App.loadStored();
    assert.ok(restored, 'opgeslagen project niet hersteld');
    assert.strictEqual(w.App.project.name, name);
    assert.ok(w.App.features.length === saved.features.length, 'aantal objecten na herstel klopt niet');
    w.Render.rebuildAll();
    ok('automatisch opslaan + herstel uit localStorage werkt (' + w.App.features.length + ' objecten)');

    /* --- dialoogvensters --- */
    w.UI.helpDialog();
    assert.strictEqual(w.document.getElementById('modal-root').hidden, false);
    assert.ok(w.document.getElementById('modal-title').textContent.includes('sneltoetsen'));
    assert.ok(w.document.getElementById('modal-body').textContent.includes('Ctrl+Z'));
    w.Util.closeModal();
    assert.strictEqual(w.document.getElementById('modal-root').hidden, true);
    w.UI.coordsDialog();
    assert.strictEqual(w.document.getElementById('modal-root').hidden, false);
    w.Util.closeModal();
    w.UI.settingsDialog();
    assert.strictEqual(w.document.getElementById('modal-root').hidden, false);
    w.Util.closeModal();
    ok('help-, coördinaat- en instellingendialoog openen/sluiten');

    /* --- sneltoetsen --- */
    const key = (k, opts) => w.document.dispatchEvent(new w.KeyboardEvent('keydown',
      Object.assign({ key: k, bubbles: true, cancelable: true }, opts || {})));
    key('l'); assert.strictEqual(w.App.tool, 'line', 'sneltoets L');
    key('Escape'); assert.strictEqual(w.App.tool, 'select', 'Escape annuleert');
    key('m'); assert.strictEqual(w.App.tool, 'point', 'sneltoets M');
    key('Escape');
    ok('sneltoetsen V/L/M/Escape');

    /* --- kaartlagen --- */
    w.Basemaps.setBase('donker');
    assert.strictEqual(w.Basemaps.current.id, 'donker');
    w.Basemaps.setBase('osm');
    ok('achtergrondkaart wisselen werkt');

    /* --- coördinaatconversie in de UI --- */
    w.UI.setCoords({ lat: 51.6261, lng: 4.9359 });
    const coordTxt = w.document.getElementById('st-coords').textContent;
    assert.ok(coordTxt.includes('51.62'), 'coördinaatbalk: ' + coordTxt);
    w.App.setSetting('coordFormat', 'dms');
    w.UI.setCoords({ lat: 51.6261, lng: 4.9359 });
    assert.ok(w.document.getElementById('st-coords').textContent.includes('°'), 'DMS in statusbalk');
    w.App.setSetting('coordFormat', 'dd');
    ok('coördinaatweergave in statusbalk (DD + DMS)');

    /* --- tellers --- */
    w.UI.renderStats();
    const stats = w.document.getElementById('project-stats').textContent;
    assert.ok(/\d/.test(stats), 'statistieken leeg');
    ok('projectstatistieken: ' + stats.replace(/\s+/g, ' ').trim().slice(0, 80));

  } catch (e) {
    fail('assertie mislukt: ' + e.message);
    if (e.stack) console.error(e.stack.split('\n').slice(0, 6).join('\n'));
  }

  /* --- achtergrondfouten na de testrun --- */
  const late = errors.filter(e => !/Not implemented/i.test(e));
  if (late.length) {
    late.slice(0, 8).forEach(e => fail('fout tijdens testen: ' + e));
  }

  console.log('');
  if (process.exitCode) {
    console.error('Boot-test MISLUKT');
  } else {
    console.log('Boot-test geslaagd ✓');
  }
  win.close();
  process.exit(process.exitCode || 0);
}

/* Timeout-val */
setTimeout(() => {
  fail('timeout: load-event kwam nooit');
  if (errors.length) errors.slice(0, 5).forEach(e => console.error('  ' + e));
  process.exit(1);
}, 25000);
