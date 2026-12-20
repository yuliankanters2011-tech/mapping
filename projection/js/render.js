/* ============================================================
   render.js – voorvertoning + interactie in het bewerkvenster

   - tekent de scène in output-coördinaten, ingepast in het venster
   - hoeken slepen (corner-pin), oppervlakken verplaatsen
   - selectie met klik, hover, actieve hoek voor pijltjestoetsen
   ============================================================ */
(function (g) {
  'use strict';
  const Pj = g.Pj = g.Pj || {};
  const U = () => Pj.util;

  let canvas, ctx, dpr = 1;
  let fit = { scale: 1, ox: 0, oy: 0 };
  let dirty = true;
  let hoverId = null;
  let drag = null;                 // { id, mode:'corner'|'move', corner, last:{x,y} }
  let mouse = null;                // output-coördinaten voor statusbalk
  const sel = { id: null, corner: -1 };
  let onSelect = null;             // callback naar ui.js

  const CORNER_TOL = 11;           // px (apparaat-onafhankelijk)

  /* ---------------- coordinaten ---------------- */

  function toOutput(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    return {
      x: (clientX - r.left - fit.ox) / fit.scale,
      y: (clientY - r.top - fit.oy) / fit.scale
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

  /* ---------------- hit-test ---------------- */

  function hitCorner(pt) {
    const st = Pj.store.state;
    const tol = CORNER_TOL / fit.scale;
    /* bovenste oppervlak eerst */
    for (let i = st.surfaces.length - 1; i >= 0; i--) {
      const s = st.surfaces[i];
      if (!s.visible) continue;
      for (let c = 0; c < 4; c++) {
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
      if (Pj.Warp.quadContains(s.corners, pt.x, pt.y)) return s;
    }
    return null;
  }

  /* ---------------- tekenen ---------------- */

  function render() {
    const st = Pj.store.state;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);

    /* werkgebied-rondom */
    ctx.fillStyle = '#0b0e13';
    ctx.fillRect(0, 0, canvas.clientWidth, canvas.clientHeight);

    ctx.save();
    ctx.translate(fit.ox, fit.oy);
    ctx.scale(fit.scale, fit.scale);

    const k = 1 / fit.scale;                 // 1 apparaat-px in output-eenheden
    Pj.draw.scene(ctx, st, {
      media: Pj.store.media,
      exp: 0.7 * k
    });

    /* kader van het output-gebied */
    ctx.strokeStyle = 'rgba(77,163,255,.55)';
    ctx.lineWidth = Math.max(0.5, 1.2 * k);
    ctx.strokeRect(0, 0, st.output.width, st.output.height);

    /* oppervlakken: omtrek + labels + hoeken */
    for (const s of st.surfaces) {
      const isSel = s.id === sel.id;
      const isHov = s.id === hoverId;
      const quad = s.corners;

      ctx.save();
      if (!s.visible) ctx.globalAlpha = 0.35;

      ctx.setLineDash(s.media ? [] : [6 * k, 5 * k]);
      ctx.lineWidth = Math.max(0.6, (isSel ? 2.2 : isHov ? 1.7 : 1.1) * k);
      ctx.strokeStyle = isSel ? '#4da3ff'
        : s.media ? (isHov ? 'rgba(255,255,255,.65)' : 'rgba(255,255,255,.3)')
        : 'rgba(232,180,76,.7)';
      ctx.beginPath();
      ctx.moveTo(quad[0].x, quad[0].y);
      for (let i = 1; i < 4; i++) ctx.lineTo(quad[i].x, quad[i].y);
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);

      /* label */
      const fs = 12 * k;
      ctx.font = '600 ' + fs + 'px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      const cx = (quad[0].x + quad[1].x + quad[2].x + quad[3].x) / 4;
      const cy = (quad[0].y + quad[1].y + quad[2].y + quad[3].y) / 4;
      const label = s.name + (s.visible ? '' : ' (verborgen)');
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(10,13,17,.72)';
      ctx.fillRect(cx - tw / 2 - 6 * k, cy - fs * 0.95, tw + 12 * k, fs * 1.9);
      ctx.fillStyle = '#d7dee8';
      ctx.textAlign = 'center';
      ctx.fillText(label, cx, cy);
      if (!s.media) {
        ctx.font = '500 ' + (10.5 * k) + 'px system-ui, sans-serif';
        ctx.fillStyle = '#e8b44c';
        ctx.fillText('kies Afbeelding of Video', cx, cy + fs * 1.75);
      }
      ctx.restore();

      /* hoekhendels bij selectie */
      if (isSel) {
        const r = 6 * k;
        for (let c = 0; c < 4; c++) {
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
    if (ev.button !== 0) return;
    const pt = toOutput(ev.clientX, ev.clientY);
    const oldId = sel.id, oldCorner = sel.corner;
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
    const pt = toOutput(ev.clientX, ev.clientY);
    mouse = pt;

    if (drag) {
      const s = Pj.store.getSurface(drag.id);
      if (!s) { drag = null; return; }
      if (drag.mode === 'corner') {
        const c = s.corners[drag.corner];
        c.x = U().clamp(Math.round(pt.x), -40, Pj.store.state.output.width + 40);
        c.y = U().clamp(Math.round(pt.y), -40, Pj.store.state.output.height + 40);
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

    /* hover + cursor */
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
    if (drag) {
      drag = null;
      Pj.store.commit('drag');        // definitieve staat + opslaan
      try { canvas.releasePointerCapture(ev.pointerId); } catch (e) {}
    }
    dirty = true;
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
    canvas.addEventListener('pointerleave', () => {
      if (!drag) { mouse = null; hoverId = null; dirty = true; }
    });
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
    if (sel.id && c >= 0 && c < 4) { sel.corner = c; dirty = true; fireSelect(); }
  }

  /* actieve hoek verplaatsen (pijltjestoetsen); zonder hoek: heel oppervlak */
  function nudge(dx, dy) {
    const s = sel.id ? Pj.store.getSurface(sel.id) : null;
    if (!s) return;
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
    nudge, setOnSelect, getStatusPos, getFit: () => fit
  };
})(typeof window !== 'undefined' ? window : globalThis);
