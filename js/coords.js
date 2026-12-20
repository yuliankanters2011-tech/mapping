/* ============================================================
   coords.js – coördinaatformaten (DD, DMS, UTM) + geo-wiskunde
   Volledig zelfstandig (geen DOM), ook bruikbaar in Node-tests.
   ============================================================ */
(function () {
'use strict';

const R_EARTH = 6378137;           // WGS84 evenaar-radius (m)
const DEG = Math.PI / 180;

/* ---------------- Basisconversies ---------------- */
function ddToDms(lat, lng, prec) {
  const p = prec == null ? 1 : prec; // decimalen boogseconden
  const f = v => {
    const sign = v < 0 ? -1 : 1;
    v = Math.abs(v);
    let d = Math.floor(v);
    let mFull = (v - d) * 60;
    let m = Math.floor(mFull);
    let s = (mFull - m) * 60;
    if (s >= 60 - Math.pow(10, -p) / 2) { s = 0; m += 1; }
    if (m >= 60) { m = 0; d += 1; }
    return { sign, d, m, s };
  };
  return { lat: f(lat), lng: f(lng) };
}

function dmsToDd(o) {
  // o = {sign, d, m, s} of {d, m, s, hemi:'N'|'S'|'E'|'W'}
  let sign = o.sign != null ? o.sign : 1;
  if (o.hemi) sign = (o.hemi === 'S' || o.hemi === 'W') ? -1 : 1;
  return sign * (Math.abs(o.d) + (o.m || 0) / 60 + (o.s || 0) / 3600);
}

function pad(n, w) { return String(n).padStart(w || 2, '0'); }

/** Formatteer coördinaat naar string. fmt = 'dd' | 'dms' | 'utm' */
function format(lat, lng, fmt, opts) {
  opts = opts || {};
  if (fmt === 'dms') {
    const c = ddToDms(lat, lng, opts.prec == null ? 1 : opts.prec);
    const latH = c.lat.sign < 0 ? 'Z' : 'N';
    const lngH = c.lng.sign < 0 ? 'W' : 'O';
    return pad(c.lat.d) + '°' + pad(c.lat.m) + "'" +
      (c.lat.s.toFixed(opts.prec == null ? 1 : opts.prec)).padStart(4, '0') + '" ' + latH + ', ' +
      pad(c.lng.d) + '°' + pad(c.lng.m) + "'" +
      (c.lng.s.toFixed(opts.prec == null ? 1 : opts.prec)).padStart(4, '0') + '" ' + lngH;
  }
  if (fmt === 'utm') {
    const u = toUtm(lat, lng);
    return u.zone + ' ' + u.band + ' ' +
      Math.round(u.easting) + ' ' + Math.round(u.northing);
  }
  // standaard: decimaal
  const d = opts.dec == null ? 6 : opts.dec;
  return lat.toFixed(d) + ', ' + lng.toFixed(d);
}

/** Probeer een coördinaatstring te parsen → {lat,lng} of null.
 *  Ondersteunt: "52.15, 5.38" | "5.38, 52.15" (herkend) | DMS | UTM. */
function parse(str) {
  if (!str) return null;
  const s = String(str).trim();

  // DMS: 52° 9' 18.4" N, 5° 23' 14" O
  const dmsRe = /(-?\d{1,3})\s*[°:\s]\s*(\d{1,2})\s*['′\s]\s*([\d.,]+)\s*["″]?\s*([NSEWnwsew])?/g;
  if (/[°'"]/.test(s)) {
    const parts = s.split(/[,;]+/).map(p => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const a = dmsRe.exec(parts[0]); dmsRe.lastIndex = 0;
      const b = dmsRe.exec(parts[1]); dmsRe.lastIndex = 0;
      if (a && b) {
        const hemiA = (a[4] || '').toUpperCase();
        const hemiB = (b[4] || '').toUpperCase();
        let lat = dmsToDd({ d: +a[1], m: +a[2], s: parseFloat(a[3].replace(',', '.')), hemi: hemiA || undefined, sign: +a[1] < 0 ? -1 : 1 });
        let lng = dmsToDd({ d: +b[1], m: +b[2], s: parseFloat(b[3].replace(',', '.')), hemi: hemiB || undefined, sign: +b[1] < 0 ? -1 : 1 });
        // als er geen hemisferen zijn: eerste waarde = breedte (positief NL)
        if (!hemiA && !hemiB && +a[1] <= 90 && +b[1] > 90) { const t = lat; lat = lng; lng = t; }
        if (valid(lat, lng)) return { lat, lng };
      }
    }
  }

  // UTM: "31N 656000 5780000" / "31 656000 5780000"
  const utmRe = /^(\d{1,2})\s*([C-HJ-NP-X])\s+(\d{3,7}(?:\.\d+)?)\s+(\d{3,7}(?:\.\d+)?)$/i;
  const um = utmRe.exec(s);
  if (um) {
    const ll = fromUtm(+um[1], um[2].toUpperCase(), +um[3], +um[4]);
    if (ll) return ll;
  }

  // Decimaal: "lat, lng" of "lat lng"
  const nums = s.match(/-?\d{1,3}(?:[.,]\d+)?/g);
  if (nums && nums.length >= 2) {
    const v1 = parseFloat(nums[0].replace(',', '.'));
    const v2 = parseFloat(nums[1].replace(',', '.'));
    let lat = v1, lng = v2;
    // als |v1| > 90 dan is het waarschijnlijk lng, lat
    if (Math.abs(lat) > 90 && Math.abs(lng) <= 90) { lat = v2; lng = v1; }
    if (valid(lat, lng)) return { lat, lng };
  }
  return null;
}

function valid(lat, lng) {
  return isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

/* ---------------- UTM (WGS84) ---------------- */
const K0 = 0.9996;
const E = 0.00669437999014;
const E2 = E * E, E3 = E2 * E;
const E_P2 = E / (1 - E);

function utmZoneFromLng(lng) {
  return Math.floor((lng + 180) / 6) + 1;
}

function latBand(lat) {
  const bands = 'CDEFGHJKLMNPQRSTUVWX';
  const i = Math.floor((lat + 80) / 8);
  if (i < 0) return 'C';
  if (i >= bands.length) return 'X';
  return bands[i];
}

function toUtm(lat, lng) {
  const zone = utmZoneFromLng(lng);
  const lambda0 = ((zone - 1) * 6 - 180 + 3) * DEG;
  const phi = lat * DEG, lambda = lng * DEG;

  const N = R_EARTH / Math.sqrt(1 - E * Math.sin(phi) ** 2);
  const T = Math.tan(phi) ** 2;
  const C = E_P2 * Math.cos(phi) ** 2;
  const A = Math.cos(phi) * (lambda - lambda0);

  const M = R_EARTH * (
    (1 - E / 4 - 3 * E2 / 64 - 5 * E3 / 256) * phi
    - (3 * E / 8 + 3 * E2 / 32 + 45 * E3 / 1024) * Math.sin(2 * phi)
    + (15 * E2 / 256 + 45 * E3 / 1024) * Math.sin(4 * phi)
    - (35 * E3 / 3072) * Math.sin(6 * phi)
  );

  let easting = K0 * N * (A + (1 - T + C) * A ** 3 / 6
    + (5 - 18 * T + T * T + 72 * C - 58 * E_P2) * A ** 5 / 120) + 500000;
  let northing = K0 * (M + N * Math.tan(phi) * (
    A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24
    + (61 - 58 * T + T * T + 600 * C - 330 * E_P2) * A ** 6 / 720));
  if (lat < 0) northing += 10000000;

  return { zone, band: latBand(lat), easting, northing, lat, lng };
}

function fromUtm(zone, band, easting, northing) {
  if (zone < 1 || zone > 60) return null;
  const x = easting - 500000;
  let y = northing;
  const south = band < 'N'; // C..M = zuidelijk
  if (south) y -= 10000000;

  const lambda0 = ((zone - 1) * 6 - 180 + 3) * DEG;
  const M = y / K0;
  const mu = M / (R_EARTH * (1 - E / 4 - 3 * E2 / 64 - 5 * E3 / 256));

  const e1 = (1 - Math.sqrt(1 - E)) / (1 + Math.sqrt(1 - E));
  const phi1 = mu
    + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu)
    + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu)
    + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);

  const C1 = E_P2 * Math.cos(phi1) ** 2;
  const T1 = Math.tan(phi1) ** 2;
  const N1 = R_EARTH / Math.sqrt(1 - E * Math.sin(phi1) ** 2);
  const R1 = R_EARTH * (1 - E) / (1 - E * Math.sin(phi1) ** 2) ** 1.5;
  const D = x / (N1 * K0);

  const phi = phi1 - (N1 * Math.tan(phi1) / R1) * (
    D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * E_P2) * D ** 4 / 24
    + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * E_P2 - 3 * C1 * C1) * D ** 6 / 720);

  const lambda = lambda0 + (
    D - (1 + 2 * T1 + C1) * D ** 3 / 6
    + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * E_P2 + 24 * T1 * T1) * D ** 5 / 120) / Math.cos(phi1);

  const lat = phi / DEG, lng = lambda / DEG;
  if (!valid(lat, lng)) return null;
  return { lat, lng };
}

/* ---------------- Afstand / oppervlak / richting ---------------- */
function toRad(d) { return d * DEG; }
function toDeg(r) { return r / DEG; }

/** Grote-cirkelafstand in meters (haversine). a/b = [lat,lng] of {lat,lng} */
function distance(a, b) {
  const lat1 = toRad(pt(a).lat), lat2 = toRad(pt(b).lat);
  const dLat = lat2 - lat1;
  const dLng = toRad(pt(b).lng - pt(a).lng);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Totale lengte van een lijst punten (m) */
function pathLength(pts) {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += distance(pts[i - 1], pts[i]);
  return s;
}

/** Oppervlak van een gesloten ring/polygon in m² (sferisch) */
function polygonArea(ring) {
  if (!ring || ring.length < 3) return 0;
  const r = ring.map(pt);
  let total = 0;
  const n = r.length;
  for (let i = 0; i < n; i++) {
    const p1 = r[i], p2 = r[(i + 1) % n];
    total += toRad(p2.lng - p1.lng) * (2 + Math.sin(toRad(p1.lat)) + Math.sin(toRad(p2.lat)));
  }
  return Math.abs(total * R_EARTH * R_EARTH / 2);
}

/** Kompasrichting in graden (0-360, 0=noord) van a naar b */
function bearing(a, b) {
  const φ1 = toRad(pt(a).lat), φ2 = toRad(pt(b).lat);
  const Δλ = toRad(pt(b).lng - pt(a).lng);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Punt op afstand (m) en richting (graden) vanaf start */
function destination(start, brg, distM) {
  const δ = distM / R_EARTH, θ = toRad(brg);
  const φ1 = toRad(pt(start).lat), λ1 = toRad(pt(start).lng);
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1),
    Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return { lat: toDeg(φ2), lng: ((toDeg(λ2) + 540) % 360) - 180 };
}

/** Polygon-punt rond centrum (voor cirkels) */
function circleRing(center, radiusM, segs) {
  segs = segs || 64;
  const ring = [];
  for (let i = 0; i < segs; i++) {
    const p = destination(center, i * 360 / segs, radiusM);
    ring.push([p.lat, p.lng]);
  }
  ring.push(ring[0].slice());
  return ring;
}

function pt(v) { return Array.isArray(v) ? { lat: +v[0], lng: +v[1] } : { lat: +v.lat, lng: +v.lng }; }

/* ---------------- Eenheid-formaten (NL) ---------------- */
function nf(v, dec) {
  return v.toLocaleString('nl-NL', { minimumFractionDigits: dec || 0, maximumFractionDigits: dec == null ? 1 : dec });
}

function formatDistance(m, units) {
  if (!isFinite(m)) return '–';
  if (units === 'imperial') {
    const ft = m * 3.280839895;
    if (ft < 1000) return nf(ft, 0) + ' ft';
    const mi = m / 1609.344;
    return nf(mi, mi < 10 ? 2 : 1) + ' mi';
  }
  if (m < 1) return nf(m * 100, 0) + ' cm';
  if (m < 1000) return nf(m, m < 100 ? 1 : 0) + ' m';
  return nf(m / 1000, m < 10000 ? 2 : 1) + ' km';
}

function formatArea(m2, units) {
  if (!isFinite(m2)) return '–';
  if (units === 'imperial') {
    const ft2 = m2 * 10.763910417;
    if (ft2 < 43560) return nf(ft2, 0) + ' ft²';
    const acre = m2 / 4046.8564224;
    if (acre < 100) return nf(acre, 2) + ' acre';
    return nf(m2 / 2589988.110336, 2) + ' mi²';
  }
  if (m2 < 10000) return nf(m2, m2 < 100 ? 1 : 0) + ' m²';
  if (m2 < 1e6) return nf(m2 / 1e4, 2) + ' ha';
  return nf(m2 / 1e6, 2) + ' km²';
}

/** Compacte weergave van een bereik radius/afstand voor hints */
function formatRadius(m, units) { return formatDistance(m, units); }

const Coords = {
  R_EARTH, ddToDms, dmsToDd, format, parse, valid,
  utmZoneFromLng, latBand, toUtm, fromUtm,
  distance, pathLength, polygonArea, bearing, destination, circleRing, pt,
  formatDistance, formatArea, formatRadius, nf
};
const root = typeof window !== 'undefined' ? window : globalThis;
root.Coords = Coords;
if (typeof module !== 'undefined' && module.exports) module.exports = Coords;
})();
