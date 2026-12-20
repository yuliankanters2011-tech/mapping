/* ============================================================
   files.js – importeren/exporteren van bestanden + print
   ============================================================ */
(function () {
'use strict';

const U = window.Util;

const Files = {};

/* ---------------- importeren ---------------- */
Files.importText = function (text, filename) {
  let result;
  try {
    result = GeoIO.importAny(text, filename);
  } catch (e) {
    U.toast('Import mislukt: ' + e.message, 'err');
    return;
  }
  const n = App.importFeatures(result.features);
  if (n === 0) {
    U.toast('Geen herkenbare objecten gevonden in ' + (filename || 'bestand'), 'warn');
    return;
  }
  Render.fitAll();
  U.toast(n + ' object(en) geïmporteerd uit ' + result.format, 'ok');
};

Files.importFile = function (file) {
  U.readFileText(file)
    .then(text => this.importText(text, file.name))
    .catch(err => U.toast('Leesfout: ' + err.message, 'err'));
};

Files.openPicker = function () {
  U.pickFile('.geojson,.json,.kml,.gpx,.xml,text/plain,application/json', f => this.importFile(f));
};

/* ---------------- projectbestand ---------------- */
Files.saveProject = function () {
  const data = App.saveProject({ toStorage: true }) || App.serialize();
  U.download(U.downloadName(safeName(App.project.name), 'map.json'),
    JSON.stringify(data, null, 2), 'application/json');
  U.toast('Projectbestand gedownload (en lokaal bewaard)', 'ok');
};

Files.openProject = function () {
  U.pickFile('.json,.map.json,application/json', async f => {
    try {
      const data = JSON.parse(await U.readFileText(f));
      if (data.app !== 'mapping-portable' && !Array.isArray(data.features)) {
        U.toast('Dit lijkt geen Mapping-projectbestand', 'err');
        return;
      }
      if (App.features.length) {
        const ok = await U.confirmDialog('Huidige project vervangen door "' + (data.name || f.name) + '"?');
        if (!ok) return;
      }
      App.loadFromFileData(data);
      if (data.view) App.map.setView(data.view.center, data.view.zoom, { animate: false });
      else Render.fitAll();
      UI.syncProjectUI();
    } catch (e) {
      U.toast('Project openen mislukt: ' + e.message, 'err');
    }
  });
};

/* ---------------- exports ---------------- */
Files.exportGeoJSON = function () {
  if (!App.features.length) { U.toast('Geen objecten om te exporteren', 'warn'); return; }
  U.download(U.downloadName(safeName(App.project.name), 'geojson'),
    GeoIO.toGeoJSONString(App.features), 'application/geo+json');
  U.toast('GeoJSON gedownload', 'ok');
};

Files.exportKML = function () {
  if (!App.features.length) { U.toast('Geen objecten om te exporteren', 'warn'); return; }
  U.download(U.downloadName(safeName(App.project.name), 'kml'),
    GeoIO.toKML(App.features, App.project.name), 'application/vnd.google-earth.kml+xml');
  U.toast('KML gedownload (opent in Google Earth)', 'ok');
};

Files.exportGPX = function () {
  if (!App.features.length) { U.toast('Geen objecten om te exporteren', 'warn'); return; }
  U.download(U.downloadName(safeName(App.project.name), 'gpx'),
    GeoIO.toGPX(App.features, App.project.name), 'application/gpx+xml');
  U.toast('GPX gedownload (opent in je GPS/toestel)', 'ok');
};

/* ---------------- print / PDF ---------------- */
Files.print = function () {
  const d = new Date();
  document.getElementById('print-title').textContent = 'Mapping – ' + App.project.name;
  document.getElementById('print-meta').textContent =
    d.toLocaleString('nl-NL') + ' · ' + App.features.length + ' objecten · ' +
    (Basemaps.current ? Basemaps.current.name : '');
  // even wachten zodat kaart goed gerenderd is
  U.toast('Printvenster openen… (kies "Opslaan als PDF")', '', 2500);
  setTimeout(() => window.print(), 250);
};

/* ---------------- slepen & neerzetten ---------------- */
Files.initDragDrop = function () {
  const overlay = document.getElementById('drag-overlay');
  let depth = 0;

  const isFileDrag = e => {
    const dt = e.dataTransfer;
    if (!dt) return false;
    const types = dt.types || [];
    return Array.from(types).includes('Files');
  };

  window.addEventListener('dragenter', e => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    depth++;
    overlay.hidden = false;
  });
  window.addEventListener('dragover', e => {
    if (isFileDrag(e)) e.preventDefault();
  });
  window.addEventListener('dragleave', e => {
    if (!isFileDrag(e)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) overlay.hidden = true;
  });
  window.addEventListener('drop', e => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    depth = 0;
    overlay.hidden = true;
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (!f) return;
    if (/\.map\.json$|\.json$/i.test(f.name)) {
      // projectbestand of GeoJSON? eerst als project proberen
      U.readFileText(f).then(text => {
        let data = null;
        try { data = JSON.parse(text); } catch (err) { data = null; }
        if (data && data.app === 'mapping-portable') {
          if (App.features.length) {
            U.confirmDialog('Huidige project vervangen door "' + (data.name || f.name) + '"?').then(ok => {
              if (ok) {
                App.loadFromFileData(data);
                UI.syncProjectUI();
              }
            });
          } else {
            App.loadFromFileData(data);
            UI.syncProjectUI();
          }
        } else {
          this.importText(text, f.name);
        }
      }).catch(err => U.toast('Leesfout: ' + err.message, 'err'));
    } else {
      this.importFile(f);
    }
  });
};

function safeName(n) {
  return (n || 'mapping').replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '') || 'mapping';
}

Files.init = function () {
  document.getElementById('btn-import').addEventListener('click', () => this.openPicker());
  document.getElementById('btn-export').addEventListener('click', () => this.exportMenu());
  document.getElementById('btn-print').addEventListener('click', () => this.print());

  document.getElementById('prj-save').addEventListener('click', () => this.saveProject());
  document.getElementById('prj-open').addEventListener('click', () => this.openProject());
  document.getElementById('prj-export-geojson').addEventListener('click', () => this.exportGeoJSON());
  document.getElementById('prj-export-gpx').addEventListener('click', () => this.exportGPX());
  document.getElementById('prj-export-kml').addEventListener('click', () => this.exportKML());
  document.getElementById('prj-print').addEventListener('click', () => this.print());

  this.initDragDrop();
};

Files.exportMenu = function () {
  U.modal({
    title: 'Exporteren',
    html:
      '<p class="muted">Kies hoe je je werk wilt bewaren of delen.</p>' +
      '<div class="btn-col">' +
      '<button class="btn full" data-x="project">💾 Projectbestand (.map.json) – alles bewaren</button>' +
      '<button class="btn full" data-x="geojson">📐 GeoJSON – voor QGIS & webkaarten</button>' +
      '<button class="btn full" data-x="gpx">🛰️ GPX – tracks &amp; waypoints voor GPS</button>' +
      '<button class="btn full" data-x="kml">🌍 KML – voor Google Earth</button>' +
      '<button class="btn full" data-x="print">🖨️ Afdrukken / PDF</button>' +
      '</div>',
    actions: [{ label: 'Sluiten' }]
  });
  document.querySelectorAll('#modal-body [data-x]').forEach(b => {
    b.addEventListener('click', () => {
      const x = b.dataset.x;
      U.closeModal();
      setTimeout(() => {
        if (x === 'project') Files.saveProject();
        else if (x === 'geojson') Files.exportGeoJSON();
        else if (x === 'gpx') Files.exportGPX();
        else if (x === 'kml') Files.exportKML();
        else if (x === 'print') Files.print();
      }, 60);
    });
  });
};

window.Files = Files;
})();
