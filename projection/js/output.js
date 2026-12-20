/* ============================================================
   output.js – het output-venster (wat de projector toont)

   - luistert naar de staat uit het bewerkvenster
   - tekent op output-resolutie, ingepast in dit venster
   - F = volledig scherm, Spatie = beeld zwart
   - verbergt de muispijl na stilte
   ============================================================ */
(function () {
  'use strict';
  const Pj = window.Pj;
  let canvas, ctx;
  let dirty = true;
  let hintTimer = null, cursorTimer = null;

  function resizeCanvas() {
    const st = Pj.store.state;
    const w = st.output.width, h = st.output.height;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    /* beeldverhouding vasthouden (geen vervorming op de projector) */
    const scale = Math.min(window.innerWidth / w, window.innerHeight / h);
    canvas.style.width = Math.round(w * scale) + 'px';
    canvas.style.height = Math.round(h * scale) + 'px';
  }

  function draw() {
    const st = Pj.store.state;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    Pj.draw.scene(ctx, st, {
      media: Pj.store.media,
      exp: 0.7,
      blackout: !!st.blackout
    });
    document.getElementById('outWait').hidden =
      !(Pj.store.state.surfaces.length === 0 && Pj.store.media.size === 0);
  }

  function loop() {
    if (dirty || Pj.media.anyPlaying()) {
      draw();
      dirty = false;
    }
    requestAnimationFrame(loop);
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      const p = document.documentElement.requestFullscreen &&
        document.documentElement.requestFullscreen();
      if (p && p.catch) p.catch(() => {});
    }
  }

  function init() {
    canvas = document.getElementById('outCanvas');
    ctx = canvas.getContext('2d');

    Pj.store.setRole('output');
    Pj.store.init();
    Pj.store.subscribe(reason => {
      if (reason === 'remote' || reason === 'media') resizeCanvas();
      dirty = true;
    });

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    /* begroeting: staat + media ophalen */
    Pj.store.send({ t: 'hello' });

    /* sneltoetsen */
    window.addEventListener('keydown', ev => {
      if (ev.key === 'f' || ev.key === 'F') { ev.preventDefault(); toggleFullscreen(); }
      else if (ev.key === ' ') {
        ev.preventDefault();
        Pj.store.toggleBlackout();
      } else if (ev.key === 'Escape' && document.fullscreenElement) {
        document.exitFullscreen();
      }
      wakeHint();
    });

    /* muispijl verbergen na 2,5 s stilte */
    document.addEventListener('mousemove', () => {
      document.body.classList.remove('hidecursor');
      wakeHint();
      clearTimeout(cursorTimer);
      cursorTimer = setTimeout(() => document.body.classList.add('hidecursor'), 2500);
    });
    cursorTimer = setTimeout(() => document.body.classList.add('hidecursor'), 2500);

    /* eerste begroeting daarna weg */
    hintTimer = setTimeout(() => {
      document.getElementById('outHint').classList.add('fade');
    }, 7000);

    requestAnimationFrame(loop);
  }

  function wakeHint() {
    const el = document.getElementById('outHint');
    if (el.classList.contains('fade')) {
      el.classList.remove('fade');
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => el.classList.add('fade'), 4000);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
