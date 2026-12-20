/* ============================================================
   geoio.js – import/export van GeoJSON, KML en GPX
   Pure functies: strings/objecten in → objecten uit.
   Interne feature-model:
     { id, kind:'point'|'line'|'polygon'|'circle'|'rect',
       name, description, color, weight, icon,
       point:[lat,lng] | latlngs:[[lat,lng]…] | center+radius | bounds }
   ============================================================ */
(function () {
'use strict';

const Coords = (typeof window !== 'undefined' && window.Coords) || require('./coords.js');
const uid = () => 'f-' + Math.random().toString(36).slice(2, 9);

const DEFAULTS = {
  color: '#2563eb', weight: 3, icon: '📍'
};

function baseProps(f) {
  return {
    kind: f.kind, name: f.name || '', description: f.description || '',
    color: f.color || DEFAULTS.color, weight: f.weight || DEFAULTS.weight,
    icon: f.icon || DEFAULTS.icon
  };
}

/* ============================ EXPORT ============================ */

function ringOf(f) {
  if (f.kind === 'circle') return Coords.circleRing(f.center, f.radius, 64);
  if (f.kind === 'rect') {
    const [[s, w], [n, e]] = f.bounds;
    return [[s, w], [s, e], [n, e], [n, w], [s, w]];
  }
  return null;
}

function featureToGeoJSON(f) {
  let geometry = null;
  if (f.kind === 'point') {
    geometry = { type: 'Point', coordinates: [f.point[1], f.point[0]] };
  } else if (f.kind === 'line') {
    geometry = { type: 'LineString', coordinates: f.latlngs.map(p => [p[1], p[0]]) };
  } else if (f.kind === 'polygon' || f.kind === 'circle' || f.kind === 'rect') {
    let ring = f.kind === 'polygon' ? f.latlngs.slice() : ringOf(f);
    if (f.kind === 'polygon') ring = ring.concat([ring[0].slice()]);
    geometry = { type: 'Polygon', coordinates: [ring.map(p => [p[1], p[0]])] };
  }
  return { type: 'Feature', properties: baseProps(f), geometry };
}

function toGeoJSON(features) {
  return {
    type: 'FeatureCollection',
    features: features.filter(f => f.kind !== 'measure').map(featureToGeoJSON)
  };
}

function toGeoJSONString(features) {
  return JSON.stringify(toGeoJSON(features), null, 2);
}

/* ---------------- KML ---------------- */
function kmlColor(hex, fill) {
  // KML gebruikt aabbggrr
  const h = (hex || '#2563eb').replace('#', '');
  const r = h.slice(0, 2), g = h.slice(2, 4), b = h.slice(4, 6);
  const alpha = Math.round((fill ? 0.35 : 1) * 255).toString(16).padStart(2, '0');
  return alpha + b + g + r;
}

function kmlCoords(latlngs, close) {
  let s = latlngs.map(p => `${p[1]},${p[0]},0`).join(' ');
  if (close) s += ' ' + latlngs[0][1] + ',' + latlngs[0][0] + ',0';
  return s;
}

function toKML(features, projectName) {
  const styles = [];
  let styleId = 0;
  const styleFor = f => {
    const id = 'sty' + (++styleId);
    styles.push(
      `  <Style id="${id}">
    <LineStyle><color>${kmlColor(f.color, false)}</color><width>${f.weight || 3}</width></LineStyle>
    <PolyStyle><color>${kmlColor(f.color, true)}</color></PolyStyle>
    <IconStyle><scale>1.1</scale></IconStyle>
  </Style>`);
    return id;
  };

  const parts = [];
  for (const f of features) {
    if (f.kind === 'measure') continue;
    const sid = styleFor(f);
    const name = escXml(f.name || defaultName(f.kind));
    const desc = escXml(f.description || '');
    let geom = '';
    if (f.kind === 'point') {
      geom = `<Point><coordinates>${f.point[1]},${f.point[0]},0</coordinates></Point>`;
    } else if (f.kind === 'line') {
      geom = `<LineString><coordinates>${kmlCoords(f.latlngs)}</coordinates></LineString>`;
    } else if (f.kind === 'polygon' || f.kind === 'circle' || f.kind === 'rect') {
      const ring = f.kind === 'polygon' ? f.latlngs : ringOf(f);
      geom = `<Polygon><outerBoundaryIs><LinearRing><coordinates>${kmlCoords(ring, true)}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
    }
    parts.push(
      `  <Placemark>
    <name>${name}</name>
    ${desc ? `<description>${desc}</description>` : ''}
    <styleUrl>#${sid}</styleUrl>
    ${geom}
  </Placemark>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
  <name>${escXml(projectName || 'Mapping project')}</name>
${styles.join('\n')}
${parts.join('\n')}
</Document>
</kml>`;
}

/* ---------------- GPX ---------------- */
function toGPX(features, projectName) {
  const wp = [], trk = [];
  for (const f of features) {
    if (f.kind === 'measure') continue;
    if (f.kind === 'point') {
      wp.push(`  <wpt lat="${f.point[0]}" lon="${f.point[1]}">
    <name>${escXml(f.name || 'Markering')}</name>
    ${f.description ? `<desc>${escXml(f.description)}</desc>` : ''}
  </wpt>`);
    } else if (f.kind === 'line') {
      trk.push(`  <trk>
    <name>${escXml(f.name || 'Lijn')}</name>
    <trkseg>
${f.latlngs.map(p => `      <trkpt lat="${p[0]}" lon="${p[1]}"/>`).join('\n')}
    </trkseg>
  </trk>`);
    } else if (f.kind === 'circle' || f.kind === 'rect') {
      const ring = ringOf(f);
      trk.push(`  <trk>
    <name>${escXml(f.name || defaultName(f.kind))}</name>
    <trkseg>
${ring.map(p => `      <trkpt lat="${p[0]}" lon="${p[1]}"/>`).join('\n')}
    </trkseg>
  </trk>`);
    }
    // polygon: GPX kent geen vlakken – wordt als trk-ring opgenomen
    else if (f.kind === 'polygon') {
      trk.push(`  <trk>
    <name>${escXml(f.name || 'Vlak')}</name>
    <trkseg>
${f.latlngs.concat([f.latlngs[0]]).map(p => `      <trkpt lat="${p[0]}" lon="${p[1]}"/>`).join('\n')}
    </trkseg>
  </trk>`);
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Mapping portable" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${escXml(projectName || 'Mapping project')}</name></metadata>
${wp.join('\n')}
${trk.join('\n')}
</gpx>`;
}

/* ============================ IMPORT ============================ */

function propsFromGeo(p) {
  p = p || {};
  const kindHint = (p.kind || p.type || '').toLowerCase();
  return {
    name: p.name || p.title || '',
    description: p.description || p.desc || p.notes || '',
    color: p.color || (typeof p['stroke'] === 'string' ? p['stroke'] : null) || DEFAULTS.color,
    weight: +p.weight || (typeof p['stroke-width'] === 'string' ? +p['stroke-width'] : null) || DEFAULTS.weight,
    icon: p.icon || DEFAULTS.icon,
    kindHint
  };
}

function fromGeoJSON(input) {
  const obj = typeof input === 'string' ? JSON.parse(input) : input;
  const feats = obj.type === 'FeatureCollection' ? obj.features
    : obj.type === 'Feature' ? [obj]
    : [{ type: 'Feature', properties: {}, geometry: obj }];
  const out = [];
  for (const ft of feats) {
    const g = ft && ft.geometry;
    if (!g) continue;
    const p = propsFromGeo(ft.properties);
    const push = (kind, data) => out.push(Object.assign({
      id: uid(), kind, color: DEFAULTS.color, weight: DEFAULTS.weight, icon: DEFAULTS.icon,
      createdAt: new Date().toISOString()
    }, p, data));

    const cs = g.coordinates;
    switch (g.type) {
      case 'Point':
        push('point', { point: [cs[1], cs[0]] });
        break;
      case 'MultiPoint':
        cs.forEach(c => push('point', { point: [c[1], c[0]] }));
        break;
      case 'LineString':
        push('line', { latlngs: cs.map(c => [c[1], c[0]]) });
        break;
      case 'MultiLineString':
        cs.forEach(l => push('line', { latlngs: l.map(c => [c[1], c[0]]) }));
        break;
      case 'Polygon': {
        const ring = (cs[0] || []).map(c => [c[1], c[0]]);
        if (ring.length >= 4) push('polygon', { latlngs: ring.slice(0, -1) });
        break;
      }
      case 'MultiPolygon':
        cs.forEach(poly => {
          const ring = (poly[0] || []).map(c => [c[1], c[0]]);
          if (ring.length >= 4) push('polygon', { latlngs: ring.slice(0, -1) });
        });
        break;
    }
  }
  return out;
}

/* ---------------- KML import ---------------- */
function fromKML(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Ongeldige KML-structuur');

  // document-brede styles → id → kleur
  const styleColors = {};
  doc.querySelectorAll('Style').forEach(st => {
    const id = st.getAttribute('id');
    if (!id) return;
    const line = st.querySelector('LineStyle > color');
    const poly = st.querySelector('PolyStyle > color');
    const c = (poly && poly.textContent) || (line && line.textContent);
    if (c) styleColors[id] = kmlHexToRgb(c.trim());
  });

  const out = [];
  doc.querySelectorAll('Placemark').forEach(pm => {
    const name = (pm.querySelector('name') || {}).textContent || '';
    const description = (pm.querySelector('description') || {}).textContent || '';
    let color = DEFAULTS.color;
    const su = pm.querySelector('styleUrl');
    if (su) {
      const id = su.textContent.replace(/^#/, '');
      if (styleColors[id]) color = styleColors[id];
    }
    const inline = pm.querySelector('LineStyle > color, PolyStyle > color');
    if (inline && inline.textContent) color = kmlHexToRgb(inline.textContent.trim());

    const base = {
      id: uid(), name: name.trim(), description: description.trim(), color,
      weight: DEFAULTS.weight, icon: DEFAULTS.icon, createdAt: new Date().toISOString()
    };

    const ptEl = pm.querySelector('Point > coordinates');
    if (ptEl) {
      const c = parseKmlCoord(ptEl.textContent);
      if (c) out.push(Object.assign(base, { kind: 'point', point: c }));
      return;
    }
    const lsEl = pm.querySelector('LineString > coordinates');
    if (lsEl) {
      const pts = parseKmlCoords(lsEl.textContent);
      if (pts.length >= 2) out.push(Object.assign(base, { kind: 'line', latlngs: pts }));
      return;
    }
    const polyEl = pm.querySelector('Polygon outerBoundaryIs LinearRing > coordinates');
    if (polyEl) {
      let pts = parseKmlCoords(polyEl.textContent);
      if (pts.length >= 4) {
        if (samePoint(pts[0], pts[pts.length - 1])) pts = pts.slice(0, -1);
        out.push(Object.assign(base, { kind: 'polygon', latlngs: pts }));
      }
      return;
    }
    const track = pm.querySelector('Track');
    if (track) {
      const pts = Array.from(track.querySelectorAll('coord')).map(c => {
        const [lng, lat] = c.textContent.trim().split(/\s+/).map(Number);
        return [lat, lng];
      });
      if (pts.length >= 2) out.push(Object.assign(base, { kind: 'line', latlngs: pts }));
    }
  });
  return out;
}

function kmlHexToRgb(c) {
  c = c.replace('#', '');
  if (c.length !== 8) return DEFAULTS.color;
  return '#' + c.slice(6, 8) + c.slice(4, 6) + c.slice(2, 4); // aabbggrr → rrggbb
}
function parseKmlCoord(s) {
  const p = s.trim().split(',').map(v => parseFloat(v));
  if (p.length >= 2 && isFinite(p[0]) && isFinite(p[1])) return [p[1], p[0]];
  return null;
}
function parseKmlCoords(s) {
  return s.trim().split(/\s+/).map(parseKmlCoord).filter(Boolean);
}
function samePoint(a, b) { return a && b && Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9; }

/* ---------------- GPX import ---------------- */
function fromGPX(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Ongeldige GPX-structuur');
  const out = [];
  const mk = (kind, data, name, desc) => out.push(Object.assign({
    id: uid(), kind, color: DEFAULTS.color, weight: DEFAULTS.weight,
    icon: DEFAULTS.icon, name: name || '', description: desc || '',
    createdAt: new Date().toISOString()
  }, data));

  doc.querySelectorAll('wpt').forEach(w => {
    const lat = parseFloat(w.getAttribute('lat')), lng = parseFloat(w.getAttribute('lon'));
    if (Coords.valid(lat, lng)) {
      mk('point', { point: [lat, lng] },
        (w.querySelector('name') || {}).textContent || '',
        (w.querySelector('desc') || {}).textContent || '');
    }
  });
  doc.querySelectorAll('trk').forEach(t => {
    const pts = [];
    t.querySelectorAll('trkpt').forEach(p => {
      const lat = parseFloat(p.getAttribute('lat')), lng = parseFloat(p.getAttribute('lon'));
      if (Coords.valid(lat, lng)) pts.push([lat, lng]);
    });
    if (pts.length >= 2) {
      mk('line', { latlngs: pts },
        (t.querySelector('name') || {}).textContent || '',
        (t.querySelector('desc') || {}).textContent || '');
    }
  });
  doc.querySelectorAll('rte').forEach(t => {
    const pts = [];
    t.querySelectorAll('rtept').forEach(p => {
      const lat = parseFloat(p.getAttribute('lat')), lng = parseFloat(p.getAttribute('lon'));
      if (Coords.valid(lat, lng)) pts.push([lat, lng]);
    });
    if (pts.length >= 2) mk('line', { latlngs: pts }, (t.querySelector('name') || {}).textContent || '');
  });
  return out;
}

/* ---------------- automatisch type herkennen ---------------- */
function importAny(text, filename) {
  const fn = (filename || '').toLowerCase();
  let trimmed = text.trim();
  if (fn.endsWith('.gpx') || /^<gpx[\s>]/i.test(trimmed)) return { format: 'GPX', features: fromGPX(text) };
  if (fn.endsWith('.kml') || /^<kml[\s>]/i.test(trimmed)) return { format: 'KML', features: fromKML(text) };
  if (fn.endsWith('.geojson') || fn.endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return { format: 'GeoJSON', features: fromGeoJSON(text) };
  }
  // laatste poging: XML met placemarks
  if (trimmed.startsWith('<?xml')) {
    if (/gpx/i.test(trimmed.slice(0, 300))) return { format: 'GPX', features: fromGPX(text) };
    return { format: 'KML', features: fromKML(text) };
  }
  throw new Error('Bestandstype niet herkend (verwacht GeoJSON, KML of GPX)');
}

function defaultName(kind) {
  return { point: 'Markering', line: 'Lijn', polygon: 'Vlak', circle: 'Cirkel', rect: 'Rechthoek' }[kind] || 'Object';
}

function escXml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const GeoIO = {
  toGeoJSON, toGeoJSONString, toKML, toGPX,
  fromGeoJSON, fromKML, fromGPX, importAny, defaultName, ringOf
};
const root = typeof window !== 'undefined' ? window : globalThis;
root.GeoIO = GeoIO;
if (typeof module !== 'undefined' && module.exports) module.exports = GeoIO;
})();
