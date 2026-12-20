/* ============================================================
   core.js – applicatiekern: objecten, selectie, undo,
   instellingen, automatisch opslaan, gebeurtenissen
   ============================================================ */
(function () {
'use strict';

const U = window.Util;

const SETTINGS_KEY = 'mapping.settings.v1';
const PROJECT_KEY = 'mapping.project.v1';

const KIND_LABEL = {
  point: 'markering', line: 'lijn', polygon: 'vlak',
  circle: 'cirkel', rect: 'rechthoek', measure: 'meting'
};
const KIND_NOUN = {
  point: 'Markering', line: 'Lijn', polygon: 'Vlak',
  circle: 'Cirkel', rect: 'Rechthoek'
};
window.KIND_LABEL = KIND_LABEL;
window.KIND_NOUN = KIND_NOUN;

const App = {
  map: null,
  features: [],              // interne feature-modellen
  selectedId: null,
  tool: 'select',
  listeners: {},
  undoStack: [],
  settings: {
    coordFormat: 'dd',       // 'dd' | 'dms' | 'utm'
    units: 'metric',         // 'metric' | 'imperial'
    autosave: true,
    showNames: true
  },
  project: {
    name: 'Naamloos project',
    version: 1,
    baseLayerId: 'osm',
    overlays: { graticule: false },
    savedAt: null
  },
  _nameCounters: {}
};

/* ---------------- gebeurtenissen ---------------- */
App.on = function (evt, fn) {
  (this.listeners[evt] = this.listeners[evt] || []).push(fn);
};
App.emit = function (evt, data) {
  (this.listeners[evt] || []).forEach(fn => {
    try { fn(data); } catch (e) { console.error('listener-fout [' + evt + ']', e); }
  });
};

/* ---------------- instellingen ---------------- */
App.loadSettings = function () {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    Object.assign(this.settings, s);
  } catch (e) { /* standaardwaarden */ }
};
App.saveSettings = function () {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch (e) {}
};
App.setSetting = function (key, val) {
  this.settings[key] = val;
  this.saveSettings();
  this.emit('setting', { key, val });
};

/* ---------------- objecten ---------------- */
App.nextName = function (kind) {
  const noun = KIND_NOUN[kind] || 'Object';
  this._nameCounters[kind] = (this._nameCounters[kind] || 0) + 1;
  // zoek hoogste bestaande teller opnieuw uit (na import/wissen)
  return noun + ' ' + this._nameCounters[kind];
};
App.reindexNames = function () {
  const counts = {};
  for (const f of this.features) {
    const m = /^(.*?)\s(\d+)$/.exec(f.name || '');
    if (m) counts[f.kind] = Math.max(counts[f.kind] || 0, +m[2]);
  }
  this._nameCounters = counts;
};

App.addFeature = function (model, opts) {
  opts = opts || {};
  const f = Object.assign({
    id: U.uid('f'),
    kind: 'point',
    name: '',
    description: '',
    color: '#2563eb',
    weight: 3,
    icon: '📍',
    createdAt: new Date().toISOString()
  }, model);
  if (!f.name) f.name = this.nextName(f.kind);
  this.features.push(f);
  this.emit('feature-added', f);
  if (!opts.silent) {
    this.pushUndo({
      label: 'object toegevoegd',
      undo: () => { this.removeFeature(f.id, { silentUndo: true }); }
    });
    this.changed();
  }
  return f;
};

App.getFeature = function (id) {
  return this.features.find(f => f.id === id) || null;
};

App.updateFeature = function (id, patch, opts) {
  opts = opts || {};
  const f = this.getFeature(id);
  if (!f) return null;
  Object.assign(f, patch);
  this.emit('feature-updated', f);
  if (!opts.silent) this.changed();
  return f;
};

App.removeFeature = function (id, opts) {
  opts = opts || {};
  const i = this.features.findIndex(f => f.id === id);
  if (i < 0) return;
  const f = this.features[i];
  this.features.splice(i, 1);
  if (this.selectedId === id) this.select(null);
  this.emit('feature-removed', f);
  if (!opts.silentUndo) {
    this.pushUndo({
      label: 'object verwijderd',
      undo: () => {
        this.features.splice(Math.min(i, this.features.length), 0, f);
        this.emit('feature-added', f);
        this.changed();
      }
    });
  }
  this.changed();
};

App.clearFeatures = function () {
  const old = this.features.slice();
  this.features = [];
  this.select(null);
  this.emit('features-cleared');
  this.pushUndo({
    label: 'alles gewist',
    undo: () => {
      this.features = old;
      this.emit('features-restored');
      this.changed();
    }
  });
  this.changed();
};

App.importFeatures = function (list, opts) {
  opts = opts || {};
  const oldLen = this.features.length;
  list.forEach(f => {
    if (!f.id) f.id = U.uid('f');
    if (!f.name) f.name = this.nextName(f.kind);
    this.features.push(f);
  });
  this.emit('features-restored');
  this.reindexNames();
  if (!opts.silent) {
    this.pushUndo({
      label: list.length + ' object(en) geïmporteerd',
      undo: () => {
        this.features = this.features.slice(0, oldLen);
        this.select(null);
        this.emit('features-restored');
        this.changed();
      }
    });
    this.changed();
  }
  return list.length;
};

App.countByKind = function () {
  const c = { point: 0, line: 0, polygon: 0, circle: 0, rect: 0 };
  this.features.forEach(f => { if (c[f.kind] != null) c[f.kind]++; });
  return c;
};

/* ---------------- selectie ---------------- */
App.select = function (id) {
  if (this.selectedId === id) return;
  this.selectedId = id;
  this.emit('selection', id ? this.getFeature(id) : null);
};

/* ---------------- undo ---------------- */
App.pushUndo = function (action) {
  this.undoStack.push(action);
  if (this.undoStack.length > 60) this.undoStack.shift();
};
App.undo = function () {
  const a = this.undoStack.pop();
  if (!a) { U.toast('Niets om ongedaan te maken', 'warn'); return; }
  a.undo();
  this.reindexNames();
  this.emit('features-restored');
  this.changed();
  U.toast('Ongedaan gemaakt: ' + a.label);
};

/* ---------------- wijzigingen / opslaan ---------------- */
App.changed = function () {
  this.emit('changed');
  if (this.settings.autosave) this.autosave();
};

const doAutosave = U.debounce(function () {
  App.saveProject({ toStorage: true, quiet: true });
}, 700);
App.autosave = function () { doAutosave(); };

/** Project opslaan. toStorage = localStorage (automatisch); anders bestand. */
App.saveProject = function (opts) {
  opts = opts || {};
  const data = this.serialize();
  if (opts.toStorage) {
    try {
      localStorage.setItem(PROJECT_KEY, JSON.stringify(data));
      this.project.savedAt = data.savedAt;
      this.emit('saved', data);
      return data;
    } catch (e) {
      U.toast('Opslaan mislukt – te veel gegevens. Exporteer naar een bestand.', 'err');
      return null;
    }
  }
  return data;
};

App.serialize = function () {
  return {
    app: 'mapping-portable',
    version: 1,
    name: this.project.name,
    savedAt: new Date().toISOString(),
    view: this.map ? { center: [this.map.getCenter().lat, this.map.getCenter().lng], zoom: this.map.getZoom() } : null,
    baseLayerId: this.project.baseLayerId,
    overlays: Object.assign({}, this.project.overlays),
    features: this.features
  };
};

App.loadStored = function () {
  try {
    const raw = localStorage.getItem(PROJECT_KEY);
    if (!raw) return false;
    return this.deserialize(JSON.parse(raw), { keepView: true });
  } catch (e) {
    console.warn('Opgeslagen project kon niet worden gelezen', e);
    return false;
  }
};

App.deserialize = function (data, opts) {
  opts = opts || {};
  if (!data || !Array.isArray(data.features)) return false;
  this.features = data.features.filter(f => f && f.kind && (f.point || f.latlngs || f.center || f.bounds));
  this.project.name = data.name || 'Naamloos project';
  if (data.baseLayerId) this.project.baseLayerId = data.baseLayerId;
  if (data.overlays) this.project.overlays = Object.assign({ graticule: false }, data.overlays);
  this.project.savedAt = data.savedAt || null;
  this.reindexNames();
  this.select(null);
  this.emit('project-loaded', data);
  if (opts.keepView && data.view && this.map) {
    this.map.setView(data.view.center, data.view.zoom, { animate: false });
  }
  this.emit('features-restored');
  this.emit('changed');
  return true;
};

App.loadFromFileData = function (data) {
  const ok = this.deserialize(data, { keepView: true });
  if (ok) {
    this.undoStack = [];
    U.toast('Project geopend: ' + this.project.name, 'ok');
  }
  return ok;
};

App.wipeStorage = function () {
  try {
    localStorage.removeItem(PROJECT_KEY);
    localStorage.removeItem(SETTINGS_KEY);
  } catch (e) {}
};

window.App = App;
})();
