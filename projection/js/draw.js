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
  /* Pad van de vorm in de huidige ctx-coördinaten. `toScreen` zet hoeken
     om (identity in de bewerk/output-context); `pad` stulpt elke rand
     naar buiten. Geeft {cx, cy, w, h} van het tekstgebied terug. */
  function outlinePath(ctx, s, toScreen, pad) {
    const c = (s && s.corners) || [];
    const shape = Pj.Warp.shapeOf(s);
    const P = toScreen || ((p) => p);
    if (shape === 'circle' && c[0] && c[1]) {
      const ctr = P(c[0]), rim = P(c[1]);
      const r = Pj.Warp.dist(ctr, rim) + (pad || 0);
      ctx.beginPath();
      ctx.arc(ctr.x, ctr.y, Math.max(1, r), 0, Math.PI * 2);
      return { cx: ctr.x, cy: ctr.y, w: 2 * r, h: 2 * r };
    }
    const n = shape === 'tri' ? 3 : c.length;
    const pts = [];
    for (let i = 0; i < Math.min(n, c.length); i++) pts.push(P(c[i]));
    if (pts.length < 3) return null;
    let sx = 0, sy = 0;
    for (const q of pts) { sx += q.x; sy += q.y; }
    sx /= pts.length; sy /= pts.length;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      let q = pts[i];
      if (pad) {
        const dx = q.x - sx, dy = q.y - sy;
        const L = Math.hypot(dx, dy) || 1;
        q = { x: q.x + dx / L * pad, y: q.y + dy / L * pad };
      }
      if (i === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y);
      if (q.x < minX) minX = q.x; if (q.x > maxX) maxX = q.x;
      if (q.y < minY) minY = q.y; if (q.y > maxY) maxY = q.y;
    }
    ctx.closePath();
    return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2,
             w: maxX - minX, h: maxY - minY };
  }

  /* Affiene matrix: textuur-vierkant [0,1]² → kader van de vorm.
     Veelhoek: kader langs de eerste rand (content volgt de vorm);
     cirkel: assenlijnsgewijs rond het middelpunt. */
  function frameMatrix(shape, c) {
    if (shape === 'circle') {
      const ctr = c[0];
      const r = Pj.Warp.dist(c[0], c[1]);
      if (!(r > 1e-9)) return null;
      return { a: 2 * r, b: 0, c: 0, d: 2 * r, e: ctr.x - r, f: ctr.y - r };
    }
    const a = c[0], b = c[1];
    let ex = b.x - a.x, ey = b.y - a.y;
    const L = Math.hypot(ex, ey);
    if (L < 1e-6) return null;
    ex /= L; ey /= L;
    const nx = -ey, ny = ex;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const p of c) {
      const u = (p.x - a.x) * ex + (p.y - a.y) * ey;
      const v = (p.x - a.x) * nx + (p.y - a.y) * ny;
      if (u < minU) minU = u; if (u > maxU) maxU = u;
      if (v < minV) minV = v; if (v > maxV) maxV = v;
    }
    const su = maxU - minU, sv = maxV - minV;
    if (!(su > 1e-9) || !(sv > 1e-9)) return null;
    return {
      a: ex * su, b: ey * su, c: nx * sv, d: ny * sv,
      e: a.x + ex * minU + nx * minV,
      f: a.y + ey * minU + ny * minV
    };
  }

  /* mapUV (rot/spiegel) als affiene matrix over het textuurvierkant. */
  function uvAffine(tex) {
    const o = Pj.Warp.mapUV(tex, 0, 0);
    const ux = Pj.Warp.mapUV(tex, 1, 0);
    const uy = Pj.Warp.mapUV(tex, 0, 1);
    return {
      a: ux.u - o.u, b: ux.v - o.v,
      c: uy.u - o.u, d: uy.v - o.v,
      e: o.u, f: o.v
    };
  }

  /* F ∘ M (M eerst), als canvas-transformatie {a..f}. */
  function mulAff(F, M) {
    return {
      a: F.a * M.a + F.c * M.b,
      b: F.b * M.a + F.d * M.b,
      c: F.a * M.c + F.c * M.d,
      d: F.b * M.c + F.d * M.d,
      e: F.a * M.e + F.c * M.f + F.e,
      f: F.b * M.e + F.d * M.f + F.f
    };
  }

  function surface(ctx, s, mediaMap, opts) {
    if (!s.visible) return;
    const e = mediaMap.get(s.media);
    if (!e || !e.el) return;
    const el = e.el;
    const tw = el.videoWidth || el.naturalWidth || 0;
    const th = el.videoHeight || el.naturalHeight || 0;
    if (!tw || !th) return;

    const shape = Pj.Warp.shapeOf(s);
    const corners = s.corners || [];
    const need = shape === 'circle' ? 2 : shape === 'quad' ? 4 : 3;
    if (corners.length < need) return;
    if (shape === 'circle' && (!corners[0] || !corners[1])) return;

    const n = Math.max(2, Math.min(32, s.mesh || 8));
    const tex = s.tex || (s.tex = { rot: 0, flipX: false, flipY: false });
    const exp = (opts && opts.exp) || 0.7;   // clip-expansie (scherm-pixels)
    const pad = 0.06;                        // overtekenen voorbij de cel (6%)

    ctx.save();
    ctx.globalAlpha = (s.opacity == null ? 1 : s.opacity);
    ctx.globalCompositeOperation = s.composite || 'source-over';

    /* veelhoek & cirkel: één affiene afbeelding, geclipt op de vorm
       (geen celronden → geen naden mogelijk) */
    if (shape === 'poly' || shape === 'circle') {
      const F = frameMatrix(shape, corners);
      if (F) {
        const T = mulAff(F, uvAffine(tex));
        outlinePath(ctx, s, null, 0);
        ctx.clip();
        ctx.transform(T.a, T.b, T.c, T.d, T.e, T.f);
        ctx.drawImage(el, 0, 0, tw, th, 0, 0, 1, 1);
      }
      ctx.restore();
      return;
    }

    /* vierhoek: perspectief-homografie; driehoek: rationale
       vierkant→driehoek-afbeelding (vult de driehoek volledig) */
    let mapFn;
    if (shape === 'tri') {
      if (!(Pj.Warp.dist(corners[0], corners[1]) > 1e-6) ||
          !(Pj.Warp.dist(corners[0], corners[2]) > 1e-6)) {
        ctx.restore();
        return;
      }
      mapFn = (u, v) => Pj.Warp.triMap(corners, u, v);
    } else {
      const h = Pj.Warp.unitToQuad(corners);
      if (!h || !h.every(isFinite)) { ctx.restore(); return; }  // degenereerd
      mapFn = (u, v) => Pj.Warp.applyH(h, u, v);
    }

    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const u0 = i / n, u1 = (i + 1) / n;
        const v0 = j / n, v1 = (j + 1) / n;

        const p00 = mapFn(u0, v0);
        const p10 = mapFn(u1, v0);
        const p11 = mapFn(u1, v1);
        const p01 = mapFn(u0, v1);
        if (!isFinite(p00.x) || !isFinite(p10.x) ||
            !isFinite(p11.x) || !isFinite(p01.x)) continue;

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

  Pj.draw = { background, surface, scene, outlinePath };
})(typeof window !== 'undefined' ? window : globalThis);
