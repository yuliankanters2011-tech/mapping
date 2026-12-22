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
    const shape = opts.shape || 'quad';
    let corners;
    if (shape === 'tri') {
      corners = [
        { x: x, y: y },
        { x: x + sw, y: y },
        { x: x + sw, y: y + sh }
      ];
    } else if (shape === 'poly') {
      corners = [
        { x: x, y: y },
        { x: x + sw / 2, y: y },
        { x: x + sw, y: y },
        { x: x + sw, y: y + sh },
        { x: x, y: y + sh }
      ];
    } else if (shape === 'circle') {
      const cx = x + sw / 2, cy = y + sh / 2;
      const r = Math.max(4, Math.min(sw, sh) / 2);
      corners = [{ x: cx, y: cy }, { x: cx + r, y: cy }];
    } else {
      corners = [
        { x: x, y: y },
        { x: x + sw, y: y },
        { x: x + sw, y: y + sh },
        { x: x, y: y + sh }
      ];
    }
    const s = {
      id: 's' + (state.seq++),
      name: opts.name || ('Oppervlak ' + (state.surfaces.length + 1)),
      shape: shape,
      visible: true,
      opacity: 1,
      composite: 'source-over',
      mesh: 8,
      tex: { rot: 0, flipX: false, flipY: false },
      media: null,
      corners: corners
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
  /* Omsluitende rechthoek van de huidige vorm (cirkel: middelpunt+straal). */
  function bboxOf(s) {
    const c = s.corners || [];
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    if ((s.shape || 'quad') === 'circle' && c[0] && c[1]) {
      const r = Pj.Warp.dist(c[0], c[1]);
      x0 = c[0].x - r; x1 = c[0].x + r;
      y0 = c[0].y - r; y1 = c[0].y + r;
    } else {
      for (const p of c) {
        if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
        if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
      }
    }
    if (!isFinite(x0)) { x0 = 0; x1 = 100; y0 = 0; y1 = 100; }
    return { x0, x1, y0, y1 };
  }

  /* Vorm van het oppervlak wijzigen met behoud van positionering:
     vierhoek→driehoek/veelhoek houdt de geslepen hoeken (keystone),
     naar cirkel/rechthoek gebruikt de omsluitende rechthoek. */
  function changeShape(s, shape) {
    if (!s || !shape || (s.shape || 'quad') === shape) return false;
    const old = s.shape || 'quad';
    const c = s.corners;
    const cl = p => ({ x: Math.round(p.x), y: Math.round(p.y) });
    const mid = (a, b) => ({ x: Math.round((a.x + b.x) / 2),
                             y: Math.round((a.y + b.y) / 2) });
    const bb = bboxOf(s);
    const TL = { x: bb.x0, y: bb.y0 }, TR = { x: bb.x1, y: bb.y0 };
    const BR = { x: bb.x1, y: bb.y1 }, BL = { x: bb.x0, y: bb.y1 };
    let next = null;
    if (shape === 'quad') {
      next = [TL, TR, BR, BL];
    } else if (shape === 'tri') {
      next = (old === 'quad' && c.length >= 3)
        ? c.slice(0, 3).map(cl) : [TL, TR, BR];
    } else if (shape === 'poly') {
      if (old === 'quad' && c.length >= 4) {
        next = [cl(c[0]), mid(c[0], c[1]), cl(c[1]), cl(c[2]), cl(c[3])];
      } else if (old === 'tri' && c.length >= 3) {
        /* twee tussenpunten: pentagon met dezelfde silhouet */
        next = [cl(c[0]), mid(c[0], c[1]), cl(c[1]), cl(c[2]),
                mid(c[2], c[0])];
      } else {
        next = [TL, mid(TL, TR), TR, BR, BL];
      }
    } else if (shape === 'circle') {
      const cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2;
      const r = Math.max(4, Math.min(bb.x1 - bb.x0, bb.y1 - bb.y0) / 2);
      next = [{ x: Math.round(cx), y: Math.round(cy) },
              { x: Math.round(cx + r), y: Math.round(cy) }];
    }
    if (!next) return false;
    s.shape = shape;
    s.corners = next;
    return true;
  }

  function resetToRect(id) {
    const s = getSurface(id);
    if (!s) return;
    const bb = bboxOf(s);
    const x0 = Math.round(bb.x0), x1 = Math.round(bb.x1);
    const y0 = Math.round(bb.y0), y1 = Math.round(bb.y1);
    const shape = s.shape || 'quad';
    if (shape === 'circle') {
      const cx = Math.round((x0 + x1) / 2), cy = Math.round((y0 + y1) / 2);
      const r = Math.max(4, Math.round(Math.min(x1 - x0, y1 - y0) / 2));
      s.corners = [{ x: cx, y: cy }, { x: cx + r, y: cy }];
      return;
    }
    if (shape === 'tri') {
      s.corners = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }];
      return;
    }
    if (shape === 'poly') {
      const n = s.corners.length;
      const segs = [
        { a: { x: x0, y: y0 }, b: { x: x1, y: y0 }, L: x1 - x0 },
        { a: { x: x1, y: y0 }, b: { x: x1, y: y1 }, L: y1 - y0 },
        { a: { x: x1, y: y1 }, b: { x: x0, y: y1 }, L: x1 - x0 },
        { a: { x: x0, y: y1 }, b: { x: x0, y: y0 }, L: y1 - y0 }
      ];
      const per = segs.reduce((t, g) => t + Math.max(0, g.L), 0) || 1;
      const pts = [];
      for (let i = 0; i < n; i++) {
        let d = (i / n) * per;
        let seg = segs[0];
        for (const g of segs) {
          if (d <= g.L || g === segs[segs.length - 1]) { seg = g; break; }
          d -= g.L;
        }
        const t = seg.L > 1e-9 ? Math.min(1, d / seg.L) : 0;
        pts.push({
          x: Math.round(seg.a.x + (seg.b.x - seg.a.x) * t),
          y: Math.round(seg.a.y + (seg.b.y - seg.a.y) * t)
        });
      }
      s.corners = pts;
      return;
    }
    s.corners = [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 }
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
    changeShape,
    bboxOf,
    bumpEpoch() { epoch = newEpoch(); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
