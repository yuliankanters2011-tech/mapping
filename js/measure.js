/* ============================================================
   measure.js – meten van afstand en oppervlak
   ============================================================ */
(function () {
'use strict';

const U = window.Util;

const Measure = {
  mode: 'distance',      // 'distance' | 'area'
  final: null,           // { mode, points, distance, area }
  saved: false
};

Measure.onToolChange = function (tool) {
  const badge = U.$('#measure-badge');
  if (tool === 'measure') {
    badge.hidden = false;
    if (!this.final) this._renderEmpty();
    Draw._showHint();
  } else {
    badge.hidden = true;
    if (tool === 'select' && this.final && !this.saved) {
      // laat meting staan zolang er niet opnieuw getekend wordt
      badge.hidden = false;
    }
  }
};

Measure.setMode = function (mode) {
  this.mode = mode;
  // bestaande punten van Draw hergebruiken bij moduswissel
  this._renderEmpty();
  Draw.points = [];
  Draw._clearPreview();
  Draw._drawAllVertices();
  Draw._showHint();
  this._updateModeButtons();
};

Measure._updateModeButtons = function () {
  const a = document.getElementById('mm-distance');
  const b = document.getElementById('mm-area');
  if (a) a.classList.toggle('active', this.mode === 'distance');
  if (b) b.classList.toggle('active', this.mode === 'area');
};

Measure.liveText = function (points, ghostLL) {
  const all = ghostLL ? points.concat([[ghostLL.lat, ghostLL.lng]]) : points.slice();
  const units = App.settings.units;
  if (this.mode === 'area') {
    if (all.length < 3) return 'oppervlak: ' + (all.length) + '/3 punten';
    return Coords.formatArea(Coords.polygonArea(all), units);
  }
  if (all.length < 2) return 'afstand: 1/2 punten';
  return Coords.formatDistance(Coords.pathLength(all), units);
};

Measure.complete = function (points) {
  const units = App.settings.units;
  const area = points.length >= 3 ? Coords.polygonArea(points) : 0;
  const dist = Coords.pathLength(points);
  this.final = {
    mode: this.mode,
    points,
    area,
    distance: dist
  };
  this.saved = false;

  const val = document.getElementById('measure-value');
  const saveBtn = document.getElementById('measure-save');
  val.innerHTML =
    '<div class="conv-tabs" style="margin-bottom:6px">' +
      '<button class="btn mini' + (this.mode === 'distance' ? ' active' : '') + '" id="mm-distance">Afstand</button>' +
      '<button class="btn mini' + (this.mode === 'area' ? ' active' : '') + '" id="mm-area">Oppervlak</button>' +
    '</div>' +
    (this.mode === 'distance'
      ? '📏 ' + Coords.formatDistance(dist, units)
      : '⬡ ' + Coords.formatArea(area, units)) +
    (this.mode === 'distance' && points.length > 2
      ? '<div style="font-size:.72em;color:var(--muted);font-weight:400">totaal incl. bochten</div>' : '');

  saveBtn.hidden = false;
  saveBtn.textContent = 'Opslaan als object';
  document.getElementById('measure-badge').hidden = false;
  this._bindModeButtons();
};

Measure._renderEmpty = function () {
  const val = document.getElementById('measure-value');
  if (!val) return;
  val.innerHTML =
    '<div class="conv-tabs" style="margin-bottom:6px">' +
      '<button class="btn mini' + (this.mode === 'distance' ? ' active' : '') + '" id="mm-distance">Afstand</button>' +
      '<button class="btn mini' + (this.mode === 'area' ? ' active' : '') + '" id="mm-area">Oppervlak</button>' +
    '</div>' +
    '<div style="font-size:.8em;color:var(--muted);font-weight:400">Klik op de kaart om te beginnen</div>';
  document.getElementById('measure-save').hidden = true;
  document.getElementById('measure-badge').hidden = false;
  this.final = null;
  this._bindModeButtons();
};

Measure._bindModeButtons = function () {
  const a = document.getElementById('mm-distance');
  const b = document.getElementById('mm-area');
  if (a) a.onclick = () => { if (this.mode !== 'distance') this.setMode('distance'); };
  if (b) b.onclick = () => { if (this.mode !== 'area') this.setMode('area'); };
};

Measure.save = function () {
  if (!this.final || this.saved) return;
  const pts = this.final.points;
  const units = App.settings.units;
  let name;
  if (this.final.mode === 'distance') {
    name = 'Meting ' + Coords.formatDistance(this.final.distance, units);
    App.addFeature({ kind: 'line', latlngs: pts.slice(), color: '#f59e0b', name });
  } else {
    name = 'Meting ' + Coords.formatArea(this.final.area, units);
    App.addFeature({ kind: 'polygon', latlngs: pts.slice(), color: '#f59e0b', name });
  }
  this.saved = true;
  document.getElementById('measure-save').hidden = true;
  U.toast('Meting opgeslagen als object', 'ok');
};

Measure.clear = function () {
  this.final = null;
  this.saved = false;
  Draw.points = [];
  Draw._clearPreview();
  this._renderEmpty();
  Draw._showHint();
};

Measure.init = function () {
  document.getElementById('measure-save').addEventListener('click', () => this.save());
  document.getElementById('measure-clear').addEventListener('click', () => this.clear());
  this._bindModeButtons();
};

window.Measure = Measure;
})();
