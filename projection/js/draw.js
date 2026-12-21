/* ============================================================
   draw.js – gedeelde renderer (bewerkvenster én output-venster)

   Tekent de staat: achtergrond + alle zichtbare oppervlakken met
   mesh-warp (homografie per cel, gelijkmatige textuurcellen,
   lichte overlapping tegen kiertjes).
   ============================================================ */
(function (g) {
  'use strict';
  const Pj = g.Pj = g.Pj || {};

  function background(ctx, state, w, h) {
    const bg = (state.output && state.output.bg) || 'black';
    if (bg === 'grid') {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      const step = 64;
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#222b36';
      ctx.beginPath();
      for (let x = 0; x <= w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let y = 0; y <= h; y += step) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
      ctx.stroke();
      ctx.strokeStyle = '#33415466';
      ctx.beginPath();
      for (let x = 0; x <= w; x += step * 5) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let y = 0; y <= h; y += step * 5) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
      ctx.stroke();
    } else if (bg === 'checker') {
      const s = 32;
      for (let y = 0, r = 0; y < h; y += s, r++) {
        for (let x = 0, c = 0; x < w; x += s, c++) {
          ctx.fillStyle = ((r + c) & 1) ? '#141920' : '#0d1116';
          ctx.fillRect(x, y, s, s);
        }
      }
    } else {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
    }
  }

  /* één oppervlak met mesh-warp tekenen.
     opts: { exp = clip-expansie in output-eenheden (tegen kiertjes) } */
  function surface(ctx, s, mediaMap, opts) {
    if (!s.visible) return;
    const e = mediaMap.get(s.media);
    if (!e || !e.el) return;
    const el = e.el;
    const tw = el.videoWidth || el.naturalWidth || 0;
    const th = el.videoHeight || el.naturalHeight || 0;
    if (!tw || !th) return;

    const h = Pj.Warp.unitToQuad(s.corners);
    if (!h) return;

    const n = Math.max(2, Math.min(32, s.mesh || 8));
    const tex = s.tex || (s.tex = { rot: 0, flipX: false, flipY: false });
    const exp = (opts && opts.exp) || 0.7;   // clip-expansie (scherm-pixels)
    const pad = 0.06;                        // overtekenen voorbij de cel (6%)

    ctx.save();
    ctx.globalAlpha = (s.opacity == null ? 1 : s.opacity);
    ctx.globalCompositeOperation = s.composite || 'source-over';

    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const u0 = i / n, u1 = (i + 1) / n;
        const v0 = j / n, v1 = (j + 1) / n;

        const p00 = Pj.Warp.applyH(h, u0, v0);
        const p10 = Pj.Warp.applyH(h, u1, v0);
        const p11 = Pj.Warp.applyH(h, u1, v1);
        const p01 = Pj.Warp.applyH(h, u0, v1);

        /* textuurrect (as-uitgelijnd na rot/spiegel) */
        const t00 = Pj.Warp.mapUV(tex, u0, v0);
        const t10 = Pj.Warp.mapUV(tex, u1, v0);
        const t11 = Pj.Warp.mapUV(tex, u1, v1);
        const t01 = Pj.Warp.mapUV(tex, u0, v1);
        const us = [t00.u, t10.u, t11.u, t01.u];
        const vs = [t00.v, t10.v, t11.v, t01.v];
        const su = Math.min.apply(null, us) * tw;
        const sv = Math.min.apply(null, vs) * th;
        const sw = (Math.max.apply(null, us) - Math.min.apply(null, us)) * tw;
        const sh = (Math.max.apply(null, vs) - Math.min.apply(null, vs)) * th;
        if (sw < 0.05 || sh < 0.05) continue;

        ctx.save();

        /* clip op de échte celvorm, licht uitgerekt vanaf de CEL zelf
           (niet vanaf het oppervlak-midden) zodat elke naad langs beide
           kanten wordt gedekt */
        const pts = [p00, p10, p11, p01];
        let ccx = 0, ccy = 0;
        for (const p of pts) { ccx += p.x; ccy += p.y; }
        ccx /= 4; ccy /= 4;
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const p = pts[k];
          const dx = p.x - ccx, dy = p.y - ccy;
          const L = Math.hypot(dx, dy);
          const ex = L > 1e-6 ? p.x + (dx / L) * exp : p.x;
          const ey = L > 1e-6 ? p.y + (dy / L) * exp : p.y;
          if (k === 0) ctx.moveTo(ex, ey); else ctx.lineTo(ex, ey);
        }
        ctx.closePath();
        ctx.clip();

        /* affiene transformatie: eenheidsvierkant → parallellogram
           (p00, p10, p01). De clip vangt het perspectiefverschil op;
           het pad `pad` tekent de cel iets RUIMER zodat er nooit
           kiertjes/antialias-naden tussen de cellen overblijven. */
        const a = p10.x - p00.x, b = p10.y - p00.y;
        const c = p01.x - p00.x, d = p01.y - p00.y;
        ctx.transform(a, b, c, d, p00.x, p00.y);
        ctx.drawImage(el, su, sv, sw, sh,
                      -pad, -pad, 1 + 2 * pad, 1 + 2 * pad);

        ctx.restore();
      }
    }

    ctx.restore();
  }

  /* volledige scène: achtergrond + oppervlakken.
     opts: { exp, blackout, media = Map } */
  function scene(ctx, state, opts) {
    opts = opts || {};
    const w = state.output.width, h = state.output.height;
    if (opts.blackout) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      return;
    }
    background(ctx, state, w, h);
    for (const s of state.surfaces) surface(ctx, s, opts.media, opts);
  }

  Pj.draw = { background, surface, scene };
})(typeof window !== 'undefined' ? window : globalThis);
