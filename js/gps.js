/* ============================================================
   gps.js – eigen locatie (geolocation) + GPS-track opnemen
   ============================================================ */
(function () {
'use strict';

const U = window.Util;

const GPS = {
  marker: null,
  accuracyCircle: null,
  watchId: null,
  recording: false,
  paused: false,
  points: [],
  startedAt: 0,
  elapsedBase: 0,
  line: null,
  tickTimer: null,
  lastPointAt: 0
};

GPS.supported = function () {
  return 'geolocation' in navigator;
};

/* ---------------- mijn locatie (eenmalig / volgen) ---------------- */
GPS.locate = function (opts) {
  opts = opts || {};
  if (!this.supported()) {
    U.toast('GPS wordt niet ondersteund door deze browser', 'err');
    return;
  }
  U.toast('Locatie ophalen…');
  navigator.geolocation.getCurrentPosition(
    pos => this._show(pos, opts.fly !== false),
    err => this._error(err),
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
  );
};

GPS._error = function (err) {
  const msgs = {
    1: 'Locatie geweigerd – sta locatie toe in je browser (bij file:// of https nodig)',
    2: 'Locatie niet beschikbaar',
    3: 'Time-out bij het ophalen van de locatie'
  };
  U.toast(msgs[err.code] || 'Locatie kon niet worden opgehaald', 'err');
};

GPS._show = function (pos, fly) {
  const { latitude: lat, longitude: lng, accuracy } = pos.coords;
  const ll = [lat, lng];
  if (!this.marker) {
    this.marker = L.marker(ll, {
      icon: L.divIcon({ className: '', html: '<div class="me-dot pulsing"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }),
      zIndexOffset: 1000
    }).addTo(App.map);
    this.accuracyCircle = L.circle(ll, {
      radius: accuracy, color: '#3b82f6', weight: 1, fillOpacity: .12, fillColor: '#3b82f6'
    }).addTo(App.map);
  } else {
    this.marker.setLatLng(ll);
    this.accuracyCircle.setLatLng(ll).setRadius(accuracy);
  }
  if (fly) App.map.flyTo(ll, Math.max(App.map.getZoom(), 16), { duration: .8 });
  this._setNetGps(true);
  U.toast('Locatie gevonden (±' + Math.round(accuracy) + ' m)', 'ok');
};

GPS._setNetGps = function (on) {
  const el = document.getElementById('btn-locate');
  if (el) el.classList.toggle('on', !!on && !GPS.recording);
};

GPS.clearMarker = function () {
  if (this.marker) { App.map.removeLayer(this.marker); this.marker = null; }
  if (this.accuracyCircle) { App.map.removeLayer(this.accuracyCircle); this.accuracyCircle = null; }
  this._setNetGps(false);
};

/* ---------------- track opnemen ---------------- */
GPS.startRecording = function () {
  if (this.recording) return;
  if (!this.supported()) { U.toast('GPS wordt niet ondersteund', 'err'); return; }

  this.recording = true;
  this.paused = false;
  this.points = [];
  this.startedAt = Date.now();
  this.elapsedBase = 0;
  this.lastPointAt = 0;

  this.line = L.polyline([], { color: '#ef4444', weight: 4, opacity: .9 }).addTo(App.map);

  document.getElementById('record-panel').hidden = false;
  const btn = document.getElementById('btn-record');
  btn.classList.add('recording', 'on');

  this.watchId = navigator.geolocation.watchPosition(
    pos => this._onPos(pos),
    err => { this._error(err); this.stopRecording(true); },
    { enableHighAccuracy: true, maximumAge: 1000 }
  );

  this.tickTimer = setInterval(() => this._tick(), 5000);
  this._tick();
  U.toast('GPS-opname gestart – ga lopen of rijden', 'ok');
};

GPS._onPos = function (pos) {
  if (!this.recording || this.paused) return;
  const { latitude: lat, longitude: lng, accuracy } = pos.coords;
  const t = Date.now();

  // nauwkeurigheid filteren: slechte fix overslaan
  if (accuracy > 50 && this.points.length) return;

  const ll = [lat, lng];
  const last = this.points[this.points.length - 1];

  // minimaal 3 m of 3 s tussen punten
  if (last) {
    const d = Coords.distance(last, ll);
    const dt = t - this.lastPointAt;
    if (d < 3 && dt < 3000) return;
  }
  this.points.push(ll);
  this.lastPointAt = t;
  this.line.addLatLng(ll);

  if (!this.marker) this._show({ coords: { latitude: lat, longitude: lng, accuracy } }, false);
  else {
    this.marker.setLatLng(ll);
    this.accuracyCircle.setLatLng(ll).setRadius(accuracy);
  }
  this._updatePanel();
};

GPS._tick = function () {
  if (!this.recording) return;
  const secs = Math.floor((Date.now() - this.startedAt) / 1000);
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60;
  document.getElementById('rec-time').textContent =
    (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(s).padStart(2, '0');
};

GPS._updatePanel = function () {
  const dist = Coords.pathLength(this.points);
  document.getElementById('rec-dist').textContent = Coords.formatDistance(dist, App.settings.units);
  document.getElementById('rec-points').textContent = this.points.length + ' punten';
};

GPS.pauseRecording = function () {
  this.paused = !this.paused;
};

/** Stoppen met opslaan. cancel = direct verwijderen. */
GPS.stopRecording = function (cancel) {
  if (!this.recording) return;
  if (this.watchId != null) navigator.geolocation.clearWatch(this.watchId);
  clearInterval(this.tickTimer);
  this.recording = false;

  document.getElementById('btn-record').classList.remove('recording', 'on');
  document.getElementById('record-panel').hidden = true;

  const pts = this.points;
  const line = this.line;
  this.line = null;

  if (cancel || pts.length < 2) {
    if (line) App.map.removeLayer(line);
    if (pts.length < 2 && !cancel) U.toast('Te weinig GPS-punten om op te slaan', 'warn');
    this.points = [];
    return;
  }

  // opslaan-modal
  const dist = Coords.pathLength(pts);
  const html =
    '<p>Opname gestopt: <b>' + pts.length + ' punten</b>, ' +
    Coords.formatDistance(dist, App.settings.units) + ' afgelegd.</p>' +
    '<label>Naam van de track<input id="track-name" type="text" value="' +
    U.esc('GPS-track ' + new Date().toLocaleString('nl-NL')) + '"></label>';
  U.modal({
    title: 'GPS-track opslaan?',
    html,
    actions: [
      {
        label: 'Verwijderen', danger: true,
        onClick: () => { if (line) App.map.removeLayer(line); U.toast('Track verwijderd'); }
      },
      {
        label: 'Opslaan', primary: true,
        onClick: () => {
          const name = (document.getElementById('track-name') || {}).value || 'GPS-track';
          App.addFeature({ kind: 'line', latlngs: pts.slice(), color: '#ef4444', name, description: 'GPS-opname' });
          U.toast('Track opgeslagen (' + pts.length + ' punten)', 'ok');
        }
      }
    ],
    onClose: () => {
      // zonder expliciete keuze: bewaar niet, maar laat spoor op kaart verdwijnen
      if (line && line._map) App.map.removeLayer(line);
    }
  });
  this.points = [];
};

GPS.exportTrack = function () {
  const withLines = App.features.filter(f => f.kind === 'line');
  if (!withLines.length) { U.toast('Geen lijnen/tracks om te exporteren', 'warn'); return; }
  const gpx = GeoIO.toGPX(withLines, App.project.name);
  U.download(U.downloadName('tracks', 'gpx'), gpx, 'application/gpx+xml');
  U.toast('GPX gedownload', 'ok');
};

GPS.init = function () {
  document.getElementById('btn-locate').addEventListener('click', () => this.locate());
  document.getElementById('btn-record').addEventListener('click', () => {
    if (this.recording) this.stopRecording(false); else this.startRecording();
  });
  document.getElementById('rec-stop').addEventListener('click', () => this.stopRecording(false));
  document.getElementById('rec-cancel').addEventListener('click', () => this.stopRecording(true));
  if (!this.supported()) {
    document.getElementById('btn-locate').style.opacity = '.4';
    document.getElementById('btn-record').style.opacity = '.4';
  }
};

window.GPS = GPS;
})();
