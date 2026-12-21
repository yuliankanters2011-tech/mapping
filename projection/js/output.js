/* ============================================================
   output.js – het output-venster (wat de projector toont)

   - luistert naar de staat uit het bewerkvenster (3 kanalen)
   - tekent op output-resolutie, ingepast in dit venster
   - verbindingsstatus + duidelijke meldingen i.p.v. een doodzwart
     beeld: "wachten op bewerkvenster" en "media niet geladen"
   - F = volledig scherm, Spatie = beeld zwart
   ============================================================ */
(function () {
  'use strict';
  const Pj = window.Pj;
  let canvas, ctx;
  let dirty = true;
  let hintTimer = null, cursorTimer = null;
  let helloTries = 0;
  let lastStatus = '';

  function resizeCanvas() {
    const st = Pj.store.state;
    const w = st.output.width, h = st.output.height;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const scale = Math.min(window.innerWidth / w, window.innerHeight / h);
    canvas.style.width = Math.round(w * scale) + 'px';
    canvas.style.height = Math.round(h * scale) + 'px';
  }

  /* media die niet wil laden: contour + waarschuwing i.p.v. niets */
  function drawMediaWarnings(ctx2, st) {
    const now = Date.now();
    for (const s of st.surfaces) {
      if (!s.visible || !s.media) continue;
      const e = Pj.store.media.get(s.media);
      if (!e || e.el) continue;
      const born = e.born || 0;
      if (!born || now - born < 3500) continue;        // nog aan het laden
      const h = Pj.Warp.unitToQuad(s.corners);
      if (!h) continue;
      const p = Pj.Warp.applyH(h, 0.5, 0.5);
      const p0 = Pj.Warp.applyH(h, 0, 0);
      const p1 = Pj.Warp.applyH(h, 1, 0);
      const breedte = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      ctx2.save();
      ctx2.strokeStyle = '#ff5c68';
      ctx2.lineWidth = 3;
      ctx2.setLineDash([12, 8]);
      ctx2.beginPath();
      ctx2.moveTo(s.corners[0].x, s.corners[0].y);
      for (let i = 1; i < 4; i++) ctx2.lineTo(s.corners[i].x, s.corners[i].y);
      ctx2.closePath();
      ctx2.stroke();
      ctx2.setLineDash([]);
      const fs = Math.max(14, Math.min(30, breedte / 16));
      ctx2.font = '600 ' + fs + 'px system-ui, sans-serif';
      ctx2.textAlign = 'center';
      ctx2.textBaseline = 'middle';
      ctx2.fillStyle = 'rgba(10,13,16,.85)';
      const msg = '⚠ ' + (e.name || 'media') + ' niet geladen';
      const tw = ctx2.measureText(msg).width;
      ctx2.fillRect(p.x - tw / 2 - 14, p.y - fs, tw + 28, fs * 2);
      ctx2.fillStyle = '#ffb3b9';
      ctx2.fillText(msg, p.x, p.y);
      ctx2.restore();
    }
  }

  function draw() {
    const st = Pj.store.state;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    Pj.draw.scene(ctx, st, {
      media: Pj.store.media,
      exp: 0.7,
      blackout: !!st.blackout
    });
    if (!st.blackout) drawMediaWarnings(ctx, st);

    const wacht = Pj.store.contactAge() > 7000;
    document.getElementById('outWait').hidden = !wacht ||
      !(st.surfaces.length === 0);
    updateStatus(wacht);
  }

  function updateStatus(wacht) {
    const el = document.getElementById('outStatus');
    if (!el) return;
    const age = Pj.store.contactAge();
    let txt, cls;
    if (age < 7000) { txt = '● verbonden'; cls = 'on'; }
    else if (age === Infinity || age > 7000) {
      txt = '○ geen verbinding met bewerkvenster'; cls = 'off';
    }
    if (txt !== lastStatus) {
      lastStatus = txt;
      el.textContent = txt;
      el.className = 'outStatus ' + cls;
      el.hidden = false;
    }
    /* bij langere stilte opnieuw connecteren */
    if (wacht && helloTries < 40) {
      helloTries++;
      Pj.store.send({ t: 'hello' });
    }
  }

  function loop() {
    if (dirty || Pj.media.anyPlaying()) {
      draw();
      dirty = false;
    }
    requestAnimationFrame(loop);
  }

  /* stand vanuit het bewerkvenster: 'windowed' of 'screen' (met label).
     Volledig scherm kan alleen na een klik HIER (browser-eis) → knop. */
  function setMode(mode, label) {
    const fsBtn = document.getElementById('outFs');
    if (mode === 'windowed') {
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          const p = document.exitFullscreen();
          if (p && p.catch) p.catch(() => {});
        }
      } catch (e) { /* mag niet */ }
      if (fsBtn) fsBtn.hidden = true;
    } else if (mode === 'screen') {
      if (fsBtn) {
        fsBtn.textContent = '⛶ Volledig scherm' + (label ? ' – ' + label : '');
        fsBtn.hidden = false;
        clearTimeout(setMode._t);
        setMode._t = setTimeout(() => { if (fsBtn) fsBtn.hidden = true; }, 12000);
      }
    }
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

    /* knop: pas ná een klik hier mag het venster fullscreen */
    const fsBtn = document.getElementById('outFs');
    if (fsBtn) {
      fsBtn.addEventListener('click', () => {
        fsBtn.hidden = true;
        toggleFullscreen();
      });
    }

    /* begroeting: staat + media ophalen via alle kanalen */
    Pj.store.send({ t: 'hello' });
    setInterval(() => {
      if (Pj.store.contactAge() > 7000) Pj.store.send({ t: 'hello' });
    }, 2500);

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

    document.addEventListener('mousemove', () => {
      document.body.classList.remove('hidecursor');
      wakeHint();
      clearTimeout(cursorTimer);
      cursorTimer = setTimeout(() => document.body.classList.add('hidecursor'), 2500);
    });
    cursorTimer = setTimeout(() => document.body.classList.add('hidecursor'), 2500);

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

  Pj.output = { setMode, toggleFullscreen };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
