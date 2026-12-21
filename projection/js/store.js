/* ============================================================
   store.js – staat, media-register en venster-synchronisatie

   Bewerkvenster = bron van waarheid. Elke wijziging gaat naar het
   output-venster via DRIE kanalen (zelfde bericht, zelfde mid,
   dedup aan de ontvangende kant):
     1. directe venster-reference (postMessage) – betrouwbaarst,
        kan ook Blobs (media) meesturen
     2. BroadcastChannel
     3. localStorage 'storage'-event (terugval)

   Berichten: state / media / vid / blackout / hello / needMedia
   ============================================================ */
(function (g) {
  'use strict';
  const Pj = g.Pj = g.Pj || {};

  const LS_PROJECT = 'projectie.project';
  const LS_MSG = 'projectie.msg';
  const CH = 'projectie';               // kanaal-merkteken in elk bericht

  let role = 'edit';                     // 'edit' of 'output'
  let state = defaults();
  let epoch = newEpoch();                // verandert bij elke paginalaad (edit)
  const media = new Map();               // id → {id,type,name,url,blob,dataURL,el,…}
  const subs = [];
  const seen = new Set();                // dubbele berichten (over alle kanalen)
  const seenOrder = [];
  let lastEditEpoch = null;
  let persistT = null;
  let outWin = null;                     // edit-kant: het output-venster
  let lastContact = 0;                   // output-kant: laatste bericht van edit
  const history = [];                    // undo-stack (geserialiseerde staten)
  let lastUndoSnap = null;               // voorkomt dubbele snapshots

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

  function stripBlobs(msg) {
    if (msg.t !== 'media') return msg;
    const c = Object.assign({}, msg);
    c.items = (msg.items || []).map(it => {
      const o = Object.assign({}, it);
      delete o.blob;                     // Blobs kunnen niet naar JSON
      return o;
    });
    return c;
  }

  function tryDirect(msg) {
    try {
      if (role === 'output') {
        if (window.opener && !window.opener.closed) window.opener.postMessage(msg, '*');
      } else if (outWin && !outWin.closed) {
        outWin.postMessage(msg, '*');
      }
    } catch (e) { /* ander kanaal redt het */ }
  }

  /* directe berichten: meteen wegschrijven; staat-berichten mogen
     samengevoegd worden (tijdens slepen komen er 60 per seconde) */
  const LS_DIRECT = { hello: 1, needMedia: 1, media: 1, vid: 1,
                      blackout: 1, mode: 1, ping: 1 };
  let lsTimer = null;
  let lsPending = null;

  function lsFlush() {
    if (lsTimer) { clearTimeout(lsTimer); lsTimer = null; }
    if (lsPending == null) return;
    const j = lsPending;
    lsPending = null;
    try { localStorage.setItem(LS_MSG, j); } catch (e) { /* vol */ }
  }

  function lsWrite(msg) {
    const json = JSON.stringify(stripBlobs(msg));
    if (LS_DIRECT[msg.t]) {
      lsFlush();
      try { localStorage.setItem(LS_MSG, json); } catch (e) { /* vol */ }
      return;
    }
    lsPending = json;
    if (!lsTimer) lsTimer = setTimeout(lsFlush, 250);
  }

  function send(msg) {
    msg.ch = CH;
    msg.mid = epoch + ':' + Math.random().toString(36).slice(2, 9);
    msg.from = role;
    tryDirect(msg);
    if (chan) { try { chan.postMessage(msg); } catch (e) { /* storage valt terug */ } }
    lsWrite(msg);
  }

  function isOurs(d) {
    return d && typeof d === 'object' && d.ch === CH &&
           typeof d.t === 'string' && typeof d.mid === 'string' &&
           d.from && d.from !== role;
  }

  function receive(msg) {
    if (!isOurs(msg)) return;
    if (seen.has(msg.mid)) return;
    seen.add(msg.mid);
    seenOrder.push(msg.mid);
    if (seenOrder.length > 300) seen.delete(seenOrder.shift());

    if (role === 'output') {
      lastContact = Date.now();
      if (msg.t === 'state') {
        const epochWissel = lastEditEpoch !== msg.epoch;
        lastEditEpoch = msg.epoch;
        state = msg.state;
        if (epochWissel) send({ t: 'needMedia' });   // nieuwe edit-lading → media opnieuw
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
      } else if (msg.t === 'mode') {
        if (Pj.output && Pj.output.setMode) Pj.output.setMode(msg.mode, msg.label);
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
      if (!e.url && !e.blob && !e.dataURL) continue;
      items.push({
        id: e.id, type: e.type, name: e.name,
        url: e.url || null,
        blob: e.blob || null,            // structured clone via postMessage/BC
        dataURL: e.dataURL || null,      // terugval via storage
        muted: e.muted !== false, loop: e.loop !== false
      });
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

  /* ---------------- undo (alleen edit) ---------------- */

  function pushHistory() {
    if (role !== 'edit') return;
    const snap = serialize();
    const raw = JSON.stringify(snap);
    if (raw === lastUndoSnap) return;          // niets veranderd → niet bewaren
    history.push(snap);
    lastUndoSnap = raw;
    if (history.length > 40) history.shift();
  }

  function undo() {
    if (role !== 'edit' || !history.length) return false;
    const snap = history.pop();
    lastUndoSnap = JSON.stringify(snap);
    state = snap;
    state.blackout = false;
    persistSoon();
    send({ t: 'state', epoch: epoch, state: serialize() });
    notify('undo');
    return true;
  }

  function historyLength() { return history.length; }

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
    return state.surfaces.splice(i, 1)[0];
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

  /* zet alle hoeken terug tot een nette rechthoek (behoudt formaat) */
  function resetToRect(id) {
    const s = getSurface(id);
    if (!s) return;
    const xs = s.corners.map(c => c.x), ys = s.corners.map(c => c.y);
    const x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    const y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    s.corners = [
      { x: Math.round(x0), y: Math.round(y0) },
      { x: Math.round(x1), y: Math.round(y0) },
      { x: Math.round(x1), y: Math.round(y1) },
      { x: Math.round(x0), y: Math.round(y1) }
    ];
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
    } catch (e) { /* quota of private mode */ }
  }

  function restore() {
    let raw = null;
    try { raw = localStorage.getItem(LS_PROJECT); } catch (e) { return false; }
    if (!raw) return false;
    try {
      const snap = JSON.parse(raw);
      if (!snap.state || snap.state.v !== 1) return false;
      state = snap.state;
      state.blackout = false;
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
    epoch = newEpoch();
  }

  /* ---------------- rol / init / abonnementen ---------------- */

  function setRole(r) { role = r; }
  function setOutputWindow(w) { outWin = w; }

  function init() {
    if (chan) chan.onmessage = e => receive(e.data);
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', e => {
        if (e.key === LS_MSG && e.newValue) {
          try { receive(JSON.parse(e.newValue)); } catch (err) { /* korrel */ }
        }
      });
      /* direct kanaal: berichten van het andere venster */
      window.addEventListener('message', e => {
        if (isOurs(e.data)) receive(e.data);
      });
    }
  }

  /* output-kant: hoe lang geleden voor het laatst contact met edit? */
  function contactAge() {
    return lastContact ? (Date.now() - lastContact) : Infinity;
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
    init, setRole, setOutputWindow, subscribe, notify,
    serialize, commit, commitMedia, send, sendMedia, receive,
    restore, persistSoon, contactAge,
    persistNow() { clearTimeout(persistT); persist(); },
    replaceProject, toggleBlackout,
    pushHistory, undo, historyLength,
    addSurface, getSurface, removeSurface, duplicateSurface, moveOrder,
    resetToRect,
    bumpEpoch() { epoch = newEpoch(); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
