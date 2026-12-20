/* ============================================================
   basemaps.js – achtergrondkaarten, offline tegels, eigen lagen
   ============================================================ */
(function () {
'use strict';

const U = window.Util;

const CUSTOM_KEY = 'mapping.customlayers.v1';

/* Standaard kaartbronnen (alleen nodig als er internet is) */
const BASE_DEFS = [
  {
    id: 'osm', name: 'OpenStreetMap', sub: 'Stratenkaart · gratis',
    emoji: '🛣️',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> bijdragers'
  },
  {
    id: 'brt', name: 'BRT achtergrondkaart', sub: 'Nederland · Kadaster/PDOK',
    emoji: '🇳🇱',
    url: 'https://service.pdok.nl/brt/achtergrondkaart/wmts/v2_0/standaard/EPSG:3857/{z}/{x}/{y}.png',
    minZoom: 6, maxZoom: 19,
    attribution: '© <a href="https://www.kadaster.nl">Kadaster</a> | <a href="https://www.verbeterdekaart.nl">Verbeterde Kaart</a>'
  },
  {
    id: 'luchtfoto', name: 'Luchtfoto NL', sub: 'Actuele orthofoto · PDOK',
    emoji: '🛰️',
    url: 'https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0/Actueel_ortho25/EPSG:3857/{z}/{x}/{y}.jpeg',
    minZoom: 6, maxZoom: 19,
    attribution: '© <a href="https://www.pdok.nl">PDOK</a> | Hexagon/Bluesky'
  },
  {
    id: 'satellite', name: 'Satelliet', sub: 'Esri World Imagery',
    emoji: '🌎',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    maxZoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics'
  },
  {
    id: 'topo', name: 'Topografisch', sub: 'OpenTopoMap · hoogtelijnen',
    emoji: '⛰️',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    subdomains: 'abc', maxZoom: 17,
    attribution: '© <a href="https://opentopomap.org">OpenTopMap</a> · © OpenStreetMap, SRTM'
  },
  {
    id: 'donker', name: 'Donker', sub: 'CartoDB Positron Dark',
    emoji: '🌙',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    subdomains: 'abcd', maxZoom: 20,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · © <a href="https://carto.com/attributions">CARTO</a>'
  },
  {
    id: 'licht', name: 'Licht', sub: 'CartoDB Positron',
    emoji: '📄',
    url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
    subdomains: 'abcd', maxZoom: 20,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · © <a href="https://carto.com/attributions">CARTO</a>'
  }
];

const Basemaps = {
  layers: {},        // id → L.tileLayer
  defs: [],          // alle definities (standaard + eigen + offline)
  current: null,
  map: null,
  _tileErrors: 0,
  _errToastShown: false
};

Basemaps.init = function (map) {
  this.map = map;
  this.defs = BASE_DEFS.slice();

  // Offline-kaarten van de USB-stick (indien aanwezig)
  const man = window.OFFLINE_MANIFEST;
  if (man && man.tileCount > 0) {
    this.defs.push({
      id: 'offline',
      name: 'Offline (USB-stick)',
      sub: man.name || ('regio · z' + man.minZoom + '-' + man.maxZoom + ' · ' + man.tileCount + ' tegels'),
      emoji: '💾',
      url: 'offline/tiles/{z}/{x}/{y}.png',
      maxZoom: man.maxZoom || 18,
      minZoom: man.minZoom || 0,
      offline: true,
      attribution: 'Offline tegelpakket op deze stick'
    });
  }

  // Eigen lagen uit localStorage
  this.loadCustom().forEach(d => this.defs.push(d));

  for (const d of this.defs) this._createLayer(d);
};

Basemaps._createLayer = function (d) {
  const layer = L.tileLayer(d.url, {
    attribution: d.attribution || '',
    maxZoom: d.maxZoom || 19,
    minZoom: d.minZoom || 0,
    subdomains: d.subdomains || '',
    maxNativeZoom: d.maxNativeZoom || d.maxZoom || 19,
    crossOrigin: true,
    className: d.offline ? 'offline-tiles' : ''
  });
  layer.on('tileerror', () => this._onTileError(d));
  layer.on('tileload', () => { this._tileErrors = 0; });
  this.layers[d.id] = layer;
  return layer;
};

Basemaps._onTileError = function (d) {
  this._tileErrors++;
  if (this.current && this.current.id === d.id && this._tileErrors === 4 && !this._errToastShown) {
    this._errToastShown = true;
    if (d.offline) {
      window.Util.toast('Offline tegels niet gevonden. Draai tools/download_tiles.py om ze te maken.', 'err', 7000);
    } else if (navigator.onLine === false) {
      window.Util.toast('Geen internetverbinding – schakel over naar "Offline (USB-stick)"', 'warn', 6000);
    } else {
      window.Util.toast('Kaartbron "' + d.name + '" reageert niet (nu even online?)', 'warn');
    }
    setTimeout(() => { this._errToastShown = false; }, 20000);
  }
};

Basemaps.setBase = function (id, opts) {
  opts = opts || {};
  const def = this.defs.find(d => d.id === id) || this.defs.find(d => d.id === 'osm');
  const layer = this.layers[def.id];
  if (!layer) return;
  if (this.current && this.layers[this.current.id]) {
    this.map.removeLayer(this.layers[this.current.id]);
  }
  layer.addTo(this.map);
  layer.bringToBack();
  this.current = def;
  App.project.baseLayerId = def.id;
  App.emit('basemap', def);
  if (!opts.silent) App.changed();
  this.updateNetStatus();
};

Basemaps.getDefs = function () { return this.defs; };

Basemaps.updateNetStatus = function () {
  const st = document.getElementById('st-net');
  if (!st) return;
  const off = this.current && this.current.offline;
  st.textContent = off ? '💾 offline' : '🌐 online';
  st.className = off ? 'off' : 'ok';
};

/* ---- eigen lagen ---- */
Basemaps.loadCustom = function () {
  try { return JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]'); }
  catch (e) { return []; }
};
Basemaps.addCustom = function (def) {
  const list = this.loadCustom();
  def.id = 'custom-' + Date.now().toString(36);
  def.custom = true;
  list.push(def);
  try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(list)); } catch (e) {}
  this.defs.push(def);
  this._createLayer(def);
  return def;
};
Basemaps.removeCustom = function (id) {
  const list = this.loadCustom().filter(d => d.id !== id);
  try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(list)); } catch (e) {}
  const i = this.defs.findIndex(d => d.id === id);
  if (i >= 0) this.defs.splice(i, 1);
  if (this.current && this.current.id === id) this.setBase('osm');
  delete this.layers[id];
};

window.Basemaps = Basemaps;
})();
