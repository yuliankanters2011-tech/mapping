/* ============================================================
   render.js – vertaalt interne feature-modellen naar Leaflet-lagen
   (inclusief selectie-highlight, hover-labels, bewerkingshandvatten)
   ============================================================ */
(function () {
'use strict';

const Render = {
  map: null,
  group: null,          // L.layerGroup met alle feature-lagen
  handles: null,        // L.layerGroup voor bewerkingshandvatten
  layers: new Map(),    // featureId → leaflet layer
  hoveredId: null,
  _draggingHandle: false
};

Render.init = function (map) {
  this.map = map;
  this.group = L.layerGroup().addTo(map);
  this.handles = L.layerGroup().addTo(map);

  /* automatisch tekenen zodra objecten veranderen */
  App.on('feature-added', f => this.add(f));
  App.on('feature-removed', f => this.remove(f.id));
  App.on('feature-updated', f => this.refresh(f));
  App.on('features-cleared', () => this.clear());
  App.on('features-restored', () => this.rebuildAll());
  App.on('selection', f => this.setSelection(f));
};

/* ---------------- icoon voor markeringen ---------------- */
function pinIcon(color, emoji, selected) {
  const size = selected ? 36 : 30;
  const html =
    '<div class="pin-icon' + (selected ? ' selected' : '') + '" style="width:' + size + 'px;height:' + size + 'px">' +
    '<svg viewBox="0 0 32 40" width="' + size + '" height="' + (size * 1.25) + '">' +
    '<path d="M16 1C8.3 1 2 7.3 2 15c0 10.2 14 24 14 24s14-13.8 14-24C30 7.3 23.7 1 16 1z" fill="' + color + '" stroke="#fff" stroke-width="2"/>' +
    '<circle cx="16" cy="15" r="9.5" fill="#fff" fill-opacity=".92"/>' +
    '<text x="16" y="19.5" text-anchor="middle" font-size="13">' + (emoji || '📍') + '</text>' +
    '</svg></div>';
  return L.divIcon({ className: '', html, iconSize: [size, size * 1.25], iconAnchor: [size / 2, size * 1.25] });
}

/* ---------------- stijl ---------------- */
function styleOf(f, selected) {
  const w = (f.weight || 3) + (selected ? 2 : 0);
  return {
    color: f.color || '#2563eb',
    weight: w,
    opacity: selected ? 1 : 0.9,
    fillColor: f.color || '#2563eb',
    fillOpacity: f.kind === 'line' || f.kind === 'point' ? 0 : (selected ? 0.32 : 0.18),
    dashArray: selected ? '8 5' : null,
    lineCap: 'round',
    lineJoin: 'round'
  };
}

/* ---------------- aanmaken ---------------- */
function makeLayer(f, selected) {
  let layer;
  if (f.kind === 'point') {
    layer = L.marker(f.point, {
      icon: pinIcon(f.color, f.icon, selected),
      draggable: false,
      riseOnHover: true
    });
  } else if (f.kind === 'line') {
    layer = L.polyline(f.latlngs, styleOf(f, selected));
  } else if (f.kind === 'polygon') {
    layer = L.polygon(f.latlngs, styleOf(f, selected));
  } else if (f.kind === 'circle') {
    layer = L.circle(f.center, Object.assign({ radius: f.radius }, styleOf(f, selected)));
  } else if (f.kind === 'rect') {
    const b = L.latLngBounds(f.bounds[0], f.bounds[1]);
    layer = L.rectangle(b, styleOf(f, selected));
  }
  if (!layer) return null;
  layer.featureId = f.id;
  return layer;
}

Render.add = function (f) {
  if (this.layers.has(f.id)) { this.refresh(f); return; } // idempotent
  const selected = App.selectedId === f.id;
  const layer = makeLayer(f, selected);
  if (!layer) return;
  layer.addTo(this.group);
  this._bind(layer, f);
  this.layers.set(f.id, layer);
};

Render.remove = function (id) {
  const l = this.layers.get(id);
  if (l) { this.map.removeLayer(l); this.layers.delete(id); }
};

Render.refresh = function (f) {
  const old = this.layers.get(f.id);
  const selected = App.selectedId === f.id;
  if (old) this.map.removeLayer(old);
  const layer = makeLayer(f, selected);
  if (!layer) return;
  layer.addTo(this.group);
  this._bind(layer, f);
  this.layers.set(f.id, layer);
  if (selected) this.showHandles(f);
};

Render.clear = function () {
  this.layers.forEach(l => this.map.removeLayer(l));
  this.layers.clear();
  this.handles.clearLayers();
};

Render.rebuildAll = function () {
  this.clear();
  App.features.forEach(f => this.add(f));
};

Render._bind = function (layer, f) {
  layer.on('click', e => {
    if (Draw.isDrawing()) return;         // klik mag doorgaan naar de kaart
    L.DomEvent.stopPropagation(e);
    App.select(f.id);
    if (App.tool !== 'select') App.setTool('select');
  });
  layer.on('mouseover', () => {
    if (Draw.isDrawing()) return;
    if (App.settings.showNames && f.name && !this._draggingHandle) {
      layer.bindTooltip(f.name, { className: 'name-tip', direction: 'top', sticky: false, permanent: false });
      layer.openTooltip && layer.openTooltip();
    }
    if (App.selectedId !== f.id && layer.setStyle && f.kind !== 'point') {
      try { layer.setStyle({ weight: (f.weight || 3) + 1.5, fillOpacity: Math.min(0.3, (f.kind === 'line' ? 0 : 0.26)) }); } catch (e) {}
    }
  });
  layer.on('mouseout', () => {
    if (layer.closeTooltip) layer.closeTooltip();
    if (App.selectedId !== f.id && layer.setStyle && f.kind !== 'point') {
      try { layer.setStyle(styleOf(f, false)); } catch (e) {}
    }
  });
  layer.on('contextmenu', e => {
    if (Draw.isDrawing()) return;
    L.DomEvent.stopPropagation(e);
    if (window.UI && window.UI.showContextMenu) window.UI.showContextMenu(e, f);
  });
  if (f.kind === 'point') {
    layer.on('dragstart', () => { this._draggingHandle = true; });
    layer.on('drag', e => {
      const p = e.target.getLatLng();
      const m = App.getFeature(f.id);
      if (m) { m.point = [p.lat, p.lng]; }
    });
    layer.on('dragend', () => {
      this._draggingHandle = false;
      const m = App.getFeature(f.id);
      if (m) { App.emit('feature-updated', m); App.changed(); }
    });
  }
};

/* ---------------- selectie / handvatten ---------------- */

Render.setSelection = function (f) {
  // bestaande lagen opnieuw stylen
  this.layers.forEach((layer, id) => {
    const m = App.getFeature(id);
    if (!m) return;
    const sel = f && f.id === id;
    if (m.kind === 'point') {
      layer.setIcon(pinIcon(m.color, m.icon, sel));
      if (layer.dragging) {
        if (sel && App.tool === 'select') layer.dragging.enable(); else layer.dragging.disable();
      }
    } else if (layer.setStyle) {
      try { layer.setStyle(styleOf(m, sel)); } catch (e) {}
    }
  });
  this.handles.clearLayers();
  if (f) this.showHandles(f);
};

Render.showHandles = function (f) {
  this.handles.clearLayers();
  if (!f || App.tool !== 'select') return;
  const H = this.handles;
  const mk = (latlng, kind, idx, opts) => {
    const m = L.circleMarker(latlng, Object.assign({
      radius: 6,
      color: '#fff',
      weight: 2,
      fillColor: '#3b82f6',
      fillOpacity: 1,
      className: 'handle'
    }, opts || {}));
    m.featureId = f.id;
    m.handleKind = kind;
    m.handleIdx = idx;
    m.on('mousedown', e => {
      L.DomEvent.stopPropagation(e);
      L.DomEvent.preventDefault(e);
      this._startHandleDrag(m, e);
    });
    m.on('click', e => {
      L.DomEvent.stopPropagation(e);
      if (kind === 'mid') this._insertVertex(f, idx);
    });
    H.addLayer(m);
    return m;
  };

  if (f.kind === 'line' || f.kind === 'polygon') {
    const pts = f.latlngs;
    pts.forEach((p, i) => mk(p, 'vertex', i));
    // tussenpunten voor nieuw punt toevoegen
    const n = f.kind === 'polygon' ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      mk([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], 'mid', i + 1, {
        radius: 4, fillColor: '#fff', color: '#3b82f6', fillOpacity: .9, className: 'handle mid'
      });
    }
  } else if (f.kind === 'circle') {
    mk(f.center, 'center', 0, { fillColor: '#22c55e' });
    const edge = Coords.destination(f.center, 90, f.radius);
    mk([edge.lat, edge.lng], 'radius', 0, { fillColor: '#f59e0b' });
  } else if (f.kind === 'rect') {
    const [[s, w], [n, e]] = f.bounds;
    mk([s, w], 'corner', 0);
    mk([s, e], 'corner', 1);
    mk([n, e], 'corner', 2);
    mk([n, w], 'corner', 3);
  }
};

Render._startHandleDrag = function (marker, e) {
  const f = App.getFeature(marker.featureId);
  if (!f) return;
  this._draggingHandle = true;
  const map = this.map;
  const kind = marker.handleKind;
  const idx = marker.handleIdx;

  const onMove = ev => {
    const ll = ev.latlng;
    if (kind === 'vertex') {
      f.latlngs[idx] = [ll.lat, ll.lng];
      this._updateGeom(f);
    } else if (kind === 'mid') {
      // tijdens slepen: gewoon bijgewerkt na insert
    } else if (kind === 'center') {
      f.center = [ll.lat, ll.lng];
      this._updateGeom(f);
    } else if (kind === 'radius') {
      f.radius = Math.max(1, Coords.distance(f.center, ll));
      this._updateGeom(f);
      marker.setLatLng(Coords.destination(f.center, 90, f.radius));
    } else if (kind === 'corner') {
      const c = [[ll.lat, ll.lng]].concat(f.bounds);
      const lats = c.map(p => p[0]), lngs = c.map(p => p[1]);
      const s = Math.min.apply(null, lats), n = Math.max.apply(null, lats);
      const w = Math.min.apply(null, lngs), e = Math.max.apply(null, lngs);
      f.bounds = [[s, w], [n, e]];
      this._updateGeom(f);
      // houd overige hoeken bij
      this.showHandles(f);
    }
  };
  const onUp = () => {
    map.off('mousemove', onMove);
    map.off('mouseup', onUp);
    this._draggingHandle = false;
    this.showHandles(f);
    App.emit('feature-updated', f);
    App.changed();
  };
  map.on('mousemove', onMove);
  map.on('mouseup', onUp);
};

Render._updateGeom = function (f) {
  const layer = this.layers.get(f.id);
  if (!layer) return;
  if (f.kind === 'line' || f.kind === 'polygon') layer.setLatLngs(f.latlngs);
  else if (f.kind === 'circle') { layer.setLatLng(f.center); layer.setRadius(f.radius); }
  else if (f.kind === 'rect') layer.setBounds(L.latLngBounds(f.bounds[0], f.bounds[1]));
  else if (f.kind === 'point') layer.setLatLng(f.point);
};

Render._insertVertex = function (f, idx) {
  const pts = f.latlngs;
  const n = pts.length;
  let a, b, at;
  if (idx >= n) { a = pts[n - 1]; b = pts[0]; at = n; }        // tussen laatste en eerste (vlak)
  else { a = pts[idx - 1]; b = pts[idx]; at = idx; }
  if (!a || !b) return;
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  pts.splice(at, 0, mid);
  this._updateGeom(f);
  this.showHandles(f);
  App.emit('feature-updated', f);
  App.changed();
};

/* passende zoom om alles te tonen */
Render.fitAll = function () {
  const layers = [];
  this.layers.forEach(l => layers.push(l));
  if (!layers.length) {
    window.Util.toast('Nog geen objecten om te tonen', 'warn');
    return;
  }
  const b = L.latLngBounds([]);
  layers.forEach(l => { try { b.extend(l.getBounds ? l.getBounds() : l.getLatLng()); } catch (e) {} });
  if (b.isValid()) this.map.fitBounds(b.pad(0.12), { animate: true });
};

window.Render = Render;
})();
