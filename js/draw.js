/* ============================================================
   draw.js – teken gereedschappen: selecteren, markering, lijn,
   vlak, rechthoek, cirkel + meten (via Measure)
   ============================================================ */
(function () {
'use strict';

const U = window.Util;

const PALETTE = ['#3b82f6', '#ef4444', '#f59e0b', '#22c55e', '#a855f7', '#ec4899', '#14b8a6'];

const Draw = {
  map: null,
  temp: null,        // L.layerGroup voor teken-preview
  points: [],        // verzamelde punten (lijn/vlak/meting)
  ghost: null,       // L.circleMarker die de muis volgt
  preview: null,     // L.polyline preview
  vertexDots: [],    // L.circleMarker per geklikt punt
  _dragStart: null,  // voor rechthoek/cirkel
  _dragShape: null,
  _colorIdx: 0
};

Draw.init = function (map) {
  this.map = map;
  this.temp = L.layerGroup().addTo(map);

  map.on('click', e => this._onClick(e.latlng));
  map.on('dblclick', e => this._onDblClick(e.latlng));
  map.on('mousemove', e => this._onMove(e.latlng));
  map.on('mousedown', e => this._onDown(e));
  map.on('mouseup', e => this._onUp(e.latlng));
  map.on('contextmenu', e => this._onContext(e));

  // hints-elementen
  U.$('#draw-finish').addEventListener('click', () => this.finish());
  U.$('#draw-cancel').addEventListener('click', () => this.cancel());
};

Draw.isDrawing = function () { return App.tool !== 'select'; };

/* ---------------- gereedschap wisselen ---------------- */
Draw.setTool = function (name) {
  if (App.tool === name) {
    if (name !== 'select') this.cancel(); // tweede klik op dezelfde knop = stoppen
    return;
  }
  this._clearPreview();
  this.points = [];
  App.tool = name;
  Measure.onToolChange(name);

  this.map.getContainer().style.cursor = name === 'select' ? '' : 'crosshair';

  if (name !== 'select') {
    this.map.doubleClickZoom.disable();
    this._showHint();
  } else {
    this.map.doubleClickZoom.enable();
    this._hideHint();
    this._hideGhost();
  }

  // selectie-handvatten bijwerken bij tool-wissel
  const sel = App.selectedId ? App.getFeature(App.selectedId) : null;
  Render.setSelection(sel);
  App.emit('tool', name);
};

App.setTool = function (name) { Draw.setTool(name); };

/* ---------------- klik-afhandeling ---------------- */
Draw._onClick = function (ll) {
  const t = App.tool;
  if (t === 'select') return;

  if (t === 'point') {
    const f = App.addFeature({
      kind: 'point',
      point: [ll.lat, ll.lng],
      color: PALETTE[(this._colorIdx++) % PALETTE.length]
    });
    App.select(f.id);
    this._showHint();
    return;
  }

  if (t === 'line' || t === 'polygon' || t === 'measure') {
    this.points.push([ll.lat, ll.lng]);
    this._drawVertex(ll);
    this._updatePreview();
    this._showHint();
    return;
  }
  // rect/circle: startpunt wordt vastgezet in mousedown
};

Draw._onDblClick = function (ll) {
  if (!this.isDrawing()) return;
  const t = App.tool;
  if (t === 'line' || t === 'polygon' || t === 'measure') {
    // dubbelklik levert twee identieke punten op → laatste verwijderen
    const n = this.points.length;
    if (n >= 2 && this._same(this.points[n - 1], this.points[n - 2])) this.points.pop();
    this.finish();
  }
};

Draw._onMove = function (ll) {
  if (!this.isDrawing()) return;
  const t = App.tool;

  if (t === 'line' || t === 'polygon' || t === 'measure') {
    this._showGhost(ll);
    this._updatePreview(ll);
    this._showHint(ll);
    return;
  }
  if ((t === 'rect' || t === 'circle') && this._dragStart) {
    this._updateDragShape(ll);
  }
};

Draw._onDown = function (e) {
  if (App.tool !== 'rect' && App.tool !== 'circle') return;
  if (e.originalEvent && e.originalEvent.button !== 0) return;
  this._dragStart = e.latlng;
  this.map.dragging.disable();
};

Draw._onUp = function (ll) {
  if (App.tool !== 'rect' && App.tool !== 'circle') return;
  const start = this._dragStart;
  this._dragStart = null;
  this.map.dragging.enable();
  if (!start) return;

  const d = Coords.distance(start, ll);
  if (d < 3) {
    this._clearDragShape();
    U.toast('Sleep om een gebied te tekenen', 'warn', 2500);
    return;
  }

  if (App.tool === 'rect') {
    const bounds = [
      [Math.min(start.lat, ll.lat), Math.min(start.lng, ll.lng)],
      [Math.max(start.lat, ll.lat), Math.max(start.lng, ll.lng)]
    ];
    const f = App.addFeature({ kind: 'rect', bounds, color: PALETTE[(this._colorIdx++) % PALETTE.length] });
    this._clearDragShape();
    App.select(f.id);
    Draw.setTool('select');
  } else {
    const center = [start.lat, start.lng];
    const f = App.addFeature({ kind: 'circle', center, radius: Math.max(1, d), color: PALETTE[(this._colorIdx++) % PALETTE.length] });
    this._clearDragShape();
    App.select(f.id);
    Draw.setTool('select');
  }
};

Draw._onContext = function (e) {
  if (this.isDrawing()) {
    // rechtsklik tijdens tekenen = gereed (of annuleren)
    if ((App.tool === 'line' || App.tool === 'polygon' || App.tool === 'measure') && this.points.length >= 2) {
      this.finish();
    } else {
      this.cancel();
    }
    if (e.originalEvent) e.originalEvent.preventDefault();
  }
};

Draw._same = function (a, b) {
  return Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
};

/* ---------------- afronden ---------------- */
Draw.finish = function () {
  const t = App.tool;
  if (t === 'measure') {
    if (this.points.length < (Measure.mode === 'area' ? 3 : 2)) {
      U.toast(Measure.mode === 'area' ? 'Minimaal 3 punten nodig' : 'Minimaal 2 punten nodig', 'warn');
      return;
    }
    Measure.complete(this.points.slice());
    this.points = [];
    this._clearPreview();
    this._showHint();
    return;
  }
  if (t !== 'line' && t !== 'polygon') return;

  const need = t === 'polygon' ? 3 : 2;
  if (this.points.length < need) {
    U.toast(t === 'polygon' ? 'Minimaal 3 punten nodig' : 'Minimaal 2 punten nodig', 'warn');
    return;
  }
  const pts = this.points.slice();
  if (t === 'polygon' && this._same(pts[0], pts[pts.length - 1])) pts.pop();

  const f = App.addFeature({
    kind: t === 'polygon' ? 'polygon' : 'line',
    latlngs: pts,
    color: PALETTE[(this._colorIdx++) % PALETTE.length]
  });
  this.points = [];
  this._clearPreview();
  App.select(f.id);
  Draw.setTool('select');
};

Draw.cancel = function () {
  this.points = [];
  this._clearPreview();
  this._clearDragShape();
  if (App.tool !== 'select') Draw.setTool('select');
};

Draw.backspace = function () {
  if (App.tool !== 'line' && App.tool !== 'polygon' && App.tool !== 'measure') return;
  if (!this.points.length) { this.cancel(); return; }
  this.points.pop();
  this._clearPreview();
  this._drawAllVertices();
  this._showHint();
};

/* ---------------- preview-tekenen ---------------- */
Draw._clearPreview = function () {
  this.temp.clearLayers();
  this.vertexDots = [];
  this.preview = null;
  this.ghost = null;
};

Draw._drawVertex = function (ll) {
  const dot = L.circleMarker(ll, {
    radius: 4, color: '#fff', weight: 2, fillColor: '#3b82f6', fillOpacity: 1
  });
  this.temp.addLayer(dot);
  this.vertexDots.push(dot);
};

Draw._drawAllVertices = function () {
  this.temp.clearLayers();
  this.vertexDots = [];
  this.points.forEach(p => this._drawVertex(p));
  if (this.points.length) this._updatePreview();
};

Draw._showGhost = function (ll) {
  if (!this.ghost) {
    this.ghost = L.circleMarker(ll, { radius: 3, color: '#3b82f6', weight: 1, fillOpacity: .7, fillColor: '#3b82f6' });
    this.temp.addLayer(this.ghost);
  } else this.ghost.setLatLng(ll);
};

Draw._hideGhost = function () {
  if (this.ghost) { this.temp.removeLayer(this.ghost); this.ghost = null; }
};

Draw._updatePreview = function (ghostLL) {
  if (App.tool !== 'line' && App.tool !== 'polygon' && App.tool !== 'measure') return;
  const pts = this.points.slice();
  if (ghostLL) pts.push([ghostLL.lat, ghostLL.lng]);
  if (pts.length < 2) { if (this.preview) { this.temp.removeLayer(this.preview); this.preview = null; } return; }

  const isPoly = App.tool === 'polygon' || (App.tool === 'measure' && Measure.mode === 'area');
  const wantCls = isPoly ? 'polygon' : 'line';
  if (!this.preview || this._previewCls !== wantCls) {
    if (this.preview) this.temp.removeLayer(this.preview);
    const opts = { color: '#3b82f6', weight: 3, dashArray: '7 5', fillOpacity: .12 };
    this.preview = isPoly ? L.polygon(pts, opts) : L.polyline(pts, opts);
    this._previewCls = wantCls;
    this.temp.addLayer(this.preview);
  } else {
    this.preview.setLatLngs(pts);
  }
};

Draw._updateDragShape = function (ll) {
  this._clearDragShape();
  const s = this._dragStart;
  if (!s) return;
  if (App.tool === 'rect') {
    this._dragShape = L.rectangle(L.latLngBounds(s, ll), {
      color: '#3b82f6', weight: 2, dashArray: '6 4', fillOpacity: .12
    }).addTo(this.temp);
  } else {
    this._dragShape = L.circle(s, {
      radius: Coords.distance(s, ll),
      color: '#3b82f6', weight: 2, dashArray: '6 4', fillOpacity: .12
    }).addTo(this.temp);
  }
};

Draw._clearDragShape = function () {
  if (this._dragShape) { this.temp.removeLayer(this._dragShape); this._dragShape = null; }
};

/* ---------------- hintbalk ---------------- */
Draw._showHint = function (ghostLL) {
  const hint = U.$('#draw-hint');
  const txt = U.$('#draw-hint-text');
  const finishBtn = U.$('#draw-finish');
  const t = App.tool;
  if (t === 'select') { this._hideHint(); return; }

  let msg = '';
  let showFinish = false;

  if (t === 'point') {
    msg = '🖱️ Klik op de kaart om een markering te plaatsen · Esc = stoppen';
  } else if (t === 'line' || t === 'polygon' || t === 'measure') {
    const n = this.points.length;
    const need = t === 'polygon' || (t === 'measure' && Measure.mode === 'area') ? 3 : 2;
    let extra = '';
    if (t === 'measure') extra = ' · ' + Measure.liveText(this.points, ghostLL);
    else if (n >= 2) {
      const all = ghostLL ? this.points.concat([[ghostLL.lat, ghostLL.lng]]) : this.points;
      extra = ' · ' + Coords.formatDistance(Coords.pathLength(all), App.settings.units);
      if (t === 'polygon') extra += ' · ' + Coords.formatArea(Coords.polygonArea(all), App.settings.units);
    }
    msg = (t === 'measure' ? '📐 ' : '✏️ ') +
      'Klik om punten toe te voegen (' + n + '/' + (need === 3 ? '3+' : '2+') + ')' + extra +
      ' · Enter/dubbelklik = gereed · Backspace = punt terug';
    showFinish = n >= need;
  } else if (t === 'rect') {
    msg = '⬛ Sleep om een rechthoek te tekenen · Esc = stoppen';
  } else if (t === 'circle') {
    msg = '⭕ Sleep vanaf het middelpunt om een cirkel te tekenen · Esc = stoppen';
  }

  txt.textContent = msg;
  finishBtn.hidden = !showFinish;
  hint.hidden = false;
};

Draw._hideHint = function () {
  U.$('#draw-hint').hidden = true;
};

window.Draw = Draw;
})();
