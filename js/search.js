/* ============================================================
   search.js – zoeken naar plaatsen (Nominatim) + coördinaten
   Werkt alleen met internetverbinding.
   ============================================================ */
(function () {
'use strict';

const U = window.Util;

const Search = {
  timer: null,
  lastQuery: '',
  results: []
};

Search.init = function () {
  const input = U.$('#search-input');
  const clear = U.$('#search-clear');

  input.addEventListener('input', () => {
    clear.hidden = !input.value;
    clearTimeout(this.timer);
    const q = input.value.trim();
    if (!q) { this.hide(); return; }
    this.timer = setTimeout(() => this.query(q), 420);
  });

  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(this.timer);
      this.query(input.value.trim(), true);
    } else if (e.key === 'Escape') {
      this.hide();
      input.blur();
    } else if (e.key === 'ArrowDown') {
      const first = U.$('#search-results .sr-item');
      if (first) { e.preventDefault(); first.focus(); }
    }
  });

  clear.addEventListener('click', () => {
    input.value = '';
    clear.hidden = true;
    this.hide();
    input.focus();
  });

  document.addEventListener('click', e => {
    if (!U.$('#search-box').contains(e.target)) this.hide();
  });
};

Search.query = async function (q, immediate) {
  if (!q) return;
  const status = U.$('#search-status');
  const box = U.$('#search-results');

  // eerst proberen als coördinaat (werkt ook offline)
  const asCoord = Coords.parse(q);
  if (asCoord && /^[-\d.,\s'":NSEWnwse°]+$/.test(q) && this._looksLikeCoord(q, asCoord)) {
    this.hide();
    this.gotoCoord(asCoord, q);
    return;
  }

  this.lastQuery = q;
  status.hidden = false;
  status.textContent = 'Zoeken naar "' + q + '"…';
  box.hidden = true;

  try {
    const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=nl&q=' +
      encodeURIComponent(q);
    const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (this.lastQuery !== q) return; // verouderd verzoek

    if (!data.length) {
      status.textContent = 'Niets gevonden voor "' + q + '".';
      status.hidden = false;
      box.hidden = true;
      return;
    }
    this.results = data;
    this.render(data);
  } catch (err) {
    console.warn('zoekfout', err);
    status.textContent = 'Zoeken mislukt – is er internetverbinding?';
    status.hidden = false;
    box.hidden = true;
  }
};

Search._looksLikeCoord = function (q, c) {
  // voorkom dat "12" of "test" als coördinaat wordt opgevat
  if (!/\d/.test(q)) return false;
  const hasComma = /,/.test(q);
  const nums = (q.match(/-?\d+(?:[.,]\d+)?/g) || []).length;
  if (/[°'"]/.test(q)) return true;
  return hasComma && nums >= 2 && Math.abs(c.lat) <= 90 && Math.abs(c.lng) <= 180;
};

Search.render = function (data) {
  const box = U.$('#search-results');
  U.$('#search-status').hidden = true;
  box.innerHTML = '';
  box.hidden = false;

  data.forEach(r => {
    const parts = String(r.display_name || '').split(',');
    const name = parts[0] || '';
    const sub = parts.slice(1, 4).join(',').trim();
    const item = U.el('div', { class: 'sr-item', tabindex: '0' },
      '<div class="sr-main"><div class="sr-name">' + U.esc(name) +
      '</div><div class="sr-sub">' + U.esc(sub) + '</div></div>' +
      '<span class="sr-pin" title="Markering plaatsen">📌</span>');

    const go = () => {
      const lat = parseFloat(r.lat), lng = parseFloat(r.lon);
      if (!Coords.valid(lat, lng)) return;
      const bbox = r.boundingbox && r.boundingbox.map(Number);
      this.hide();
      U.$('#search-input').value = name + (parts[1] ? ', ' + parts[1].trim() : '');
      U.$('#search-clear').hidden = false;
      if (bbox && bbox.length === 4 && isFinite(bbox[0])) {
        const b = L.latLngBounds([bbox[0], bbox[2]], [bbox[1], bbox[3]]);
        if (b.isValid() && b.getNorth() - b.getSouth() < 0.02 && b.getEast() - b.getWest() < 0.02) {
          App.map.flyTo([lat, lng], 16, { duration: .8 });
        } else App.map.flyToBounds(b.pad(0.15), { duration: .8 });
      } else {
        App.map.flyTo([lat, lng], 15, { duration: .8 });
      }
    };

    item.addEventListener('click', go);
    item.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    item.querySelector('.sr-pin').addEventListener('click', e => {
      e.stopPropagation();
      const lat = parseFloat(r.lat), lng = parseFloat(r.lon);
      if (!Coords.valid(lat, lng)) return;
      const f = App.addFeature({
        kind: 'point',
        point: [lat, lng],
        name: name,
        description: r.display_name || ''
      });
      this.hide();
      App.select(f.id);
      App.map.flyTo([lat, lng], Math.max(App.map.getZoom(), 15), { duration: .7 });
      U.toast('Markering geplaatst: ' + name, 'ok');
    });
    box.appendChild(item);
  });
};

Search.gotoCoord = function (c, raw) {
  App.map.flyTo([c.lat, c.lng], Math.max(App.map.getZoom(), 16), { duration: .8 });
  U.toast('Ga naar ' + Coords.format(c.lat, c.lng, App.settings.coordFormat), 'ok', 2500);
};

Search.hide = function () {
  U.$('#search-results').hidden = true;
  U.$('#search-status').hidden = true;
};

window.Search = Search;
})();
