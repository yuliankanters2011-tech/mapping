/* ============================================================
   util.js – DOM-hulpjes, iconen, meldingen, dialoogvensters
   ============================================================ */
(function () {
'use strict';

/* ---------------- SVG-iconen (lucide-achtig) ---------------- */
const ICONS = {
  cursor:    '<path d="M4 3l7 17 2.6-6.4L20 11z"/>',
  pin:       '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/>',
  polyline:  '<polyline points="4 17 9 10.5 13 14 20 6"/><circle cx="4" cy="17" r="1.6"/><circle cx="20" cy="6" r="1.6"/>',
  polygon:   '<path d="M12 3.5l8 5.5-3 10H7l-3-10z"/>',
  rect:      '<rect x="4" y="6" width="16" height="12" rx="1.5"/>',
  circle:    '<circle cx="12" cy="12" r="8"/>',
  ruler:     '<path d="M3 17L17 3l4 4L7 21z"/><path d="M8 12l2 2M11 9l2 2M14 6l2 2"/>',
  search:    '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
  crosshair: '<circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  record:    '<circle cx="12" cy="12" r="5.5" fill="currentColor" stroke="none"/>',
  folder:    '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  save:      '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v6h7V3"/><rect x="8" y="13" width="8" height="8"/>',
  download:  '<path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M4 21h16"/>',
  printer:   '<path d="M7 8V3h10v5"/><path d="M7 17H4a1 1 0 0 1-1-1v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a1 1 0 0 1-1 1h-3"/><rect x="7" y="14" width="10" height="7"/>',
  settings:  '<path d="M4 7h10M18 7h2M4 12h2M10 12h10M4 17h8M16 17h4"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="14" cy="17" r="2"/>',
  help:      '<circle cx="12" cy="12" r="9"/><path d="M9.3 9a2.8 2.8 0 0 1 5.4 1c0 1.9-2.7 2.2-2.7 4"/><circle cx="12" cy="17.5" r="1" fill="currentColor" stroke="none"/>',
  menu:      '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close:     '<path d="M6 6l12 12M18 6L6 18"/>',
  trash:     '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 14h10l1-14"/><path d="M10 11v6M14 11v6"/>',
  copy:      '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  fit:       '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><circle cx="12" cy="12" r="2.5"/>',
  plus:      '<path d="M12 5v14M5 12h14"/>',
  zoomin:    '<circle cx="11" cy="11" r="7"/><path d="M11 8v6M8 11h6M16.5 16.5L21 21"/>',
  zoomout:   '<circle cx="11" cy="11" r="7"/><path d="M8 11h6M16.5 16.5L21 21"/>',
  edit:      '<path d="M4 20h4L20 8l-4-4L4 16z"/>',
  info:      '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.5" r="1" fill="currentColor" stroke="none"/>',
  globe:     '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>'
};

function iconSvg(name, cls) {
  const p = ICONS[name] || '';
  return '<svg class="icon ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + p + '</svg>';
}

/* Vult alle <span data-icon="x"> met de bijhorende svg */
function hydrateIcons(root) {
  (root || document).querySelectorAll('[data-icon]').forEach(el => {
    if (el.dataset.iconDone) return;
    el.innerHTML = iconSvg(el.dataset.icon);
    el.dataset.iconDone = '1';
  });
}

/* ---------------- DOM / algemeen ---------------- */
const $ = sel => document.querySelector(sel);
const $$ = sel => Array.from(document.querySelectorAll(sel));

function el(tag, attrs, html) {
  const n = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    if (k === 'class') n.className = attrs[k];
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), attrs[k]);
    else n.setAttribute(k, attrs[k]);
  }
  if (html != null) n.innerHTML = html;
  return n;
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function uid(prefix) {
  return (prefix || 'id') + '-' + Date.now().toString(36) + '-' +
         Math.random().toString(36).slice(2, 7);
}

function debounce(fn, ms) {
  let t;
  return function () {
    const args = arguments, self = this;
    clearTimeout(t);
    t = setTimeout(() => fn.apply(self, args), ms);
  };
}

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

/* ---------------- Meldingen (toasts) ---------------- */
function toast(msg, type, ms) {
  const host = $('#toasts');
  if (!host) return;
  const t = el('div', { class: 'toast ' + (type || '') }, esc(msg));
  host.appendChild(t);
  setTimeout(() => {
    t.style.transition = 'opacity .3s';
    t.style.opacity = '0';
    setTimeout(() => t.remove(), 320);
  }, ms || (type === 'err' ? 5200 : 3200));
}

/* ---------------- Dialoogvenster ---------------- */
let modalCloser = null;

function modal(opts) {
  const root = $('#modal-root');
  $('#modal-title').textContent = opts.title || '';
  const body = $('#modal-body');
  body.innerHTML = opts.html || '';
  if (opts.bodyNode) body.appendChild(opts.bodyNode);

  const actions = $('#modal-actions');
  actions.innerHTML = '';
  (opts.actions || [{ label: 'Sluiten', primary: true }]).forEach(a => {
    const b = el('button', { class: 'btn ' + (a.primary ? 'primary' : (a.danger ? 'danger' : 'ghost')) }, esc(a.label));
    b.addEventListener('click', () => {
      if (a.onClick && a.onClick() === false) return; // false = niet sluiten
      if (!a.stayOpen) closeModal();
    });
    actions.appendChild(b);
  });

  root.hidden = false;
  modalCloser = opts.onClose || null;

  const first = body.querySelector('input, textarea, select, button');
  if (first) setTimeout(() => first.focus(), 30);

  return { close: closeModal, body, actions };
}

function closeModal() {
  $('#modal-root').hidden = true;
  $('#modal-body').innerHTML = '';
  const c = modalCloser; modalCloser = null;
  if (c) c();
}
function modalOpen() { return !$('#modal-root').hidden; }

function confirmDialog(msg, okLabel, cancelLabel) {
  return new Promise(resolve => {
    modal({
      title: 'Bevestigen',
      html: '<p>' + esc(msg) + '</p>',
      actions: [
        { label: cancelLabel || 'Annuleren', onClick: () => resolve(false) },
        { label: okLabel || 'Bevestigen', primary: true, onClick: () => resolve(true) }
      ],
      onClose: () => resolve(false)
    });
  });
}

/* ---------------- Bestanden ---------------- */
function download(filename, content, mime) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function pickFile(accept, cb) {
  const inp = $('#file-input');
  inp.accept = accept || '';
  inp.value = '';
  inp.onchange = () => {
    const f = inp.files && inp.files[0];
    if (f) cb(f);
    inp.onchange = null;
  };
  inp.click();
}

function readFileText(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error || new Error('leesfout'));
    r.readAsText(file);
  });
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    // fallback voor oudere browsers / file://
    try {
      const ta = el('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e2) { return false; }
  }
}

function downloadName(base, ext) {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return base.replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '') + '_' +
    d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' +
    p(d.getHours()) + p(d.getMinutes()) + '.' + ext;
}

/* Exporteerbaar maken voor Node-tests */
const Util = {
  ICONS, iconSvg, hydrateIcons, $, $$, el, esc, uid, debounce, clamp,
  toast, modal, closeModal, modalOpen, confirmDialog,
  download, pickFile, readFileText, copyText, downloadName
};
window.Util = Util;
if (typeof module !== 'undefined' && module.exports) module.exports = Util;
})();
