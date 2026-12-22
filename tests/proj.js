/* ============================================================
   tests/proj.js – warp-wiskunde van projection/js/warp.js

   Draait in node:  node tests/proj.js
   ============================================================ */
'use strict';

require('../projection/js/warp.js');
const W = globalThis.Pj.Warp;

let total = 0, failed = 0;

function ok(name, cond, extra) {
  total++;
  if (cond) {
    console.log('  [ok]   ' + name);
  } else {
    failed++;
    console.log('  [FAIL] ' + name + (extra ? ' → ' + extra : ''));
  }
}

function near(a, b, eps) {
  return Math.abs(a - b) <= (eps == null ? 1e-6 : eps);
}

function ptNear(p, x, y, eps) {
  return p && near(p.x, x, eps) && near(p.y, y, eps);
}

console.log('projectie/warp-tests:');

/* --- homografie: identiteit --- */
{
  const quad = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  const h = W.unitToQuad(quad);
  ok('identiteit bestaat', !!h);
  const p = W.applyH(h, 0.25, 0.75);
  ok('identiteit (0.25,0.75) blijft (0.25,0.75)', ptNear(p, 0.25, 0.75));
}

/* --- homografie: exact rechthoek --- */
{
  const quad = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }];
  const h = W.unitToQuad(quad);
  ok('hoek TL exact', ptNear(W.applyH(h, 0, 0), 0, 0));
  ok('hoek TR exact', ptNear(W.applyH(h, 1, 0), 200, 0));
  ok('hoek BR exact', ptNear(W.applyH(h, 1, 1), 200, 100));
  ok('hoek BL exact', ptNear(W.applyH(h, 0, 1), 0, 100));
  ok('midden exact', ptNear(W.applyH(h, 0.5, 0.5), 100, 50));
}

/* --- homografie: trapezium (keystone) --- */
{
  const quad = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 80, y: 60 }, { x: 20, y: 60 }];
  const h = W.unitToQuad(quad);
  ok('trapezium TL exact', ptNear(W.applyH(h, 0, 0), 0, 0, 1e-9));
  ok('trapezium TR exact', ptNear(W.applyH(h, 1, 0), 100, 0, 1e-9));
  ok('trapezium BR exact', ptNear(W.applyH(h, 1, 1), 80, 60, 1e-9));
  ok('trapezium BL exact', ptNear(W.applyH(h, 0, 1), 20, 60, 1e-9));

  /* linkerlijn (u=0) moet precies op de segment TL→BL liggen */
  const left = W.applyH(h, 0, 0.5);
  const TL = quad[0], BL = quad[3];
  const cross = (BL.x - TL.x) * (left.y - TL.y) - (BL.y - TL.y) * (left.x - TL.x);
  ok('linkerrand ligt op de randlijn', Math.abs(cross) < 1e-9, 'cross=' + cross);

  /* midden binnen de grenzen */
  const m = W.applyH(h, 0.5, 0.5);
  ok('midden binnen x-bereik', m.x > 20 && m.x < 100, 'x=' + m.x);
  ok('midden binnen y-bereik', m.y > 0 && m.y < 60, 'y=' + m.y);
}

/* --- quadContains --- */
{
  const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  ok('vierkant: midden binnen', W.quadContains(square, 5, 5));
  ok('vierkant: hoekpunt binnen', W.quadContains(square, 0.001, 0.001));
  ok('vierkant: buiten links', !W.quadContains(square, -1, 5));
  ok('vierkant: buiten rechts', !W.quadContains(square, 11, 5));

  const trap = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 80, y: 60 }, { x: 20, y: 60 }];
  ok('trapezium: midden binnen', W.quadContains(trap, 50, 30));
  ok('trapezium: links onder buiten', !W.quadContains(trap, 5, 55));
  ok('trapezium: rechts onder buiten', !W.quadContains(trap, 95, 55));
}

/* --- mapUV: rotaties en spiegels --- */
{
  const t0 = { rot: 0, flipX: false, flipY: false };
  let r = W.mapUV(t0, 0.2, 0.7);
  ok('rot0 identiek', r.u === 0.2 && r.v === 0.7);

  const t90 = { rot: 90, flipX: false, flipY: false };
  r = W.mapUV(t90, 0, 0);
  ok('rot90 TL ← (0,0)→(0,1)', r.u === 0 && r.v === 1);
  r = W.mapUV(t90, 1, 0);
  ok('rot90 (1,0)→(0,0)', r.u === 0 && r.v === 0);

  const t180 = { rot: 180, flipX: false, flipY: false };
  r = W.mapUV(t180, 0.25, 0.25);
  ok('rot180 (0.25,0.25)→(0.75,0.75)', r.u === 0.75 && r.v === 0.75);

  const t270 = { rot: 270, flipX: false, flipY: false };
  r = W.mapUV(t270, 1, 0);
  ok('rot270 (1,0)→(1,1)', r.u === 1 && r.v === 1);

  const tf = { rot: 0, flipX: true, flipY: true };
  r = W.mapUV(tf, 0.2, 0.3);
  ok('spiegel H+V (0.2,0.3)→(0.8,0.7)', r.u === 0.8 && r.v === 0.7);
}

/* --- solve: singular stelsel wordt geweigerd --- */
{
  const A = [[1, 1], [2, 2]];
  const b = [3, 6];
  ok('singular stelsel → null', W.solve(A, b) === null);
  const A2 = [[2, 1], [1, 3]];
  const b2 = [5, 10];
  const x = W.solve(A2, b2);
  ok('oplosbaar stelsel klopt', x && near(x[0], 1) && near(x[1], 3),
     x ? 'x=' + x.join(',') : 'null');
}

/* --- dist --- */
ok('dist 3-4-5', near(W.dist({ x: 0, y: 0 }, { x: 3, y: 4 }), 5));

/* --- vormen: driehoek (triMap) --- */
{
  const tri = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
  ok('triMap (0,0) = A', ptNear(W.triMap(tri, 0, 0), 0, 0));
  ok('triMap (1,0) = B', ptNear(W.triMap(tri, 1, 0), 10, 0));
  ok('triMap (0,1) = C', ptNear(W.triMap(tri, 0, 1), 0, 10));
  /* De rand van het vierkant wordt exact de rand van de driehoek; de
     winding-test behandelt randpunten als "buiten", dus toetsen we elk
     punt een fractie richting het middelpunt (strict binnen). */
  const cen = { x: 10 / 3, y: 10 / 3 };
  const inward = p => ({ x: cen.x + (p.x - cen.x) * 0.999,
                         y: cen.y + (p.y - cen.y) * 0.999 });
  let allIn = true, finite = true;
  for (let i = 0; i <= 8; i++) {
    for (let j = 0; j <= 8; j++) {
      const p = W.triMap(tri, i / 8, j / 8);
      if (!isFinite(p.x) || !isFinite(p.y)) { finite = false; continue; }
      const q = inward(p);
      if (!W.polyContains(tri, q.x, q.y)) allIn = false;
    }
  }
  ok('triMap-veld blijft binnen de driehoek (heel beeld zichtbaar)',
     allIn && finite);
  const fold = W.triMap(tri, 1, 1);
  ok('triMap-vouwpunt (1,1) valt samen met hoek B', ptNear(fold, 10, 0));
  const skew = [{ x: 0, y: 0 }, { x: 20, y: 4 }, { x: 6, y: 14 }];
  ok('triMap werkt ook op scheve driehoek',
     W.polyContains(skew, W.triMap(skew, 0.4, 0.4).x,
                         W.triMap(skew, 0.4, 0.4).y));
}

/* --- vormen: polygoon --- */
{
  const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  ok('polyContains: vierkant midden binnen', W.polyContains(sq, 5, 5));
  ok('polyContains: vierkant buiten', !W.polyContains(sq, 15, 5));
  const pent = [{ x: 5, y: 0 }, { x: 10, y: 4 }, { x: 8, y: 10 },
                { x: 2, y: 10 }, { x: 0, y: 4 }];
  ok('polyContains: vijfhoek midden binnen', W.polyContains(pent, 5, 5));
  ok('polyContains: vijfhoek boven buiten', !W.polyContains(pent, 5, -1));
  ok('polyContains: te weinig punten = nooit binnen',
     !W.polyContains([{ x: 0, y: 0 }, { x: 1, y: 1 }], 0, 0));
}

/* --- vormen: cirkel --- */
{
  const cc = [{ x: 0, y: 0 }, { x: 5, y: 0 }];
  ok('circleContains: punt op straal binnen', W.circleContains(cc, 3, 4));
  ok('circleContains: buiten', !W.circleContains(cc, 6, 0));
  ok('circleContains: lege corners veilig', !W.circleContains([], 0, 0));
}

/* --- shapeOf --- */
ok('shapeOf: oud oppervlak valt terug op vierhoek', W.shapeOf({}) === 'quad');
ok('shapeOf: expliciete vorm', W.shapeOf({ shape: 'circle' }) === 'circle');

/* --- projOnSegment (veelhoek-punt op een rand) --- */
{
  const pr = W.projOnSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 });
  ok('projOnSegment snijdt de rand in het midden', ptNear(pr, 5, 0) && near(pr.t, 0.5));
  const pr2 = W.projOnSegment({ x: -4, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 });
  ok('projOnSegment clamt naar het beginpunt', ptNear(pr2, 0, 0));
  const pr3 = W.projOnSegment({ x: 5, y: 0 }, { x: 2, y: 2 }, { x: 2, y: 2 });
  ok('projOnSegment: samenvallende punten veilig', ptNear(pr3, 2, 2));
}

console.log((total - failed) + '/' + total + ' geslaagd');
process.exit(failed ? 1 : 0);
