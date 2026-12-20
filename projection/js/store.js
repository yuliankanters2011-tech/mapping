/* ============================================================
   store.js – staat, media-register en venster-synchronisatie

   Bewerkvenster = bron van waarheid. Elke wijziging gaat als
   bericht naar het output-venster via BroadcastChannel, met
   localStorage als terugvalpad (zelfde herkomst op file://).

   Berichten: state / media / vid / blackout / hello / needMedia
   ============================================================ */
(function (g) {
  'use strict';
  const Pj = g.Pj = g.Pj || {};

  const LS_PROJECT = 'projectie.project';
  const LS_MSG = 'projectie.msg';
  const DATAURL_CAP = 2 * 1024 * 1024;   // afbeeldingen >2 MB niet in autosave

  let role = 'edit';                     // 'edit' of 'output'
  let state = defaults();
  let epoch = newEpoch();                // verandert bij elke paginalaad (edit)
  const media = new Map();               // id → {id,type,name,url,blob,dataURL,el,…}
  const subs = [];
  const seen = new Set();                // dubbele berichten (BC én storage)
  const seenOrder = [];
  let lastEditEpoch = null;
  let persistT = null;

  function defaults() {
    return {
      v: 1,
      output: { width: 1920, height: 1080, bg: 'black' },
      blackout: false,
      surfaces: [],
      seq: 1
    };
  }

  function newEpoch() {
    return 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  const chan = (typeof BroadcastChannel !== 'undefined')
    ? new BroadcastChannel('projectie') : null;

  /* ---------------- berichten ---------------- */

  function send(msg) {
    msg.mid = epoch + ':' + Math.random().toString(36).slice(2, 9);
    msg.from = role;
    if (chan) { try { chan.postMessage(msg); } catch (e) { /* storage valt terug */ } }
    try { localStorage.setItem(LS_MSG, JSON.stringify(msg)); } catch (e) { /* vol */ }
  }

  function receive(msg) {
    if (!msg || !msg.mid || msg.from === role) return;
    if (seen.has(msg.mid)) return;
    seen.add(msg.mid);
    seenOrder.push(msg.mid);
    if (seenOrder.length > 300) seen.delete(seenOrder.shift());

    if (role === 'output') {
      if (msg.t === 'state') {
        const epochWissel = lastEditEpoch !== msg.epoch;
        lastEditEpoch = msg.epoch;
        state = msg.state;
        if (epochWissel) send({ t: 'needMedia' });   // nieuwe edit-lading → media opnieuw sturen
        notify('remote');
      } else if (msg.t === 'media') {
        let beland = false;
        for (const m of (msg.items || [])) {
          if (Pj.media.adoptRemote(m)) beland = true;
        }
        if (beland) notify('media');
      } else if (msg.t === 'vid') {
        Pj.media.remoteOp(msg);
      } else if (msg.t === 'blackout') {
        state.blackout = !!msg.v;
        notify('blackout');
      }
    } else {
      /* edit-kant: output vraagt om synchronisatie */
      if (msg.t === 'hello') {
        send({ t: 'state', epoch: epoch, state: serialize() });
        sendMedia();
      } else if (msg.t === 'needMedia') {
        sendMedia();
      } else if (msg.t === 'blackout') {
        state.blackout = !!msg.v;
        notify('blackout');
      }
    }
  }

  function serialize() {
    return JSON.parse(JSON.stringify(state));
  }

  /* ---------------- wijzigingen (edit) ---------------- */

  function commit(reason) {
    if (role !== 'edit') return;
    persistSoon();
    send({ t: 'state', epoch: epoch, state: serialize() });
    notify(reason || 'change');
  }

  function sendMedia() {
    const items = [];
    for (const e of media.values()) {
      if (!e.url) continue;
      items.push({ id: e.id, type: e.type, name: e.name, url: e.url,
                   muted: e.muted !== false, loop: e.loop !== false });
    }
    send({ t: 'media', items: items });
  }

  function commitMedia() {
    if (role !== 'edit') return;
    persistSoon();
    sendMedia();
    commit('media');
  }

  function toggleBlackout() {
    state.blackout = !state.blackout;
    send({ t: 'blackout', v: state.blackout });
    notify('blackout');
    if (role === 'edit') persistSoon();
  }

  /* ---------------- oppervlakken ---------------- */

  function addSurface(opts) {
    opts = opts || {};
    const w = state.output.width, h = state.output.height;
    const sw = opts.w || Math.round(w * 0.4);
    const sh = opts.h || Math.round(h * 0.4);
    const x = opts.x != null ? opts.x : Math.round((w - sw) / 2);
    const y = opts.y != null ? opts.y : Math.round((h - sh) / 2);
    const s = {
      id: 's' + (state.seq++),
      name: opts.name || ('Oppervlak ' + (state.surfaces.length + 1)),
      visible: true,
      opacity: 1,
      composite: 'source-over',
      mesh: 8,
      tex: { rot: 0, flipX: false, flipY: false },
      media: null,
      corners: [
        { x: x, y: y },
        { x: x + sw, y: y },
        { x: x + sw, y: y + sh },
        { x: x, y: y + sh }
      ]
    };
    state.surfaces.push(s);
    return s;
  }

  function getSurface(id) {
    return state.surfaces.find(s => s.id === id) || null;
  }

  function removeSurface(id) {
    const i = state.surfaces.findIndex(s => s.id === id);
    if (i < 0) return null;
    const s = state.surfaces.splice(i, 1)[0];
    return s;
  }

  function duplicateSurface(id) {
    const src = getSurface(id);
    if (!src) return null;
    const copy = JSON.parse(JSON.stringify(src));
    copy.id = 's' + (state.seq++);
    copy.name = src.name + ' (kopie)';
    const off = 24;
    for (const c of copy.corners) { c.x += off; c.y += off; }
    const i = state.surfaces.indexOf(src);
    state.surfaces.splice(i + 1, 0, copy);
    return copy;
  }

  function moveOrder(id, dir) {
    const i = state.surfaces.findIndex(s => s.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= state.surfaces.length) return;
    const t = state.surfaces[i];
    state.surfaces[i] = state.surfaces[j];
    state.surfaces[j] = t;
  }

  /* ---------------- opslaan / laden (edit) ---------------- */

  function persistSoon() {
    if (role !== 'edit') return;
    clearTimeout(persistT);
    persistT = setTimeout(persist, 400);
  }

  function persist() {
    if (role !== 'edit') return;
    try {
      const snap = { state: serialize(), media: [] };
      for (const e of media.values()) {
        const m = { id: e.id, type: e.type, name: e.name,
                    muted: e.muted !== false, loop: e.loop !== false };
        if (e.type === 'image' && e.dataURL) m.dataURL = e.dataURL;
        snap.media.push(m);
      }
      localStorage.setItem(LS_PROJECT, JSON.stringify(snap));
    } catch (e) { /* quota of private mode – vooruitgang niet erg */ }
  }

  function restore() {
    let raw = null;
    try { raw = localStorage.getItem(LS_PROJECT); } catch (e) { return false; }
    if (!raw) return false;
    try {
      const snap = JSON.parse(raw);
      if (!snap.state || snap.state.v !== 1) return false;
      state = snap.state;
      state.blackout = false;              // nooit zwart bij het starten
      if (!state.output) state.output = defaults().output;
      media.clear();
      for (const m of (snap.media || [])) {
        media.set(m.id, {
          id: m.id, type: m.type, name: m.name,
          muted: m.muted !== false, loop: m.loop !== false,
          url: null, blob: null, dataURL: m.dataURL || null,
          el: null, w: 0, h: 0, dur: 0, pending: true
        });
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  /* vervang alles door een geopend projectbestand */
  function replaceProject(snap) {
    state = snap.state;
    state.blackout = false;
    if (!state.output) state.output = defaults().output;
    if (!state.seq) state.seq = 1 + state.surfaces.length;
    media.clear();
    for (const m of (snap.media || [])) {
      media.set(m.id, {
        id: m.id, type: m.type, name: m.name,
        muted: m.muted !== false, loop: m.loop !== false,
        url: null, blob: null, dataURL: m.dataURL || null,
        el: null, w: 0, h: 0, dur: 0, pending: true
      });
    }
    epoch = newEpoch();                   // output merkt de wissel en vraagt media
  }

  /* ---------------- rol / init / abonnementen ---------------- */

  function setRole(r) { role = r; }

  function init() {
    if (chan) chan.onmessage = e => receive(e.data);
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', e => {
        if (e.key === LS_MSG && e.newValue) {
          try { receive(JSON.parse(e.newValue)); } catch (err) { /* korrel */ }
        }
      });
    }
  }

  function notify(reason) {
    for (const fn of subs) {
      try { fn(reason); } catch (e) { console.error(e); }
    }
  }

  function subscribe(fn) { subs.push(fn); }

  Pj.store = {
    get state() { return state; },
    get role() { return role; },
    get epoch() { return epoch; },
    media,
    defaults,
    init, setRole, subscribe, notify,
    serialize, commit, commitMedia, send, sendMedia, receive,
    restore, persistSoon,
    persistNow() { clearTimeout(persistT); persist(); },
    replaceProject, toggleBlackout,
    addSurface, getSurface, removeSurface, duplicateSurface, moveOrder,
    bumpEpoch() { epoch = newEpoch(); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
