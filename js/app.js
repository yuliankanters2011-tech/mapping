/* ============================================================
   app.js – start de applicatie: kaart aanmaken, modules
   initialiseren, opgeslagen project herstellen
   ============================================================ */
(function () {
'use strict';

const U = window.Util;

function boot() {
  /* instellingen laden vóór de kaart */
  App.loadSettings();

  /* kaart aanmaken – standaardpositie: Dongen (NL) */
  const map = L.map('map', {
    center: [51.6261, 4.9359],   // Dongen (NL)
    zoom: 13,
    zoomControl: false,
    doubleClickZoom: true,
    worldCopyJump: true,
    attributionControl: true,
    preferCanvas: false,
    zoomSnap: 0.5
  });

  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.control.scale({ metric: true, imperial: false, position: 'bottomleft' }).addTo(map);
  L.control.attribution({ position: 'bottomright', prefix: false }).addTo(map);

  App.map = map;

  /* modules initialiseren */
  Basemaps.init(map);
  Render.init(map);
  Draw.init(map);
  Measure.init();
  GPS.init();
  Search.init();
  Files.init();
  UI.init();

  /* achtergrondlaag kiezen (opgeslagen of standaard) */
  let baseId = App.project.baseLayerId || 'osm';
  if (baseId === 'offline' && !(window.OFFLINE_MANIFEST && window.OFFLINE_MANIFEST.tileCount)) {
    baseId = 'osm';
  }
  if (!Basemaps.getDefs().find(d => d.id === baseId)) baseId = 'osm';
  Basemaps.setBase(baseId, { silent: true });

  /* opgeslagen project herstellen */
  const restored = App.loadStored();
  if (restored) {
    UI.syncProjectUI();
    U.toast('Opgeslagen project hersteld: ' + App.project.name, 'ok', 2600);
  } else {
    UI.renderBasemaps();
    U.toast('Welkom! Druk op ? voor hulp en sneltoetsen', '', 5000);
  }

  /* eerste telling */
  UI.renderList();
  UI.renderStats();
  UI.applyFormatUI();
  document.getElementById('st-zoom').textContent = 'z ' + map.getZoom();

  /* online/offline wissel in de gaten houden */
  window.addEventListener('online', () => Basemaps.updateNetStatus());
  window.addEventListener('offline', () => {
    Basemaps.updateNetStatus();
    window.Util.toast('Geen internetverbinding – offline tegels blijven werken', 'warn', 4500);
  });

  /* waarschuwing bij sluiten met niet-opgeslagen export */
  window.addEventListener('beforeunload', e => {
    if (App.features.length && !App.settings.autosave) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  console.log('%cMapping %c— portable kaartsoftware klaar',
    'color:#60a5fa;font-weight:bold', 'color:inherit');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
})();
