/* ============================================================
   ui.js – zijbalk, objectlijst, eigenschappen, kaartlagen,
   statusbalk, contextmenu, dialoogvensters, sneltoetsen
   ============================================================ */
(function () {
'use strict';

const U = window.Util;

const UI = {
  graticuleLayer: null,
  graticuleOn: false,
  _ctxFeature: null
};

/* ============================ INIT ============================ */
UI.init = function () {
  /* tabs */
  document.querySelectorAll('.tab').forEach(t => {
    t.addEventListener('click', () => this.showTab(t.dataset.tab));
  });

  /* gereedschapsbalk */
  document.querySelectorAll('.tool').forEach(b => {
    b.addEventListener('click', () => Draw.setTool(b.dataset.tool));
  });

  /* lijst filteren */
  document.getElementById('feature-filter').addEventListener('input', () => this.renderList());
  document.getElementById('btn-fit').addEventListener('click', () => Render.fitAll());

  /* eigenschappen */
  this.initProperties();

  /* kaartlagen-tab */
  document.getElementById('ov-graticule').addEventListener('change', e => {
    this.setGraticule(e.target.checked);
    App.project.overlays.graticule = e.target.checked;
    App.changed();
  });
  document.getElementById('ov-names').addEventListener('change', e => {
    App.setSetting('showNames', e.target.checked);
  });
  document.getElementById('btn-offline-help').addEventListener('click', () => this.offlineHelpDialog());
  document.getElementById('btn-add-basemap').addEventListener('click', () => this.addBasemapDialog());

  /* project-tab */
  const pname = document.getElementById('project-name');
  pname.addEventListener('input', () => {
    App.project.name = pname.value.trim() || 'Naamloos project';
    document.getElementById('project-title').textContent = App.project.name;
    document.title = App.project.name + ' – Mapping';
    App.changed();
  });
  document.getElementById('prj-forgot').addEventListener('click', async () => {
    const ok = await U.confirmDialog('Lokaal opgeslagen project en instellingen definitief wissen?');
    if (!ok) return;
    App.wipeStorage();
    U.toast('Lokale gegevens gewist', 'ok');
  });

  /* bovenbalk */
  document.getElementById('btn-settings').addEventListener('click', () => this.settingsDialog());
  document.getElementById('btn-help').addEventListener('click', () => this.helpDialog());
  document.getElementById('btn-sidebar').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('open');
  });

  /* statusbalk */
  document.getElementById('st-format').addEventListener('click', () => this.cycleFormat());
  document.getElementById('st-coords').addEventListener('click', async () => {
    const txt = document.getElementById('st-coords').textContent;
    if (txt && txt !== '–') {
      const ok = await U.copyText(txt);
      U.toast(ok ? 'Coördinaten gekopieerd: ' + txt : 'Kopiëren mislukt', ok ? 'ok' : 'err');
    }
  });

  /* kaart-gebeurtenissen */
  const map = App.map;
  map.on('mousemove', e => this.setCoords(e.latlng));
  map.on('mouseout', () => { document.getElementById('st-coords').textContent = '–'; });
  map.on('zoomend', () => {
    document.getElementById('st-zoom').textContent = 'z ' + map.getZoom();
    if (this.graticuleOn) this.drawGraticule();
  });
  map.on('moveend', () => { if (this.graticuleOn) this.drawGraticule(); });
  map.on('click', e => {
    this.hideContextMenu();
    if (App.tool === 'select') App.select(null);
  });
  map.on('contextmenu', e => {
    if (!Draw.isDrawing()) this.showContextMenu(e, null);
  });

  /* contextmenu op objecten (via event bubbling) */
  map.on('mouseover', () => {});

  /* sneltoetsen */
  document.addEventListener('keydown', e => this.onKey(e));

  /* zoeken-balk Escape sluiten */
  document.addEventListener('click', e => {
    if (!document.getElementById('context-menu').contains(e.target)) this.hideContextMenu();
  });

  /* subscriptions */
  App.on('changed', () => { this.renderList(); this.renderStats(); });
  App.on('selection', f => {
    this.renderList();
    this.renderProperties(f);
  });
  App.on('feature-updated', f => {
    this.renderList();
    if (App.selectedId === f.id) this.renderProperties(f, true);
  });
  App.on('tool', tool => {
    document.querySelectorAll('.tool').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));
    if (tool !== 'select') this.renderProperties(App.selectedId ? App.getFeature(App.selectedId) : null);
  });
  App.on('basemap', () => this.renderBasemaps());
  App.on('project-loaded', () => this.syncProjectUI());
  App.on('saved', data => {
    const t = data.savedAt ? new Date(data.savedAt).toLocaleTimeString('nl-NL') : '';
    document.getElementById('st-msg').textContent = 'Opgeslagen ' + t;
  });
  App.on('features-restored', () => { this.renderList(); this.renderStats(); });
  App.on('features-cleared', () => { this.renderList(); this.renderStats(); });

  this.renderBasemaps();
  this.renderList();
  this.renderStats();
  this.syncProjectUI();
  document.getElementById('st-zoom').textContent = 'z ' + map.getZoom();
  document.getElementById('ov-names').checked = App.settings.showNames !== false;
  if (App.project.overlays.graticule) {
    document.getElementById('ov-graticule').checked = true;
    this.setGraticule(true);
  }
  U.hydrateIcons();
};

/* ============================ TABS ============================ */
UI.showTab = function (name) {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  ['objects', 'layers', 'project'].forEach(n => {
    document.getElementById('tab-' + n).hidden = n !== name;
  });
};

/* ============================ STATUS ============================ */
UI.setCoords = function (ll) {
  const fmt = App.settings.coordFormat;
  document.getElementById('st-coords').textContent = Coords.format(ll.lat, ll.lng, fmt);
};

UI.cycleFormat = function () {
  const order = ['dd', 'dms', 'utm'];
  const i = order.indexOf(App.settings.coordFormat);
  App.setSetting('coordFormat', order[(i + 1) % order.length]);
  const btn = document.getElementById('st-format');
  btn.textContent = App.settings.coordFormat.toUpperCase();
  U.toast('Coördinaatformat: ' + btn.textContent, '', 1800);
};
UI.applyFormatUI = function () {
  document.getElementById('st-format').textContent = (App.settings.coordFormat || 'dd').toUpperCase();
};

/* ============================ OBJECTLIJST ============================ */
UI.kindLabel = function (f) {
  const l = KIND_LABEL[f.kind] || f.kind;
  let extra = '';
  if (f.kind === 'line' && f.latlngs) extra = ' · ' + Coords.formatDistance(Coords.pathLength(f.latlngs), App.settings.units);
  if (f.kind === 'polygon' && f.latlngs) extra = ' · ' + Coords.formatArea(Coords.polygonArea(f.latlngs), App.settings.units);
  if (f.kind === 'circle') extra = ' · r=' + Coords.formatDistance(f.radius, App.settings.units);
  if (f.kind === 'rect' && f.bounds) {
    const d = Coords.distance(f.bounds[0], [f.bounds[0][0], f.bounds[1][1]]);
    extra = ' · ' + Coords.formatDistance(d, App.settings.units);
  }
  return l + extra;
};

UI.renderList = function () {
  const ul = document.getElementById('feature-list');
  const filter = (document.getElementById('feature-filter').value || '').toLowerCase();
  const items = App.features.filter(f =>
    !filter || (f.name || '').toLowerCase().includes(filter) || (f.description || '').toLowerCase().includes(filter));

  ul.innerHTML = '';
  document.getElementById('feature-empty').hidden = App.features.length > 0;

  const kindIcon = { point: '', line: '／', polygon: '⬠', circle: '○', rect: '▭' };

  items.forEach(f => {
    const li = U.el('li', { class: 'fl-item' + (App.selectedId === f.id ? ' selected' : ''), 'data-id': f.id });
    const mark = f.kind === 'point'
      ? '<span class="fl-emoji">' + U.esc(f.icon || '📍') + '</span>'
      : '<span class="fl-dot" style="background:' + U.esc(f.color || '#2563eb') + '"></span>';
    li.innerHTML = mark +
      '<div class="fl-main"><div class="fl-name">' + U.esc(f.name || 'Naamloos') + '</div>' +
      '<div class="fl-sub">' + U.esc(this.kindLabel(f)) + '</div></div>' +
      '<button class="icon-btn small danger" title="Verwijderen">' + U.iconSvg('trash', 'sm') + '</button>';

    li.addEventListener('click', e => {
      if (e.target.closest('.icon-btn')) {
        e.stopPropagation();
        App.removeFeature(f.id);
        return;
      }
      this.focusFeature(f);
    });
    li.addEventListener('contextmenu', e => {
      e.preventDefault();
      e.stopPropagation();
      this.showContextMenu({ latlng: App.map.getCenter(), originalEvent: e }, f);
    });
    ul.appendChild(li);
  });

  if (!items.length && App.features.length) {
    const li = U.el('li', { class: 'empty-hint' }, 'Geen objecten matchen met de filter.');
    ul.appendChild(li);
  }

  const n = App.features.length;
  document.getElementById('st-count').textContent = n + ' object' + (n === 1 ? '' : 'en');
};

UI.focusFeature = function (f) {
  App.select(f.id);
  const layer = Render.layers.get(f.id);
  if (!layer) return;
  try {
    if (layer.getBounds) App.map.flyToBounds(layer.getBounds().pad(0.3), { duration: .6 });
    else App.map.flyTo(layer.getLatLng(), Math.max(App.map.getZoom(), 16), { duration: .6 });
  } catch (e) {}
  if (window.innerWidth <= 900) document.getElementById('sidebar').classList.remove('open');
};

/* ============================ EIGENSCHAPPEN ============================ */
UI.initProperties = function () {
  const p = id => document.getElementById(id);

  p('props-name').addEventListener('input', e => {
    if (!App.selectedId) return;
    App.updateFeature(App.selectedId, { name: e.target.value });
  });
  p('props-desc').addEventListener('input', e => {
    if (!App.selectedId) return;
    App.updateFeature(App.selectedId, { description: e.target.value });
  });
  p('props-color').addEventListener('input', e => {
    if (!App.selectedId) return;
    App.updateFeature(App.selectedId, { color: e.target.value });
  });
  p('props-weight').addEventListener('input', e => {
    if (!App.selectedId) return;
    App.updateFeature(App.selectedId, { weight: +e.target.value });
  });
  p('props-icon').addEventListener('change', e => {
    if (!App.selectedId) return;
    App.updateFeature(App.selectedId, { icon: e.target.value });
  });
  p('props-radius').addEventListener('input', e => {
    if (!App.selectedId) return;
    const v = Math.max(1, +e.target.value || 1);
    App.updateFeature(App.selectedId, { radius: v });
  });
  p('props-del').addEventListener('click', () => { if (App.selectedId) App.removeFeature(App.selectedId); });
  p('props-dup').addEventListener('click', () => this.duplicateSelected());
  p('props-zoom').addEventListener('click', () => {
    const f = App.selectedId && App.getFeature(App.selectedId);
    if (f) this.focusFeature(f);
  });
  p('props-coords').addEventListener('click', () => this.coordsDialog());

  // emoji-keuze
  const sel = p('props-icon');
  ['📍', '🚩', '⭐', '🏠', '🏢', '🏭', '⛽', '🚏', '🏥', '🏫', '🏬', '🌲', '⛰️', '🏞️', '🅿️', '🍽️', '📸', '⚠️', '🛰️', '🎯']
    .forEach(e => {
      const o = U.el('option', { value: e }, e + ' ' + this.emojiName(e));
      sel.appendChild(o);
    });
};

UI.emojiName = function (e) {
  return ({
    '📍': 'pin', '🚩': 'vlag', '⭐': 'ster', '🏠': 'huis', '🏢': 'kantoor',
    '🏭': 'fabriek', '⛽': 'tankstation', '🚏': 'halte', '🏥': 'ziekenhuis',
    '🏫': 'school', '🏬': 'winkel', '🌲': 'boom', '⛰️': 'berg', '🏞️': 'natuur',
    '🅿️': 'parkeren', '🍽️': 'restaurant', '📸': 'foto', '⚠️': 'let-op',
    '🛰️': 'satelliet', '🎯': 'doel'
  })[e] || '';
};

UI.renderProperties = function (f, soft) {
  const box = document.getElementById('properties');
  if (!f) { box.hidden = true; return; }
  box.hidden = false;

  const p = id => document.getElementById(id);
  const active = document.activeElement;

  p('props-type').textContent = KIND_LABEL[f.kind] || f.kind;
  if (active !== p('props-name')) p('props-name').value = f.name || '';
  if (active !== p('props-desc')) p('props-desc').value = f.description || '';
  if (active !== p('props-color')) p('props-color').value = f.color || '#2563eb';
  if (active !== p('props-weight')) p('props-weight').value = f.weight || 3;
  if (active !== p('props-icon')) p('props-icon').value = f.icon || '📍';
  if (active !== p('props-radius')) p('props-radius').value = Math.round(f.radius || 0);

  const isPoint = f.kind === 'point';
  const isCircle = f.kind === 'circle';
  p('props-icon-row').hidden = !isPoint;
  p('props-weight-label').hidden = isPoint;
  p('props-radius-label').hidden = !isCircle;

  // info: afmetingen + coördinaat
  let info = '';
  if (f.kind === 'line') {
    info = 'Lengte: <b>' + Coords.formatDistance(Coords.pathLength(f.latlngs), App.settings.units) + '</b> · ' +
      f.latlngs.length + ' punten';
    if (f.latlngs.length) info += '<br>Start: ' + Coords.format(f.latlngs[0][0], f.latlngs[0][1], App.settings.coordFormat);
  } else if (f.kind === 'polygon') {
    info = 'Oppervlak: <b>' + Coords.formatArea(Coords.polygonArea(f.latlngs), App.settings.units) + '</b> · ' +
      'omtrek ' + Coords.formatDistance(Coords.pathLength(f.latlngs.concat([f.latlngs[0]])), App.settings.units);
  } else if (f.kind === 'circle') {
    info = 'Radius: <b>' + Coords.formatDistance(f.radius, App.settings.units) + '</b> · ' +
      'oppervlak ' + Coords.formatArea(Math.PI * f.radius * f.radius, App.settings.units) +
      '<br>Middelpunt: ' + Coords.format(f.center[0], f.center[1], App.settings.coordFormat);
  } else if (f.kind === 'rect') {
    const [[s, w], [n, e]] = f.bounds;
    const h = Coords.distance([s, w], [n, w]);
    const b = Coords.distance([s, w], [s, e]);
    info = 'Afmeting: <b>' + Coords.formatDistance(b, App.settings.units) + ' × ' +
      Coords.formatDistance(h, App.settings.units) + '</b> · ' +
      'oppervlak ' + Coords.formatArea(Coords.polygonArea(
        [[s, w], [s, e], [n, e], [n, w], [s, w]]), App.settings.units);
  } else if (f.kind === 'point') {
    info = Coords.format(f.point[0], f.point[1], App.settings.coordFormat) +
      '<br><span style="opacity:.75">sleep het label om te verplaatsen</span>';
  }
  p('props-info').innerHTML = info;
};

UI.duplicateSelected = function () {
  const f = App.selectedId && App.getFeature(App.selectedId);
  if (!f) return;
  const copy = JSON.parse(JSON.stringify(f));
  delete copy.id;
  copy.name = (f.name || 'Object') + ' (kopie)';
  if (copy.point) copy.point = [copy.point[0] + 0.0005, copy.point[1] + 0.0005];
  if (copy.latlngs) copy.latlngs = copy.latlngs.map(p => [p[0] + 0.0005, p[1] + 0.0005]);
  if (copy.center) copy.center = [copy.center[0] + 0.0005, copy.center[1] + 0.0005];
  if (copy.bounds) copy.bounds = copy.bounds.map(p => [p[0] + 0.0005, p[1] + 0.0005]);
  const nf = App.addFeature(copy);
  App.select(nf.id);
  U.toast('Object gedupliceerd', 'ok');
};

/* ============================ KAARTLAGEN ============================ */
UI.renderBasemaps = function () {
  const host = document.getElementById('basemap-list');
  host.innerHTML = '';
  Basemaps.getDefs().forEach(d => {
    const item = U.el('div', { class: 'bm-item' + (App.project.baseLayerId === d.id ? ' active' : '') },
      '<div class="bm-thumb">' + (d.emoji || '🗺️') + '</div>' +
      '<div class="bm-main"><div class="bm-name">' + U.esc(d.name) + '</div>' +
      '<div class="bm-sub">' + U.esc(d.sub || d.url) + '</div></div>' +
      (d.custom ? '<button class="icon-btn small danger bm-del" title="Verwijderen">' + U.iconSvg('trash', 'sm') + '</button>' : ''));
    item.addEventListener('click', e => {
      if (e.target.closest('.bm-del')) {
        Basemaps.removeCustom(d.id);
        this.renderBasemaps();
        U.toast('Kaartlaag verwijderd', 'ok');
        return;
      }
      Basemaps.setBase(d.id);
    });
    host.appendChild(item);
  });

  const man = window.OFFLINE_MANIFEST;
  const line = document.getElementById('offline-line');
  if (man && man.tileCount > 0) {
    line.textContent = '💾 Offline tegels: ' + (man.name || 'regio') + ' (' + man.tileCount + ' tegels, z' +
      man.minZoom + '-' + man.maxZoom + ')';
    document.getElementById('offline-help').hidden = true;
  } else {
    line.textContent = '🌐 Online kaartbronnen (geen offline tegels gevonden)';
    document.getElementById('offline-help').hidden = false;
  }
};

/* ============================ PROJECT ============================ */
UI.syncProjectUI = function () {
  document.getElementById('project-name').value = App.project.name;
  document.getElementById('project-title').textContent = App.project.name;
  document.title = App.project.name + ' – Mapping';
  this.renderStats();
  this.renderBasemaps();
  this.renderList();
  this.applyFormatUI();
  if (App.project.savedAt) {
    document.getElementById('autosave-info').textContent =
      'Laatst bewaard: ' + new Date(App.project.savedAt).toLocaleString('nl-NL') +
      ' (in deze browser). Gebruik "Project opslaan op stick" voor een bestand.';
  }
};

UI.renderStats = function () {
  const c = App.countByKind();
  const total = App.features.length;
  const lines = App.features.filter(f => f.kind === 'line');
  const len = lines.reduce((s, f) => s + Coords.pathLength(f.latlngs || []), 0);
  document.getElementById('project-stats').innerHTML =
    '<div class="stat"><b>' + total + '</b><span>objecten</span></div>' +
    '<div class="stat"><b>' + (c.point || 0) + '</b><span>markeringen</span></div>' +
    '<div class="stat"><b>' + (c.line || 0) + '</b><span>lijnen</span></div>' +
    '<div class="stat"><b>' + ((c.polygon || 0) + (c.circle || 0) + (c.rect || 0)) + '</b><span>vlakken</span></div>' +
    '<div class="stat"><b>' + (len ? Coords.formatDistance(len, App.settings.units) : '–') + '</b><span>lijnlengte</span></div>' +
    '<div class="stat"><b>' + (Basemaps.current ? (Basemaps.current.emoji || '🗺️') : '–') + '</b><span>kaart</span></div>';
};

/* ============================ COÖRDINATENRASTER ============================ */
UI.setGraticule = function (on) {
  this.graticuleOn = on;
  if (on) {
    if (!this.graticuleLayer) this.graticuleLayer = L.layerGroup().addTo(App.map);
    this.drawGraticule();
  } else if (this.graticuleLayer) {
    this.graticuleLayer.clearLayers();
  }
};

UI.drawGraticule = function () {
  if (!this.graticuleLayer) return;
  this.graticuleLayer.clearLayers();
  const map = App.map;
  const b = map.getBounds();
  const z = map.getZoom();
  const px = 256 * Math.pow(2, z) / 360;   // pixels per graad op evenaar
  const target = 130 / px;
  const steps = [30, 10, 5, 2, 1, .5, .2, .1, .05, .02, .01, .005, .002, .001, .0005];
  let step = steps.find(s => s <= target) || .0005;
  const dec = Math.max(0, Math.ceil(-Math.log10(step)));
  const fmtVal = v => (step >= 1 ? String(+v.toFixed(2)) : v.toFixed(dec)) + '°';

  const style = { color: '#93c5fd', weight: 1, opacity: .35, dashArray: '3 6', interactive: true };
  let count = 0;

  const west = Math.floor(b.getWest() / step) * step;
  for (let x = west; x <= b.getEast() && count < 160; x += step, count++) {
    if (x < -180 || x > 180) continue;
    const line = L.polyline([[b.getSouth(), x], [b.getNorth(), x]], style);
    line.bindTooltip(fmtVal(x) + ' breedtegraden', { sticky: true, className: 'name-tip' });
    this.graticuleLayer.addLayer(line);
  }
  const south = Math.floor(b.getSouth() / step) * step;
  for (let y = south; y <= b.getNorth() && count < 320; y += step, count++) {
    if (y < -90 || y > 90) continue;
    const line = L.polyline([[y, b.getWest()], [y, b.getEast()]], style);
    line.bindTooltip(fmtVal(y) + ' lengtegraden', { sticky: true, className: 'name-tip' });
    this.graticuleLayer.addLayer(line);
  }
};

/* ============================ CONTEXTMENU ============================ */
UI.showContextMenu = function (e, feature) {
  const menu = document.getElementById('context-menu');
  this._ctxFeature = feature;
  const items = [];

  if (feature) {
    items.push({ head: feature.name || 'Object' });
    items.push({ icon: 'cursor', label: 'Selecteren / bewerken', fn: () => { App.select(feature.id); this.showTab('objects'); } });
    items.push({ icon: 'fit', label: 'Zoom naar object', fn: () => this.focusFeature(feature) });
    items.push({ icon: 'copy', label: 'Dupliceren', fn: () => { App.select(feature.id); this.duplicateSelected(); } });
    items.push({ sep: true });
    items.push({ icon: 'trash', label: 'Verwijderen', danger: true, fn: () => App.removeFeature(feature.id) });
  } else {
    const ll = e.latlng;
    items.push({ head: Coords.format(ll.lat, ll.lng, App.settings.coordFormat) });
    items.push({ icon: 'pin', label: 'Markering hier plaatsen', fn: () => {
      const f = App.addFeature({ kind: 'point', point: [ll.lat, ll.lng] });
      App.select(f.id);
      this.showTab('objects');
    } });
    items.push({ icon: 'copy', label: 'Coördinaten kopiëren (DD)', fn: async () => {
      const ok = await U.copyText(ll.lat.toFixed(6) + ', ' + ll.lng.toFixed(6));
      U.toast(ok ? 'Gekopieerd' : 'Kopiëren mislukt', ok ? 'ok' : 'err');
    } });
    items.push({ icon: 'copy', label: 'Coördinaten kopiëren (DMS)', fn: async () => {
      const ok = await U.copyText(Coords.format(ll.lat, ll.lng, 'dms'));
      U.toast(ok ? 'Gekopieerd' : 'Kopiëren mislukt', ok ? 'ok' : 'err');
    } });
    items.push({ sep: true });
    items.push({ icon: 'zoomin', label: 'Inzoomen', fn: () => App.map.zoomIn() });
    items.push({ icon: 'zoomout', label: 'Uitzoomen', fn: () => App.map.zoomOut() });
    items.push({ icon: 'fit', label: 'Alles in beeld', fn: () => Render.fitAll() });
    items.push({ sep: true });
    items.push({ icon: 'folder', label: 'Bestand importeren…', fn: () => Files.openPicker() });
    items.push({ icon: 'printer', label: 'Kaart afdrukken…', fn: () => Files.print() });
  }

  menu.innerHTML = '';
  items.forEach(it => {
    if (it.sep) { menu.appendChild(U.el('div', { class: 'cm-sep' })); return; }
    if (it.head) { menu.appendChild(U.el('div', { class: 'cm-head' }, U.esc(it.head))); return; }
    const row = U.el('div', { class: 'cm-item' + (it.danger ? ' danger' : '') },
      U.iconSvg(it.icon, 'sm') + '<span>' + U.esc(it.label) + '</span>');
    row.addEventListener('click', () => { this.hideContextMenu(); it.fn(); });
    menu.appendChild(row);
  });

  menu.hidden = false;
  const ev = e.originalEvent || e;
  const x = ev.clientX || (ev.pageX || 0);
  const y = ev.clientY || (ev.pageY || 0);
  menu.style.left = '0px';
  menu.style.top = '0px';
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.min(x, window.innerWidth - r.width - 8) + 'px';
  menu.style.top = Math.min(y, window.innerHeight - r.height - 8) + 'px';
  if (ev.preventDefault) ev.preventDefault();
};

UI.hideContextMenu = function () {
  document.getElementById('context-menu').hidden = true;
};

/* ============================ SNELTOETSEN ============================ */
UI.onKey = function (e) {
  const tag = (e.target.tagName || '').toLowerCase();
  const inField = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;

  /* Escape heeft altijd voorrang */
  if (e.key === 'Escape') {
    if (U.modalOpen()) { U.closeModal(); return; }
    if (!document.getElementById('context-menu').hidden) { this.hideContextMenu(); return; }
    if (!document.getElementById('search-results').hidden) { Search.hide(); return; }
    if (Draw.isDrawing()) { Draw.cancel(); return; }
    if (App.selectedId) { App.select(null); return; }
    return;
  }

  if (inField) return;

  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl) {
    const k = e.key.toLowerCase();
    if (k === 'z') { e.preventDefault(); App.undo(); return; }
    if (k === 's') { e.preventDefault(); Files.saveProject(); return; }
    if (k === 'o') { e.preventDefault(); Files.openProject(); return; }
    if (k === 'p') { e.preventDefault(); Files.print(); return; }
    if (k === 'f') { e.preventDefault(); document.getElementById('search-input').focus(); return; }
    return;
  }

  switch (e.key) {
    case 'v': Draw.setTool('select'); break;
    case 'm': Draw.setTool('point'); break;
    case 'l': Draw.setTool('line'); break;
    case 'p': Draw.setTool('polygon'); break;
    case 'r': Draw.setTool('rect'); break;
    case 'c': Draw.setTool('circle'); break;
    case 't': Draw.setTool('measure'); break;
    case 'g': GPS.locate(); break;
    case 'o': GPS.recording ? GPS.stopRecording(false) : GPS.startRecording(); break;
    case 'f': Render.fitAll(); break;
    case '?': this.helpDialog(); break;
    case '+': case '=': App.map.zoomIn(); break;
    case '-': App.map.zoomOut(); break;
    case 'Enter':
      if (Draw.isDrawing()) Draw.finish();
      break;
    case 'Backspace':
      if (Draw.isDrawing()) { e.preventDefault(); Draw.backspace(); }
      else if (App.selectedId) { e.preventDefault(); App.removeFeature(App.selectedId); }
      break;
    case 'Delete':
      if (App.selectedId) App.removeFeature(App.selectedId);
      break;
    default:
      if (/^[1-7]$/.test(e.key)) {
        const tools = ['select', 'point', 'line', 'polygon', 'rect', 'circle', 'measure'];
        Draw.setTool(tools[+e.key - 1]);
      }
  }
};

/* ============================ DIALOGEN ============================ */
UI.settingsDialog = function () {
  const s = App.settings;
  U.modal({
    title: 'Instellingen',
    html:
      '<label>Coördinaatformat' +
      '<select id="set-format">' +
      '<option value="dd"' + (s.coordFormat === 'dd' ? ' selected' : '') + '>Decimaal (52.155180, 5.387250)</option>' +
      '<option value="dms"' + (s.coordFormat === 'dms' ? ' selected' : '') + '>Graden, minuten, seconden (52°09\'18.6" N)</option>' +
      '<option value="utm"' + (s.coordFormat === 'utm' ? ' selected' : '') + '>UTM-zone (31N 656000 5780000)</option>' +
      '</select></label>' +
      '<label>Eenheden' +
      '<select id="set-units">' +
      '<option value="metric"' + (s.units === 'metric' ? ' selected' : '') + '>Metrisch (m, km, ha)</option>' +
      '<option value="imperial"' + (s.units === 'imperial' ? ' selected' : '') + '>Imperial (ft, mi, acre)</option>' +
      '</select></label>' +
      '<label class="check"><input type="checkbox" id="set-autosave"' + (s.autosave ? ' checked' : '') + '> Automatisch opslaan in deze browser</label>' +
      '<label class="check"><input type="checkbox" id="set-names"' + (s.showNames !== false ? ' checked' : '') + '> Namen tonen bij het aanwijzen van objecten</label>' +
      '<p class="muted">Alle gegevens blijven lokaal op je computer/stick. Er wordt niets geüpload.</p>',
    actions: [
      { label: 'Annuleren' },
      {
        label: 'Opslaan', primary: true,
        onClick: () => {
          App.setSetting('coordFormat', document.getElementById('set-format').value);
          App.setSetting('units', document.getElementById('set-units').value);
          App.setSetting('autosave', document.getElementById('set-autosave').checked);
          App.setSetting('showNames', document.getElementById('set-names').checked);
          this.applyFormatUI();
          this.renderList();
          this.renderStats();
          if (App.selectedId) this.renderProperties(App.getFeature(App.selectedId));
          U.toast('Instellingen opgeslagen', 'ok');
        }
      }
    ]
  });
};

UI.helpDialog = function () {
  U.modal({
    title: 'Help & sneltoetsen',
    html:
      '<p><b>Zo werkt het:</b> kies linksboven een gereedschap en teken op de kaart. ' +
      'Klik op een object om naam, kleur en omschrijving aan te passen in de zijbalk. ' +
      'Rechtsklik op de kaart voor snelmenu.</p>' +
      '<div class="kbd-grid">' +
      '<kbd>V</kbd><span>Selecteren</span>' +
      '<kbd>M</kbd><span>Markering plaatsen</span>' +
      '<kbd>L</kbd><span>Lijn tekenen</span>' +
      '<kbd>P</kbd><span>Vlak tekenen</span>' +
      '<kbd>R</kbd><span>Rechthoek</span>' +
      '<kbd>C</kbd><span>Cirkel</span>' +
      '<kbd>T</kbd><span>Meten (afstand/oppervlak)</span>' +
      '<kbd>G</kbd><span>Mijn locatie (GPS)</span>' +
      '<kbd>O</kbd><span>GPS-track opnemen</span>' +
      '<kbd>F</kbd><span>Alles in beeld</span>' +
      '<kbd>Enter</kbd><span>Tekening afronden</span>' +
      '<kbd>Backspace</kbd><span>Laatste punt terug</span>' +
      '<kbd>Delete</kbd><span>Geselecteerd object verwijderen</span>' +
      '<kbd>Esc</kbd><span>Annuleren / deselecteren</span>' +
      '<kbd>Ctrl+Z</kbd><span>Ongedaan maken</span>' +
      '<kbd>Ctrl+S</kbd><span>Project opslaan (bestand)</span>' +
      '<kbd>Ctrl+O</kbd><span>Project openen</span>' +
      '<kbd>Ctrl+P</kbd><span>Afdrukken / PDF</span>' +
      '<kbd>?</kbd><span>Deze hulp</span>' +
      '</div>' +
      '<p class="muted" style="margin-top:12px"><b>Portable:</b> kopieer de hele map naar een USB-stick en open ' +
      '<code>index.html</code> (of <code>START.bat</code>) op elke computer. ' +
      'Zonder internet werken de offline tegels, GPS en eigen gegevens; zoeken en satellietbeelden vragen internet.</p>',
    actions: [{ label: 'Sluiten', primary: true }]
  });
};

UI.coordsDialog = function () {
  const cur = App.map.getCenter();
  U.modal({
    title: 'Coördinaten & navigatie',
    html:
      '<label>Ga naar coördinaat' +
      '<input id="cd-go" type="text" placeholder="bv. 52.155180, 5.387250 · 52°9\'18" N, 5°23\'14" O · 31N 656000 5780000"></label>' +
      '<div class="btn-col"><button class="btn full primary" id="cd-goto">Ga naar</button></div>' +
      '<p id="cd-cur" class="muted"></p>' +
      '<div class="btn-col"><button class="btn full" id="cd-copy">Huidige positie kopiëren</button>' +
      '<button class="btn full" id="cd-height">Hoogte opvragen hier (internet)</button></div>' +
      '<label style="margin-top:10px">Meerdere coördinaten plakken (één per regel) → markeringen' +
      '<textarea id="cd-bulk" placeholder="52.155, 5.387&#10;51.555, 5.091"></textarea></label>' +
      '<div class="btn-col"><button class="btn full" id="cd-import">Markeringen plaatsen</button></div>',
    actions: [{ label: 'Sluiten', primary: true }]
  });

  const upd = () => {
    const c = App.map.getCenter();
    document.getElementById('cd-cur').textContent =
      'Kaartmiddelpunt: ' + Coords.format(c.lat, c.lng, App.settings.coordFormat) +
      ' (' + App.settings.coordFormat.toUpperCase() + ')';
  };
  upd();

  const goFn = () => {
    const raw = document.getElementById('cd-go').value;
    const c = Coords.parse(raw);
    if (!c) { U.toast('Coördinaat niet herkend', 'err'); return; }
    App.map.flyTo([c.lat, c.lng], Math.max(App.map.getZoom(), 16), { duration: .8 });
    U.closeModal();
    U.toast('Ga naar ' + Coords.format(c.lat, c.lng, App.settings.coordFormat), 'ok');
  };
  document.getElementById('cd-goto').addEventListener('click', goFn);
  document.getElementById('cd-go').addEventListener('keydown', e => { if (e.key === 'Enter') goFn(); });

  document.getElementById('cd-copy').addEventListener('click', async () => {
    const c = App.map.getCenter();
    const txt = Coords.format(c.lat, c.lng, App.settings.coordFormat);
    const ok = await U.copyText(txt);
    U.toast(ok ? 'Gekopieerd: ' + txt : 'Kopiëren mislukt', ok ? 'ok' : 'err');
  });

  document.getElementById('cd-height').addEventListener('click', async () => {
    const btn = document.getElementById('cd-height');
    const c = App.map.getCenter();
    btn.textContent = 'Hoogte ophalen…';
    try {
      const res = await fetch('https://api.open-meteo.com/v1/elevation?latitude=' +
        c.lat.toFixed(6) + '&longitude=' + c.lng.toFixed(6));
      const data = await res.json();
      const h = data && data.elevation && data.elevation[0];
      if (h == null) throw new Error('geen data');
      document.getElementById('cd-cur').textContent =
        'Hoogte hier: ' + h.toLocaleString('nl-NL') + ' m boven NAP/zeeniveau';
      btn.textContent = 'Hoogte opvragen hier (internet)';
    } catch (e) {
      btn.textContent = 'Hoogte opvragen hier (internet)';
      U.toast('Hoogte ophalen mislukt (internet nodig)', 'err');
    }
  });

  document.getElementById('cd-import').addEventListener('click', () => {
    const raw = document.getElementById('cd-bulk').value || '';
    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    let n = 0;
    lines.forEach((ln, i) => {
      const c = Coords.parse(ln);
      if (c) {
        App.addFeature({ kind: 'point', point: [c.lat, c.lng], name: 'Plak ' + (i + 1) });
        n++;
      }
    });
    if (n) {
      Render.rebuildAll();
      U.closeModal();
      Render.fitAll();
      U.toast(n + ' markering(en) geplaatst', 'ok');
    } else {
      U.toast('Geen geldige coördinaten herkend', 'err');
    }
  });
};

UI.offlineHelpDialog = function () {
  U.modal({
    title: 'Offline kaarten op je USB-stick',
    html:
      '<p>Met het meegeleverde Python-script download je een regio tegels naar de stick. ' +
      'Daarna werkt de kaart volledig zonder internet.</p>' +
      '<p><b>Stap 1:</b> open een terminal/prompt in deze map en draai (internet nodig):</p>' +
      '<p><code>python tools/download_tiles.py --place "Dongen" --radius 15 --zooms 8-16</code></p>' +
      '<p><b>Stap 2:</b> wacht tot alle tegels gedownload zijn. De status wordt bijgewerkt in ' +
      '<i>Kaartlagen → Offline (USB-stick)</i>.</p>' +
      '<p class="muted">Andere voorbeelden:</p>' +
      '<p><code>--bbox 51.5 4.9 52.3 5.8 --zooms 8-15</code> (rechthoekgebied)</p>' +
      '<p><code>--source luchtfoto</code> (satelliet-/luchtfototegels van PDOK)</p>' +
      '<p class="muted">Tip: kies niet te hoge zoomlevels voor grote gebieden – dan wordt de stick snel vol. ' +
      'Een gebied van 30×30 km op zoom 8-16 is ongeveer 200-400 MB.</p>',
    actions: [{ label: 'Sluiten', primary: true }]
  });
};

UI.addBasemapDialog = function () {
  U.modal({
    title: 'Eigen kaartlaag toevoegen',
    html:
      '<label>Naam<input id="bm-name" type="text" placeholder="Mijn kaart"></label>' +
      '<label>Tegel-URL (XYZ-template)<input id="bm-url" type="text" placeholder="https://server/{z}/{x}/{y}.png"></label>' +
      '<label>Subdomeinen (optioneel)<input id="bm-sub" type="text" placeholder="abc"></label>' +
      '<label>Max. zoom<input id="bm-zoom" type="number" value="19" min="1" max="24"></label>' +
      '<label>Bronvermelding (optioneel)<input id="bm-attr" type="text" placeholder="© bron"></label>' +
      '<p class="muted">Werkt met elke XYZ/TMS-tegelserver, bijv. PDOK, MapTiler of je eigen server.</p>',
    actions: [
      { label: 'Annuleren' },
      {
        label: 'Toevoegen', primary: true,
        onClick: () => {
          const name = document.getElementById('bm-name').value.trim();
          const url = document.getElementById('bm-url').value.trim();
          if (!name || !url || !/{z}/.test(url) || !/{x}/.test(url)) {
            U.toast('Naam en geldige URL met {z}/{x}/{y} zijn verplicht', 'err');
            return false;
          }
          const def = {
            name,
            url,
            sub: document.getElementById('bm-sub').value.trim() || 'eigen laag',
            subdomains: document.getElementById('bm-sub').value.trim(),
            maxZoom: +document.getElementById('bm-zoom').value || 19,
            attribution: document.getElementById('bm-attr').value.trim(),
            emoji: '🔧'
          };
          const added = Basemaps.addCustom(def);
          Basemaps.setBase(added.id);
          this.renderBasemaps();
          U.toast('Kaartlaag toegevoegd', 'ok');
        }
      }
    ]
  });
};

window.UI = UI;
})();
