/* ============================================================
   render.js – voorvertoning + interactie in het bewerkvenster

   - tekent de scène in output-coördinaten, ingepast in het venster
   - hoeken slepen (corner-pin) met magnetisch snap (Alt = vrij)
   - oppervlakken verplaatsen, zoomen (muiswiel) en pannen
     (Shift+sleep of middelste muisknop)
   - selectie, hover, actieve hoek, undo-punt bij elke sleepstart
   ============================================================ */
(function (g) {
  'use strict';
  const Pj = g.Pj = g.Pj || {};
  const U = () => Pj.util;

  let canvas, ctx, dpr = 1;
  let fit = { scale: 1, ox: 0, oy: 0 };
  const view = { zoom: 1, px: 0, py: 0 };      // vrij zoomen/pannen bovenop fit
  let dirty = true;
  let hoverId = null;
  let drag = null;                 // { id, mode:'corner'|'move'|'pan', corner, last }
  let mouse = null;                // output-coördinaten voor statusbalk
  let snapLines = { v: [], h: [] }; // zichtbare snap-lijnen tijdens slepen
  const sel = { id: null, corner: -1 };
  let onSelect = null;

  const CORNER_TOL = 11;           // px (apparaat-onafhankelijk)
  const SNAP_TOL_PX = 9;           // snap-afstand in scherm-pixels

  /* ---------------- coordinaten ---------------- */

  function totalScale() { return fit.scale * view.zoom; }

  function toOutput(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    const s = totalScale();
    return {
      x: (clientX - r.left - fit.ox - view.px) / s,
      y: (clientY - r.top - fit.oy - view.py) / s
    };
  }

  function computeFit() {
    const st = Pj.store.state;
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    const ow = st.output.width, oh = st.output.height;
    const s = Math.min(cw / ow, ch / oh) || 1;
    fit.scale = s;
    fit.ox = (cw - ow * s) / 2;
    fit.oy = (ch - oh * s) / 2;
  }

  function resize() {
    dpr = window.devicePixelRatio || 1;
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    const w = Math.max(1, Math.round(cw * dpr));
    const h = Math.max(1, Math.round(ch * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    computeFit();
    dirty = true;
  }

  function fitView() {
    view.zoom = 1; view.px = 0; view.py = 0;
    dirty = true;
    if (Pj.ui && Pj.ui.updateZoomLabel) Pj.ui.updateZoomLabel();
  }

  function zoomAt(clientX, clientY, factor) {
    const r = canvas.getBoundingClientRect();
    const m = clientX - r.left;
    const n = clientY - r.top;
    const s0 = totalScale();
    const o0x = fit.ox + view.px, o0y = fit.oy + view.py;
    const outX = (m - o0x) / s0;
    const outY = (n - o0y) / s0;
    const z1 = U().clamp(view.zoom * factor, 0.15, 12);
    const s1 = fit.scale * z1;
    view.zoom = z1;
    view.px = m - outX * s1 - fit.ox;
    view.py = n - outY * s1 - fit.oy;
    dirty = true;
    if (Pj.ui && Pj.ui.updateZoomLabel) Pj.ui.updateZoomLabel();
  }

  /* ---------------- hit-test ---------------- */

  function hitCorner(pt) {
    const st = Pj.store.state;
    const tol = CORNER_TOL / totalScale();
    for (let i = st.surfaces.length - 1; i >= 0; i--) {
      const s = st.surfaces[i];
      if (!s.visible) continue;
      for (let c = 0; c < s.corners.length; c++) {
        if (Pj.Warp.dist(s.corners[c], pt) <= tol) return { id: s.id, corner: c };
      }
    }
    return null;
  }

  function hitSurface(pt) {
    const st = Pj.store.state;
    for (let i = st.surfaces.length - 1; i >= 0; i--) {
      const s = st.surfaces[i];
      if (!s.visible) continue;
      const shp = Pj.Warp.shapeOf(s);
      let inIt = false;
      if (shp === 'circle') inIt = Pj.Warp.circleContains(s.corners, pt.x, pt.y);
      else if (shp === 'tri') inIt = Pj.Warp.polyContains(s.corners.slice(0, 3), pt.x, pt.y);
      else if (shp === 'poly') inIt = Pj.Warp.polyContains(s.corners, pt.x, pt.y);
      else inIt = Pj.Warp.quadContains(s.corners, pt.x, pt.y);
      if (inIt) return s;
    }
    return null;
  }

  /* ---------------- snap ---------------- */

  function snapValue(val, cands, tol) {
    let best = null, bestD = tol;
    for (const c of cands) {
      const d = Math.abs(c - val);
      if (d < bestD) { best = c; bestD = d; }
    }
    return best;
  }

  function snapCorner(pt, ev) {
    const st = Pj.store.state;
    snapLines = { v: [], h: [] };
    if (ev && ev.altKey) return pt;                     // Alt = vrij slepen
    const tol = SNAP_TOL_PX / totalScale();
    const W = st.output.width, H = st.output.height;
    const grid = 10;

    const cX = [0, W / 2, W];
    const cY = [0, H / 2, H];
    for (const s of st.surfaces) {
      for (const c of s.corners) { cX.push(c.x); cY.push(c.y); }
    }
    const gx = Math.round(pt.x / grid) * grid;
    const gy = Math.round(pt.y / grid) * grid;
    cX.push(gx); cY.push(gy);

    const sx = snapValue(pt.x, cX, tol);
    const sy = snapValue(pt.y, cY, tol);
    if (sx != null && Math.abs(sx - pt.x) <= tol) {
      snapLines.v.push(sx); pt = Object.assign({}, pt, { x: sx });
    }
    if (sy != null && Math.abs(sy - pt.y) <= tol) {
      snapLines.h.push(sy); pt = Object.assign({}, pt, { y: sy });
    }
    return pt;
  }

  /* ---------------- tekenen ---------------- */

  function render() {
    const st = Pj.store.state;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    ctx.fillStyle = '#0b0e13';
    ctx.fillRect(0, 0, canvas.clientWidth, canvas.clientHeight);

    ctx.save();
    ctx.translate(fit.ox + view.px, fit.oy + view.py);
    const s = totalScale();
    ctx.scale(s, s);

    const k = 1 / s;                            // 1 scherm-px in output-eenheden
    Pj.draw.scene(ctx, st, { media: Pj.store.media, exp: 0.7 * k });

    /* kader van het output-gebied */
    ctx.strokeStyle = 'rgba(77,163,255,.55)';
    ctx.lineWidth = Math.max(0.5, 1.2 * k);
    ctx.strokeRect(0, 0, st.output.width, st.output.height);

    /* snap-lijnen tijdens het slepen */
    if (snapLines.v.length || snapLines.h.length) {
      ctx.save();
      ctx.strokeStyle = 'rgba(77,255,196,.9)';
      ctx.lineWidth = Math.max(0.6, 1.4 * k);
      ctx.setLineDash([8 * k, 6 * k]);
      ctx.beginPath();
      for (const x of snapLines.v) { ctx.moveTo(x, -4000); ctx.lineTo(x, 4000); }
      for (const y of snapLines.h) { ctx.moveTo(-4000, y); ctx.lineTo(4000, y); }
      ctx.stroke();
      ctx.restore();
    }

    /* oppervlakken: omtrek + labels + hoeken */
    for (const srf of st.surfaces) {
      const isSel = srf.id === sel.id;
      const isHov = srf.id === hoverId;
      const quad = srf.corners;

      ctx.save();
      if (!srf.visible) ctx.globalAlpha = 0.35;

      ctx.setLineDash(srf.media ? [] : [6 * k, 5 * k]);
      ctx.lineWidth = Math.max(0.6, (isSel ? 2.2 : isHov ? 1.7 : 1.1) * k);
      ctx.strokeStyle = isSel ? '#4da3ff'
        : srf.media ? (isHov ? 'rgba(255,255,255,.65)' : 'rgba(255,255,255,.3)')
        : 'rgba(232,180,76,.7)';
      const shapeInfo = Pj.draw.outlinePath(ctx, srf, null, 0);
      if (shapeInfo) ctx.stroke();
      ctx.setLineDash([]);

      /* label */
      const fs = 12 * k;
      ctx.font = '600 ' + fs + 'px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      const cx = shapeInfo ? shapeInfo.cx : 0;
      const cy = shapeInfo ? shapeInfo.cy : 0;
      const label = srf.name + (srf.visible ? '' : ' (verborgen)');
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(10,13,17,.78)';
      ctx.fillRect(cx - tw / 2 - 6 * k, cy - fs * 0.95, tw + 12 * k, fs * 1.9);
      ctx.fillStyle = '#d7dee8';
      ctx.textAlign = 'center';
      ctx.fillText(label, cx, cy);
      if (!srf.media) {
        ctx.font = '500 ' + (10.5 * k) + 'px system-ui, sans-serif';
        ctx.fillStyle = '#e8b44c';
        ctx.fillText('kies Afbeelding, Video of Testpatroon', cx, cy + fs * 1.75);
      }
      ctx.restore();

      /* hoekhendels bij selectie */
      if (isSel) {
        const r = 6.5 * k;
        for (let c = 0; c < srf.corners.length; c++) {
          const p = quad[c];
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fillStyle = (c === sel.corner) ? '#4da3ff' : '#ffffff';
          ctx.fill();
          ctx.lineWidth = Math.max(0.5, 1.4 * k);
          ctx.strokeStyle = '#0b0e13';
          ctx.stroke();
        }
      }
    }

    /* lege staat: vriendelijke uitnodiging in het midden */
    if (!st.surfaces.length) {
      const W = st.output.width, H = st.output.height;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(215,222,232,.92)';
      ctx.font = '700 ' + (34 * k) + 'px system-ui, sans-serif';
      ctx.fillText('Sleep een afbeelding of video hierheen', W / 2, H / 2 - 18 * k);
      ctx.fillStyle = 'rgba(145,160,176,.9)';
      ctx.font = '500 ' + (17 * k) + 'px system-ui, sans-serif';
      ctx.fillText('of kies hierboven 🖼 Afbeelding · 🎬 Video · 🧪 Testpatroon',
                   W / 2, H / 2 + 26 * k);
      ctx.restore();
    }

    ctx.restore();
  }

  /* ---------------- raf-lus ---------------- */

  function loop() {
    if (dirty || Pj.media.anyPlaying()) {
      render();
      dirty = false;
    }
    requestAnimationFrame(loop);
  }

  /* ---------------- muis ---------------- */

  function onDown(ev) {
    if (ev.button !== 0 && ev.button !== 1) return;
    const pt = toOutput(ev.clientX, ev.clientY);
    const oldId = sel.id, oldCorner = sel.corner;

    /* pannen: middelste knop of Shift+links */
    if (ev.button === 1 || (ev.button === 0 && ev.shiftKey)) {
      drag = { mode: 'pan', last: { x: ev.clientX, y: ev.clientY } };
      canvas.style.cursor = 'grabbing';
      try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
      ev.preventDefault();
      return;
    }

    Pj.store.pushHistory();                 // undo-punt vóór elke beweging
    const cornerHit = hitCorner(pt);
    if (cornerHit) {
      sel.id = cornerHit.id;
      sel.corner = cornerHit.corner;
      drag = { id: sel.id, mode: 'corner', corner: sel.corner, last: pt };
    } else {
      const s = hitSurface(pt);
      if (s) {
        if (s.id !== sel.id) sel.corner = -1;
        sel.id = s.id;
        drag = { id: s.id, mode: 'move', corner: -1, last: pt };
      } else {
        sel.id = null;
        sel.corner = -1;
      }
    }
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
    dirty = true;
    if (sel.id !== oldId || sel.corner !== oldCorner) fireSelect();
  }

  function fireSelect() {
    if (onSelect) onSelect(sel.id, sel.corner);
  }

  function onMove(ev) {
    if (drag && drag.mode === 'pan') {
      view.px += ev.clientX - drag.last.x;
      view.py += ev.clientY - drag.last.y;
      drag.last = { x: ev.clientX, y: ev.clientY };
      dirty = true;
      return;
    }

    const pt = toOutput(ev.clientX, ev.clientY);
    mouse = pt;

    if (drag) {
      const s = Pj.store.getSurface(drag.id);
      if (!s) { drag = null; return; }
      if (drag.mode === 'corner') {
        const raw = {
          x: U().clamp(pt.x, -40, Pj.store.state.output.width + 40),
          y: U().clamp(pt.y, -40, Pj.store.state.output.height + 40)
        };
        const snapped = snapCorner(raw, ev);
        const c = s.corners[drag.corner];
        c.x = Math.round(snapped.x);
        c.y = Math.round(snapped.y);
      } else {
        const dx = pt.x - drag.last.x;
        const dy = pt.y - drag.last.y;
        if (dx || dy) {
          for (const c of s.corners) { c.x += dx; c.y += dy; }
          drag.last = pt;
        }
      }
      Pj.store.commit('drag');
      dirty = true;
      return;
    }

    const ch = hitCorner(pt);
    if (ch) {
      canvas.style.cursor = 'grab';
      hoverId = ch.id;
    } else {
      const s = hitSurface(pt);
      hoverId = s ? s.id : null;
      canvas.style.cursor = s ? 'move' : 'default';
    }
    dirty = true;
  }

  function onUp(ev) {
    if (drag && drag.mode === 'pan') {
      drag = null;
      canvas.style.cursor = 'default';
    } else if (drag) {
      snapLines = { v: [], h: [] };
      drag = null;
      Pj.store.commit('drag');        // definitieve staat + opslaan
    }
    try { canvas.releasePointerCapture(ev.pointerId); } catch (e) {}
    dirty = true;
  }

  function onWheel(ev) {
    ev.preventDefault();
    const factor = Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0022));
    zoomAt(ev.clientX, ev.clientY, factor);
  }

  /* ---------------- publieke API ---------------- */

  function init() {
    canvas = U().$('#preview');
    ctx = canvas.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('pointerleave', () => {
      if (!drag) { mouse = null; hoverId = null; dirty = true; }
    });
    canvas.addEventListener('contextmenu', ev => ev.preventDefault());
    requestAnimationFrame(loop);
  }

  function markDirty() { dirty = true; }

  function setSelected(id, corner) {
    const oldId = sel.id, oldCorner = sel.corner;
    sel.id = id;
    sel.corner = corner == null ? -1 : corner;
    dirty = true;
    if (sel.id !== oldId || sel.corner !== oldCorner) fireSelect();
  }

  function getSel() { return { id: sel.id, corner: sel.corner }; }

  function setActiveCorner(c) {
    const s = sel.id ? Pj.store.getSurface(sel.id) : null;
    if (s && c >= 0 && c < s.corners.length) {
      sel.corner = c; dirty = true; fireSelect();
    }
  }

  function nudge(dx, dy) {
    const s = sel.id ? Pj.store.getSurface(sel.id) : null;
    if (!s) return;
    Pj.store.pushHistory();
    if (sel.corner >= 0) {
      const c = s.corners[sel.corner];
      c.x = U().clamp(c.x + dx, -40, Pj.store.state.output.width + 40);
      c.y = U().clamp(c.y + dy, -40, Pj.store.state.output.height + 40);
    } else {
      for (const c of s.corners) { c.x += dx; c.y += dy; }
    }
    Pj.store.commit('drag');
    dirty = true;
  }

  function setOnSelect(fn) { onSelect = fn; }
  function getStatusPos() { return mouse; }

  Pj.render = {
    init, markDirty, setSelected, getSel, setActiveCorner,
    nudge, setOnSelect, getStatusPos, hitSurface,
    toOutput: (x, y) => toOutput(x, y),
    getFit: () => fit,
    getView: () => ({ zoom: view.zoom, px: view.px, py: view.py }),
    fitView,
    zoomIn() { zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 1.25); },
    zoomOut() { zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 0.8); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
