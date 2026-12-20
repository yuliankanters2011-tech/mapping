/* util.js – kleine hulpjes (browser + node) */
(function (g) {
  'use strict';
  const Pj = g.Pj = g.Pj || {};

  Pj.util = {
    $(sel, root) { return (root || document).querySelector(sel); },
    $$(sel, root) { return Array.from((root || document).querySelectorAll(sel)); },

    clamp(v, a, b) { return v < a ? a : v > b ? b : v; },

    uid(prefix) {
      return (prefix || 'x') + Math.random().toString(36).slice(2, 9);
    },

    fmt(n, d) {
      if (d === undefined) d = 0;
      return Number(n).toFixed(d);
    },

    download(name, text, mime) {
      const blob = new Blob([text], { type: mime || 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    },

    readAsDataURL(blob) {
      return new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result);
        fr.onerror = () => reject(new Error('bestand niet leesbaar'));
        fr.readAsDataURL(blob);
      });
    },

    /* datumnaam voor projectbestanden: 2026-12-20 */
    dateStamp() {
      const d = new Date();
      const p = n => String(n).padStart(2, '0');
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
