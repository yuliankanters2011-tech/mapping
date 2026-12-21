/* ============================================================
   media.js – afbeeldingen en video's laden, koppelen en
   afspelen (beide vensters gebruiken dit).

   Bewerkvenster: bestanden kiezen/sleepen → eigen objectURL.
   Output-venster: ontvangt dezelfde URL's en bouwt eigen
   elementen (video speelt daar, de voorvertoning hier).
   ============================================================ */
(function (g) {
  'use strict';
  const Pj = g.Pj = g.Pj || {};
  const store = () => Pj.store;

  function newId() { return 'm' + Math.random().toString(36).slice(2, 9); }

  function makeImage(url) {
    const im = new Image();
    im.src = url;
    return im;
  }

  function makeVideo(url, muted, loop) {
    const v = document.createElement('video');
    v.muted = muted !== false;
    v.loop = loop !== false;
    v.playsInline = true;
    v.preload = 'auto';
    if (url) v.src = url;
    return v;
  }

  function applyAV(e) {
    if (e.el && e.type === 'video') {
      e.el.muted = e.muted !== false;
      e.el.loop = e.loop !== false;
    }
  }

  /* bestand → entry (belofte resolve't als de metadata binnen is) */
  function entryFromFile(file) {
    return new Promise((resolve, reject) => {
      const type = (file.type || '').startsWith('video') ? 'video' : 'image';
      const url = URL.createObjectURL(file);
      const e = {
        id: newId(), type: type, name: file.name,
        url: url, blob: file, dataURL: null,
        muted: true, loop: true,
        el: null, w: 0, h: 0, dur: 0
      };
      if (type === 'image') {
        const im = makeImage(url);
        im.onload = () => {
          e.w = im.naturalWidth; e.h = im.naturalHeight; e.el = im;
          if (file.size <= 2 * 1024 * 1024) {
            Pj.util.readAsDataURL(file).then(d => {
              e.dataURL = d;
              store().persistSoon();
            }).catch(() => {});
          }
          resolve(e);
        };
        im.onerror = () => reject(new Error('Afbeelding kon niet worden gelezen: ' + file.name));
      } else {
        const v = makeVideo(url, true, true);
        v.onloadedmetadata = () => {
          e.w = v.videoWidth; e.h = v.videoHeight;
          e.dur = isFinite(v.duration) ? v.duration : 0;
          e.el = v;
          resolve(e);
        };
        v.onerror = () => reject(new Error('Video kon niet worden gelezen: ' + file.name));
      }
    });
  }

  /* element bouwen bij een url (dataURL bij laden, objectURL bij sync) */
  function attachElement(e, url) {
    return new Promise(resolve => {
      if (e.type === 'image') {
        const im = new Image();
        im.onload = () => {
          e.w = im.naturalWidth; e.h = im.naturalHeight; e.el = im; resolve(e);
        };
        im.onerror = () => resolve(e);          // blijft placeholder
        im.src = url;
      } else {
        const v = makeVideo(url, e.muted, e.loop);
        v.onloadedmetadata = () => {
          e.w = v.videoWidth; e.h = v.videoHeight;
          e.dur = isFinite(v.duration) ? v.duration : 0;
          e.el = v;
          resolve(e);
        };
        v.onerror = () => resolve(e);
        v.src = url;
      }
    });
  }

  /* media vanuit projectbestand/autosave weer tot leven brengen */
  function hydrateAll() {
    const jobs = [];
    for (const e of store().media.values()) {
      if (e.el) continue;
      if (e.dataURL) jobs.push(attachElement(e, e.dataURL));
      else if (e.url) jobs.push(attachElement(e, e.url));
    }
    return Promise.all(jobs);
  }

  /* output-kant: entry van ontvangen media.
     Voorkeur: meegezonden Blob (altijd bruikbaar, ook als de
     objectURL van het andere venster niet laadt), dan dataURL,
     dan de originele url. */
  function adoptRemote(m) {
    if (!m || (!m.url && !m.blob && !m.dataURL)) return false;
    let url = null;
    try {
      if (m.blob) url = URL.createObjectURL(m.blob);
      else if (m.url) url = m.url;
      else url = m.dataURL;
    } catch (e) { url = m.dataURL || m.url || null; }
    if (!url) return false;

    let e = store().media.get(m.id);
    if (e && e.url === url && e.el) {
      e.muted = m.muted !== false;
      e.loop = m.loop !== false;
      applyAV(e);
      return false;                            // al actueel
    }
    e = {
      id: m.id, type: m.type, name: m.name,
      url: url, blob: null, dataURL: m.dataURL || null,
      muted: m.muted !== false, loop: m.loop !== false,
      el: null, w: 0, h: 0, dur: 0, born: Date.now()
    };
    store().media.set(m.id, e);
    attachElement(e, url);
    return true;
  }

  /* ---------------- koppelen aan oppervlakken (edit) ---------------- */

  /* file koppelen aan surf; bestaande media (ook gedeeld) wordt vervangen */
  function attachToSurface(surf, file) {
    return entryFromFile(file).then(neu => {
      const bestaand = surf.media ? store().media.get(surf.media) : null;
      if (bestaand) {
        /* content vervangen, id behouden (gedeelde koppelingen wisselen mee) */
        bestaand.type = neu.type;
        bestaand.name = neu.name;
        bestaand.url = neu.url;
        bestaand.blob = neu.blob;
        bestaand.dataURL = neu.dataURL;
        bestaand.el = neu.el;
        bestaand.w = neu.w; bestaand.h = neu.h; bestaand.dur = neu.dur;
        bestaand.muted = true; bestaand.loop = true;
        if (bestaand.el && bestaand.type === 'video') bestaand.el.pause();
        store().commitMedia();
        return bestaand;
      }
      store().media.set(neu.id, neu);
      surf.media = neu.id;
      store().commitMedia();
      return neu;
    });
  }

  /* media van een oppervlak loskoppelen (entry blijft tot niemand 'm gebruikt) */
  function detach(surf) {
    const id = surf.media;
    surf.media = null;
    if (id && !store().state.surfaces.some(s => s.media === id)) {
      const e = store().media.get(id);
      if (e && e.el && e.type === 'video') { try { e.el.pause(); } catch (err) {} }
      store().media.delete(id);
    }
    store().commitMedia();
  }

  /* ---------------- afspelen ---------------- */

  /* play() met nette terugval: autoplay-beleid kan het blokkeren
     zodra geluid aan staat → één herprobeer zodra de video klaar is */
  function playSafe(v) {
    let p;
    try { p = v.play(); } catch (e) { p = null; }
    if (p && p.catch) {
      p.catch(() => {
        const retry = () => { try { v.play(); } catch (e) {} };
        v.addEventListener('canplay', retry, { once: true });
        setTimeout(() => { if (v.paused) retry(); }, 600);
      });
    }
  }

  function localOp(id, op, time) {
    const e = store().media.get(id);
    if (!e || !e.el || e.type !== 'video') return;
    const v = e.el;
    if (op === 'play') {
      if (time != null && Math.abs(v.currentTime - time) > 0.05) {
        try { v.currentTime = time; } catch (err) {}
      }
      v.muted = e.muted !== false;
      v.loop = e.loop !== false;
      playSafe(v);
      store().send({ t: 'vid', id: id, op: 'play', time: v.currentTime });
    } else if (op === 'pause') {
      v.pause();
      store().send({ t: 'vid', id: id, op: 'pause', time: v.currentTime });
    }
  }

  /* output-kant: uitvoeren wat de edit stuurt */
  function remoteOp(msg) {
    const e = store().media.get(msg.id);
    if (!e || !e.el || e.type !== 'video') return;
    const v = e.el;
    if (msg.op === 'play') {
      if (msg.time != null && Math.abs(v.currentTime - msg.time) > 0.05) {
        try { v.currentTime = msg.time; } catch (err) {}
      }
      v.muted = e.muted !== false;
      v.loop = e.loop !== false;
      playSafe(v);
    } else if (msg.op === 'pause') {
      v.pause();
    } else if (msg.op === 'sync') {
      if (msg.time != null && !v.paused &&
          Math.abs(v.currentTime - msg.time) > 0.35 && !v.seeking) {
        try { v.currentTime = msg.time; } catch (err) {}
      }
    }
  }

  /* drift-correctie terwijl beide kanten spelen (edit roept dit aan) */
  function syncTick() {
    for (const e of store().media.values()) {
      if (e.type === 'video' && e.el && !e.el.paused && !e.el.seeking) {
        store().send({ t: 'vid', id: e.id, op: 'sync', time: e.el.currentTime });
      }
    }
  }

  function anyPlaying() {
    for (const e of store().media.values()) {
      if (e.el && e.type === 'video' && !e.el.paused) return true;
    }
    return false;
  }

  /* ---------------- testpatroon (kalibratie zonder bestand) ---------------- */

  /* Tekent een kalibreerpatroon op een canvas: kleurbalken, raster,
     cirkels, kruis en hoekmarkeringen – ideaal om de projector uit
     te lijnen zonder een mediabestand te zoeken. */
  function makeTestPatternCanvas() {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 1024;
    const x = c.getContext('2d');
    if (!x) return c;

    x.fillStyle = '#101318';
    x.fillRect(0, 0, 1024, 1024);

    /* kleurbalken bovenaan */
    const bars = ['#ffffff', '#ffff00', '#00ffff', '#00ff00',
                  '#ff00ff', '#ff0000', '#0000ff', '#000000'];
    for (let i = 0; i < bars.length; i++) {
      x.fillStyle = bars[i];
      x.fillRect(i * 128, 0, 128, 96);
    }

    /* raster */
    x.strokeStyle = 'rgba(255,255,255,.28)';
    x.lineWidth = 1;
    for (let i = 0; i <= 1024; i += 64) {
      x.beginPath(); x.moveTo(i, 96); x.lineTo(i, 1024); x.stroke();
      x.beginPath(); x.moveTo(0, 96 + i * 0.9); x.lineTo(1024, 96 + i * 0.9); x.stroke();
    }
    x.strokeStyle = 'rgba(255,255,255,.55)';
    for (let i = 0; i <= 1024; i += 256) {
      x.beginPath(); x.moveTo(i, 96); x.lineTo(i, 1024); x.stroke();
    }

    /* concentrische cirkels */
    x.strokeStyle = '#4da3ff';
    x.lineWidth = 3;
    for (let r = 80; r <= 400; r += 80) {
      x.beginPath(); x.arc(512, 560, r, 0, Math.PI * 2); x.stroke();
    }

    /* kruis in het midden */
    x.strokeStyle = '#ff5c68';
    x.lineWidth = 4;
    x.beginPath(); x.moveTo(512, 140); x.lineTo(512, 980); x.stroke();
    x.beginPath(); x.moveTo(100, 560); x.lineTo(924, 560); x.stroke();

    /* hoekmarkeringen */
    x.strokeStyle = '#ffffff';
    x.lineWidth = 6;
    const m = 40, L = 120;
    [[m, m, 1, 1], [1024 - m, m, -1, 1],
     [1024 - m, 1024 - m, -1, -1], [m, 1024 - m, 1, -1]].forEach(([cx, cy, sx, sy]) => {
      x.beginPath(); x.moveTo(cx, cy + sy * L); x.lineTo(cx, cy); x.lineTo(cx + sx * L, cy); x.stroke();
    });

    /* tekst */
    x.fillStyle = '#ffffff';
    x.font = '700 56px system-ui, sans-serif';
    x.textAlign = 'center';
    x.fillText('PROJECTIE TEST', 512, 190);
    x.font = '500 32px system-ui, sans-serif';
    x.fillText('1024 × 1024  ·  lijn uit, hoeken schuiven', 512, 240);

    return c;
  }

  function addTestPattern(surf) {
    const c = makeTestPatternCanvas();
    const e = {
      id: newId(), type: 'image', name: 'Testpatroon',
      url: null, blob: null, dataURL: null,
      muted: true, loop: true,
      el: c, w: c.width, h: c.height, dur: 0, born: Date.now()
    };
    try { e.dataURL = c.toDataURL('image/png'); } catch (err) { /* jsdom */ }
    store().media.set(e.id, e);
    surf.media = e.id;
    store().commitMedia();
    return e;
  }

  Pj.media = {
    entryFromFile, attachToSurface, detach,
    hydrateAll, adoptRemote, attachElement,
    localOp, remoteOp, syncTick, anyPlaying, applyAV,
    addTestPattern, makeTestPatternCanvas, playSafe
  };
})(typeof window !== 'undefined' ? window : globalThis);
