/* ============================================================
   screens.js – schermen/monitoren detecteren en het
   output-venster ergens plaatsen.

   - Window-management-API (getScreenDetails) als die beschikbaar
     is (Edge/Chrome, file:// telt als veilige context)
   - anders terugval: alleen het huidige scherm
   - plaatsen gebeurt vanuit het bewerkvenster op z'n vensterreferentie
   ============================================================ */
(function (g) {
  'use strict';
  const Pj = g.Pj = g.Pj || {};

  function currentBounds() {
    const sc = window.screen || {};
    return {
      left: sc.availLeft || 0,
      top: sc.availTop || 0,
      width: sc.availWidth || 1920,
      height: sc.availHeight || 1080
    };
  }

  /* Lijst met schermen. Retourneert:
     { api: true|false, screens: [{index,label,left,top,width,height,current}] } */
  async function list() {
    const cur = currentBounds();
    if (typeof window.getScreenDetails === 'function') {
      try {
        const details = await window.getScreenDetails();
        const screens = (details.screens || []).map((s, i) => ({
          index: i,
          label: s.label || ('Scherm ' + (i + 1)),
          left: s.availLeft,
          top: s.availTop,
          width: s.availWidth,
          height: s.availHeight,
          current: !!(details.currentScreen && s === details.currentScreen)
        }));
        if (!screens.length) throw new Error('geen schermen');
        if (!screens.some(s => s.current)) screens[0].current = true;
        return { api: true, screens: screens };
      } catch (e) {
        /* geweigerd, niet ondersteund of onverwachte fout → terugval */
      }
    }
    return {
      api: false,
      screens: [{
        index: 0, label: 'Huidig scherm',
        left: cur.left, top: cur.top,
        width: cur.width, height: cur.height,
        current: true
      }]
    };
  }

  /* Het output-venster verplaatsen. keuze:
       { type: 'window' }                       → gewoon venster
       { type: 'fill',  bounds, label }         → huidig/ander scherm vullen
       { type: 'screen', bounds, label }        → exact op dat scherm
     Retourneert 'window' | 'screen'. */
  function place(win, keuze) {
    if (!win || win.closed) return null;
    try { win.focus(); } catch (e) { /* mag niet */ }

    if (keuze.type === 'window') {
      Pj.store.send({ t: 'mode', mode: 'windowed' });
      const cur = currentBounds();
      try {
        win.moveTo(cur.left + 60, cur.top + 60);
        win.resizeTo(1024, 600);
      } catch (e) { /* browser weigert verplaatsen */ }
      return 'window';
    }

    const b = keuze.bounds;
    /* eerst uit fullscreen (verplaatsen werkt anders niet), dan plaatsen */
    Pj.store.send({ t: 'mode', mode: 'windowed' });
    setTimeout(() => {
      try {
        win.moveTo(b.left, b.top);
        win.resizeTo(b.width, b.height);
      } catch (e) { /* mag niet */ }
      Pj.store.send({ t: 'mode', mode: 'screen', label: keuze.label || '' });
    }, 180);
    return 'screen';
  }

  Pj.screens = { list, place, currentBounds };
})(typeof window !== 'undefined' ? window : globalThis);
