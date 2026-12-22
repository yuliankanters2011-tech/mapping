/* ============================================================
   warp.js – perspectief-wiskunde voor projection mapping

   - homografie: eenheidsvierkant → willekeurig quad
     (hoekpinnen / keystone-correctie)
   - meshcellen worden via die homografie geplaatst, de textuur
     roteert/spiegelt mee
   - quadContains: klikdetectie

   Volledig puur (geen DOM) → testbaar in node (tests/proj.js).
   ============================================================ */
(function (g) {
  'use strict';
  const Pj = g.Pj = g.Pj || {};

  /* lineair stelsel oplossen met partiële pivoting (n×n, in-place op A) */
  function solve(A, b) {
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let p = i;
      for (let r = i + 1; r < n; r++) {
        if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      }
      if (Math.abs(A[p][i]) < 1e-12) return null;
      if (p !== i) {
        const t = A[p]; A[p] = A[i]; A[i] = t;
        const tb = b[p]; b[p] = b[i]; b[i] = tb;
      }
      for (let r = i + 1; r < n; r++) {
        const f = A[r][i] / A[i][i];
        if (f === 0) continue;
        for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
        b[r] -= f * b[i];
      }
    }
    const x = new Array(n);
    for (let i = n - 1; i >= 0; i--) {
      let s = b[i];
      for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c];
      x[i] = s / A[i][i];
    }
    return x;
  }

  /* Homografie die (u,v) → (x,y) mapt voor 4 punt-paren.
     x = (h0 u + h1 v + h2) / (h6 u + h7 v + 1)
     y = (h3 u + h4 v + h5) / (h6 u + h7 v + 1)
     Geeft h[8] terug of null bij onoplosbaar. */
  function homography(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const u = src[i][0], v = src[i][1];
      const x = dst[i][0], y = dst[i][1];
      A.push([u, v, 1, 0, 0, 0, -x * u, -x * v]); b.push(x);
      A.push([0, 0, 0, u, v, 1, -y * u, -y * v]); b.push(y);
    }
    return solve(A, b);
  }

  /* gemak: eenheidsvierkant (TL,TR,BR,BL) → quad als [{x,y}×4] */
  function unitToQuad(quad) {
    const src = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const dst = quad.map(p => [p.x, p.y]);
    return homography(src, dst);
  }

  function applyH(h, u, v) {
    const d = h[6] * u + h[7] * v + 1;
    return { x: (h[0] * u + h[1] * v + h[2]) / d,
             y: (h[3] * u + h[4] * v + h[5]) / d };
  }

  /* is (px,py) binnen het (convexe) quad? via gelijke teken van kruisproducten */
  function quadContains(quad, px, py) {
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = quad[i], b = quad[(i + 1) % 4];
      const cross = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
      if (Math.abs(cross) < 1e-9) continue;
      const s = cross > 0 ? 1 : -1;
      if (sign === 0) sign = s;
      else if (s !== sign) return false;
    }
    return sign !== 0;
  }

  /* textuur-UV na rotatie (0/90/180/270°) + spiegeling.
     De cellen blijven daardoor as-uitgelijnd → eenvoudige tex-rect. */
  function mapUV(tex, u, v) {
    if (tex.flipX) u = 1 - u;
    if (tex.flipY) v = 1 - v;
    switch (((tex.rot % 360) + 360) % 360) {
      case 90:  return { u: v, v: 1 - u };
      case 180: return { u: 1 - u, v: 1 - v };
      case 270: return { u: 1 - v, v: u };
      default:  return { u: u, v: v };
    }
  }

  function dist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  /* ------- vormen: driehoek, veelhoek, cirkel ------- */

  /* Rationale vierkant→driehoek-afbeelding:
       P(u,v) = A + u(B−A) + v(1−u)(C−A)
     is een birelectie op de driehoek; (0,0)→A, (1,0)→B, (0,1)→C en het
     hele textuurvlak [0,1]² vult exact de driehoek (geen half beeld). */
  function triMap(c, u, v) {
    const A = c[0], B = c[1], C = c[2];
    const x = u, y = v * (1 - u);
    return {
      x: A.x + x * (B.x - A.x) + y * (C.x - A.x),
      y: A.y + x * (B.y - A.y) + y * (C.y - A.y)
    };
  }

  /* Punt-in-veelhoek (winding-test over n punten). */
  function polyContains(pts, px, py) {
    let inside = false;
    const n = pts.length;
    if (n < 3) return false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
      const hit = ((yi > py) !== (yj > py)) &&
        (px < (xj - xi) * (py - yi) / ((yj - yi) || 1e-12) + xi);
      if (hit) inside = !inside;
    }
    return inside;
  }

  /* Cirkel: corners = [middelpunt, randpunt]; straal = afstand ertussen. */
  function circleContains(c, px, py) {
    if (!c[0] || !c[1]) return false;
    return dist({ x: px, y: py }, c[0]) <= dist(c[0], c[1]) + 1e-9;
  }

  /* Welke vorm heeft dit oppervlak? (oudere opslag = vierhoek) */
  function shapeOf(s) {
    return (s && s.shape) || 'quad';
  }

  /* Projectie van punt p op het segment a→b (voor invoegen van
     veelhoek-punten op een rand). */
  function projOnSegment(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-12) return { x: a.x, y: a.y, t: 0 };
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return { x: a.x + t * dx, y: a.y + t * dy, t };
  }

  Pj.Warp = { solve, homography, unitToQuad, applyH, quadContains, mapUV,
    dist, triMap, polyContains, circleContains, shapeOf, projOnSegment };
})(typeof window !== 'undefined' ? window : globalThis);
