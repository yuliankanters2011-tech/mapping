/* app.js – start van het bewerkvenster */
(function () {
  'use strict';
  function boot() {
    Pj.store.init();                    // luisteraars voor output-venster
    const restored = Pj.store.restore();
    Pj.render.init();
    Pj.ui.init();

    const start = () => {
      Pj.store.commit('boot');          // staat delen met eventueel open output
      Pj.store.sendMedia();
      Pj.store.persistNow();
    };
    if (restored) Pj.media.hydrateAll().then(start).catch(start);
    else start();

    /* statusbalk: muispositie in output-coördinaten */
    setInterval(() => {
      const p = Pj.render.getStatusPos();
      const st = Pj.store.state;
      document.getElementById('stPos').textContent =
        p ? 'x ' + Math.round(p.x) + ' · y ' + Math.round(p.y) + ' px'
          : '–';
      document.getElementById('stRes').textContent =
        st.output.width + ' × ' + st.output.height;
    }, 250);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
