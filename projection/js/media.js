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

  /* output-kant: entry van een ontvangen url (nieuw of verversen) */
  function adoptRemote(m) {
    if (!m || !m.url) return false;
    let e = store().media.get(m.id);
    if (e && e.url === m.url && e.el) {
      e.muted = m.muted !== false;
      e.loop = m.loop !== false;
      applyAV(e);
      return false;                            // al actueel
    }
    e = {
      id: m.id, type: m.type, name: m.name,
      url: m.url, blob: null, dataURL: null,
      muted: m.muted !== false, loop: m.loop !== false,
      el: null, w: 0, h: 0, dur: 0
    };
    store().media.set(m.id, e);
    attachElement(e, m.url);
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
      const p = v.play();
      if (p && p.catch) p.catch(() => {});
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
      const p = v.play();
      if (p && p.catch) p.catch(() => {});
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

  Pj.media = {
    entryFromFile, attachToSurface, detach,
    hydrateAll, adoptRemote, attachElement,
    localOp, remoteOp, syncTick, anyPlaying, applyAV
  };
})(typeof window !== 'undefined' ? window : globalThis);
