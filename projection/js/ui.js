/* ============================================================
   ui.js – toolbar, oppervlakenlijst, eigenschappenpaneel,
   sneltoetsen, drag & drop, project opslaan/openen,
   output-venster beheren (alleen bewerkvenster).
   ============================================================ */
(function (g) {
  'use strict';
  const Pj = g.Pj = g.Pj || {};

  let outWin = null;
  let closedPoll = null;
  let wantPlayId = null;          // media die vervangen wordt na kiezen bestand
  let pendingAttach = null;       // { surf } of { newSurf:true } voor bestandskeuze

  const $ = s => Pj.util.$(s);
  const clamp = (v, a, b) => Pj.util.clamp(v, a, b);

  /* ================= oppervlakenlijst ================= */

  function buildList() {
    const st = Pj.store.state;
    const ul = $('#surfaceList');
    ul.innerHTML = '';
    const sel = Pj.render.getSel();
    /* bovenste oppervlak eerst in de lijst */
    for (let i = st.surfaces.length - 1; i >= 0; i--) {
      const s = st.surfaces[i];
      const li = document.createElement('li');
      li.dataset.id = s.id;
      if (s.id === sel.id) li.classList.add('sel');

      const eye = document.createElement('button');
      eye.className = 'eye';
      eye.title = 'Zichtbaar/verbergen';
      eye.textContent = s.visible ? '👁' : '🚫';
      eye.onclick = ev => {
        ev.stopPropagation();
        s.visible = !s.visible;
        Pj.store.commit('structure');
      };

      const nm = document.createElement('span');
      nm.className = 'nm';
      nm.textContent = s.name;

      const badge = document.createElement('span');
      badge.className = 'badge';
      const e = s.media ? Pj.store.media.get(s.media) : null;
      const GLYPH = { quad: '▭', tri: '△', poly: '⬠', circle: '●' };
      const sg = GLYPH[Pj.Warp.shapeOf(s)] || '▭';
      badge.textContent = sg + (!e ? '' : e.type === 'video' ? '🎬' : '🖼');
      if (!e) badge.title = 'Geen media';

      const acts = document.createElement('span');
      acts.className = 'acts';
      const up = document.createElement('button');
      up.textContent = '▲'; up.title = 'Naar voren';
      up.onclick = ev => { ev.stopPropagation(); Pj.store.moveOrder(s.id, 1); Pj.store.commit('structure'); };
      const dn = document.createElement('button');
      dn.textContent = '▼'; dn.title = 'Naar achteren';
      dn.onclick = ev => { ev.stopPropagation(); Pj.store.moveOrder(s.id, -1); Pj.store.commit('structure'); };
      acts.appendChild(up); acts.appendChild(dn);

      li.appendChild(eye); li.appendChild(nm); li.appendChild(badge); li.appendChild(acts);
      li.onclick = () => Pj.render.setSelected(s.id, -1);
      li.ondblclick = () => { $('#pName').focus(); $('#pName').select(); };
      ul.appendChild(li);
    }
    $('#listHint').classList.toggle('hide', st.surfaces.length > 0);
    $('#listCount').textContent = st.surfaces.length ? '(' + st.surfaces.length + ')' : '';
    $('#stCount').textContent = st.surfaces.length + ' oppervlak(ken)';
  }

  /* ================= eigenschappen ================= */

  function selectedSurface() {
    const sel = Pj.render.getSel();
    return sel.id ? Pj.store.getSurface(sel.id) : null;
  }

  function showProps() {
    syncProps(true);
  }

  function setVal(el, v) {
    if (document.activeElement === el) return;      // niet storen tijdens typen
    el.value = v;
  }

  /* Hoekvelden opbouwen op basis van de vorm (3–8 punten of cirkel):
     de rijen krijgen id's pC0x/pC0y … zodat bestaande hooks blijven
     werken; bij vormwijziging worden ze opnieuw opgebouwd. */
  let cornerRowSig = '';
  function syncCornerRows(s) {
    const shape = Pj.Warp.shapeOf(s);
    const n = s.corners.length;
    const sig = shape + ':' + n;
    if (sig !== cornerRowSig) {
      cornerRowSig = sig;
      const labels = shape === 'quad'
        ? ['linksboven', 'rechtsboven', 'rechtsonder', 'linksonder']
        : shape === 'circle' ? ['middelpunt', 'rand (straal)']
        : null;
      const box = $('#pCorners');
      box.innerHTML = '';
      for (let c = 0; c < n; c++) {
        const row = document.createElement('div');
        row.className = 'c';
        const lab = document.createElement('span');
        lab.textContent = labels ? (labels[c] || ('punt ' + (c + 1)))
                                 : ('punt ' + (c + 1));
        const fx = document.createElement('input');
        fx.type = 'number'; fx.step = '1';
        fx.id = 'pC' + c + 'x';
        const fy = document.createElement('input');
        fy.type = 'number'; fy.step = '1';
        fy.id = 'pC' + c + 'y';
        row.appendChild(lab); row.appendChild(fx); row.appendChild(fy);
        const upd = () => {
          const s2 = selectedSurface();
          if (!s2 || !s2.corners[c]) return;
          const st = Pj.store.state;
          s2.corners[c].x = clamp(Number(fx.value) || 0, -40, st.output.width + 40);
          s2.corners[c].y = clamp(Number(fy.value) || 0, -40, st.output.height + 40);
          Pj.store.commit('input');
          Pj.render.markDirty();
        };
        fx.oninput = upd; fy.oninput = upd;
        fx.onfocus = () => Pj.store.pushHistory();
        fy.onfocus = () => Pj.store.pushHistory();
        box.appendChild(row);
      }
    }
    const rows = $('#pCorners').children;
    for (let c = 0; c < n && c < rows.length; c++) {
      setVal(rows[c].children[1], Math.round(s.corners[c].x));
      setVal(rows[c].children[2], Math.round(s.corners[c].y));
    }
  }

  function syncProps(force) {
    const s = selectedSurface();
    $('#props').hidden = !s;
    $('#propsEmpty').hidden = !!s;
    if (!s) { $('#stBlack').hidden = !Pj.store.state.blackout; return; }
    const st = Pj.store.state;

    setVal($('#pName'), s.name);
    syncCornerRows(s);
    setVal($('#pShape'), Pj.Warp.shapeOf(s));

    const e = s.media ? Pj.store.media.get(s.media) : null;
    $('#pMediaNone').hidden = !!e;
    $('#pMediaBox').hidden = !e;
    if (!e) updatePreview();
    if (e) {
      $('#pMediaName').textContent = (e.type === 'video' ? '🎬 ' : '🖼 ') + e.name;
      updatePreview();
      $('#pLoop').checked = e.loop !== false;
      $('#pSound').checked = e.muted === false;
      const video = e.type === 'video';
      $('#pPlay').hidden = !video;
      $('#pPlay').textContent = (video && e.el && !e.el.paused) ? '⏸ Pauze' : '▶ Afspelen';
      $('#pVideoWarn').hidden = !(video && !e.el);
      $('#pVideoWarn').textContent = 'Video opnieuw kiezen om hem weer te tonen.';
    }

    $('#pVisible').checked = s.visible;
    setVal($('#pOpacity'), s.opacity == null ? 1 : s.opacity);
    $('#pOpacityVal').textContent = Math.round((s.opacity == null ? 1 : s.opacity) * 100) + '%';
    setVal($('#pComposite'), s.composite || 'source-over');
    setVal($('#pMesh'), s.mesh || 8);
    $('#pMeshVal').textContent = s.mesh || 8;
    $('#stBlack').hidden = !st.blackout;
    $('#stRes').textContent = st.output.width + ' × ' + st.output.height;
  }

  /* ================= mediapreview ================= */

  function fmtDur(sec) {
    sec = Math.round(sec);
    const m = Math.floor(sec / 60), r = sec % 60;
    return m + ':' + String(r).padStart(2, '0');
  }

  /* Teken de media van het geselecteerde oppervlak in het kleine
     preview-canvas (afbeelding of actuele videoframe) + metagegevens. */
  function updatePreview() {
    const cv = $('#pPreview');
    if (!cv) return;
    const c2 = cv.getContext('2d');
    if (!c2) return;
    const W = cv.width, H = cv.height;
    c2.fillStyle = '#0a0d12';
    c2.fillRect(0, 0, W, H);

    const meta = $('#pMediaMeta');
    const s = selectedSurface();
    const e = s && s.media ? Pj.store.media.get(s.media) : null;
    if (!e || !e.el) {
      if (meta) meta.textContent = '';
      return;
    }
    const el = e.el;
    const iw = el.videoWidth || el.naturalWidth || 0;
    const ih = el.videoHeight || el.naturalHeight || 0;
    if (!iw || !ih) return;

    /* cover-fit in het preview-kader */
    const sc = Math.min(W / iw, H / ih);
    const dw = iw * sc, dh = ih * sc;
    try {
      c2.drawImage(el, (W - dw) / 2, (H - dh) / 2, dw, dh);
    } catch (err) { /* frame nog niet klaar */ }

    if (meta) {
      let t = (e.type === 'video' ? '🎬 video' : '🖼 afbeelding') +
              ' · ' + iw + ' × ' + ih;
      if (e.type === 'video') {
        if (e.dur) t += ' · ' + fmtDur(e.dur);
        t += el.paused ? ' · ⏸ pauze' : ' · ▶ speelt';
      }
      meta.textContent = t;
    }
  }

  /* ================= selectie ================= */

  function select(id, corner) {
    buildList();
    showProps();
    Pj.render.markDirty();
  }

  /* ================= media kiezen ================= */

  function chooseImage(surf) {
    pendingAttach = surf ? { surf: surf } : { newSurf: true };
    $('#fileImage').click();
  }

  function chooseVideo(surf) {
    pendingAttach = surf ? { surf: surf } : { newSurf: true };
    $('#fileVideo').click();
  }

  function applyFile(file) {
    if (!file) return;
    const isVideo = (file.type || '').startsWith('video');
    let p;
    if (pendingAttach && pendingAttach.surf) {
      p = Pj.media.attachToSurface(pendingAttach.surf, file);
    } else {
      /* nieuw oppervlak in het midden (of op de drop-plek) */
      const st = Pj.store.state;
      const s = Pj.store.addSurface({
        name: file.name.replace(/\.[^.]+$/, ''),
        w: Math.round(st.output.width * 0.45),
        h: Math.round(st.output.height * 0.45)
      });
      p = Pj.media.attachToSurface(s, file).then(e => {
        Pj.render.setSelected(s.id, -1);
        return e;
      });
    }
    pendingAttach = null;
    p.then(() => {
      $('#firstRun').hidden = true;
      flash('Media geplaatst ✓');
    }).catch(err => {
      meld(err.message || String(err));
    });
  }

  function onFileChosen(ev) {
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (f) applyFile(f);
  }

  /* ================= project opslaan / openen ================= */

  async function saveProject() {
    const st = Pj.store.state;
    const snap = { app: 'projectie', v: 1, state: Pj.store.serialize(), media: [] };
    for (const e of Pj.store.media.values()) {
      const m = { id: e.id, type: e.type, name: e.name,
                  muted: e.muted !== false, loop: e.loop !== false };
      if (e.type === 'image') {
        if (e.dataURL) m.dataURL = e.dataURL;
        else if (e.blob && e.blob.size <= 2 * 1024 * 1024) {
          try { m.dataURL = await Pj.util.readAsDataURL(e.blob); } catch (err) {}
        }
      }
      snap.media.push(m);
    }
    Pj.util.download('projectie-' + Pj.util.dateStamp() + '.projectie.json',
                     JSON.stringify(snap));
    flash('Project opgeslagen ✓');
  }

  async function openProjectFile(file) {
    try {
      const txt = await file.text();
      const snap = JSON.parse(txt);
      if (!snap || snap.app !== 'projectie' || !snap.state ||
          !Array.isArray(snap.state.surfaces)) {
        throw new Error('Dit lijkt geen Projectie-projectbestand.');
      }
      Pj.store.replaceProject(snap);
      await Pj.media.hydrateAll();
      Pj.render.setSelected(null, -1);
      Pj.store.commit('load');
      Pj.store.sendMedia();
      flash('Project geopend ✓');
      $('#firstRun').hidden = true;
    } catch (err) {
      meld('Openen mislukt: ' + (err.message || err));
    }
  }

  /* ================= output-venster ================= */

  function openOutput() {
    if (outWin && !outWin.closed) { outWin.focus(); return; }
    outWin = window.open('output.html', 'projectie-output',
                         'width=1024,height=600,menubar=no,toolbar=no');
    if (!outWin) {
      meld('Het output-venster werd geblokkeerd. Sta vensters toe voor dit bestand en probeer opnieuw.');
      return;
    }
    Pj.store.setOutputWindow(outWin);      // direct kanaal voor staat + media
    $('#btnOutput').classList.add('on');
    clearInterval(closedPoll);
    closedPoll = setInterval(() => {
      if (!outWin || outWin.closed) {
        $('#btnOutput').classList.remove('on');
        clearInterval(closedPoll);
        closedPoll = null;
        Pj.store.setOutputWindow(null);
      }
    }, 1000);
    flash('Output geopend – sleep het venster naar je projector, F = volledig scherm');
  }

  /* ================= meldingen ================= */

  function flash(msg) {
    const el = $('#stSave');
    el.textContent = msg;
    clearTimeout(flash._t);
    flash._t = setTimeout(() => { el.textContent = ''; }, 3500);
  }

  function meld(msg) {
    alert(msg);           // eslint-disable-line no-alert
  }

  /* ================= acties ================= */

  function addEmptySurface() {
    const s = Pj.store.addSurface({});
    Pj.store.commit('structure');
    Pj.render.setSelected(s.id, -1);
    $('#firstRun').hidden = true;
  }

  function deleteSelected() {
    const sel = Pj.render.getSel();
    if (!sel.id) return;
    const s = Pj.store.removeSurface(sel.id);
    if (s && s.media && !Pj.store.state.surfaces.some(x => x.media === s.media)) {
      const e = Pj.store.media.get(s.media);
      if (e && e.el && e.type === 'video') { try { e.el.pause(); } catch (err) {} }
      Pj.store.media.delete(s.media);
    }
    Pj.render.setSelected(null, -1);
    Pj.store.commit('structure');
  }

  function duplicateSelected() {
    const sel = Pj.render.getSel();
    if (!sel.id) return;
    const copy = Pj.store.duplicateSurface(sel.id);
    if (copy) {
      Pj.store.commit('structure');
      Pj.render.setSelected(copy.id, -1);
    }
  }

  function changeResolution(w, h) {
    const st = Pj.store.state;
    const ow = st.output.width, oh = st.output.height;
    const sx = w / ow, sy = h / oh;
    for (const s of st.surfaces) {
      for (const c of s.corners) { c.x *= sx; c.y *= sy; }
    }
    st.output.width = w;
    st.output.height = h;
    Pj.store.commit('structure');
    Pj.render.markDirty();
  }

  /* ================= slepen & loslaten ================= */

  function initDnd() {
    const stage = $('#stage');
    let depth = 0;
    window.addEventListener('dragenter', ev => {
      if (!ev.dataTransfer) return;
      ev.preventDefault();
      depth++;
      $('#dropHint').hidden = false;
    });
    window.addEventListener('dragover', ev => { ev.preventDefault(); });
    window.addEventListener('dragleave', ev => {
      ev.preventDefault();
      depth = Math.max(0, depth - 1);
      if (depth === 0) $('#dropHint').hidden = true;
    });
    window.addEventListener('drop', ev => {
      ev.preventDefault();
      depth = 0;
      $('#dropHint').hidden = true;
      const files = ev.dataTransfer && ev.dataTransfer.files;
      if (!files || !files.length) return;
      const f0 = files[0];
      if (!(f0.type || '').startsWith('image') && !(f0.type || '').startsWith('video')) {
        meld('Alleen afbeeldingen (PNG/JPG/…) en video’s (MP4/WebM) worden ondersteund.');
        return;
      }
      /* los op de drop-plek? dan nieuwe oppervlakken daar */
      const rect = stage.getBoundingClientRect();
      const inStage = ev.clientX >= rect.left && ev.clientX <= rect.right &&
                      ev.clientY >= rect.top && ev.clientY <= rect.bottom;
      if (inStage && !pendingAttach) {
        const fit = Pj.render.getFit();
        const x = (ev.clientX - rect.left - fit.ox) / fit.scale;
        const y = (ev.clientY - rect.top - fit.oy) / fit.scale;
        const st = Pj.store.state;
        const w = Math.round(st.output.width * 0.35);
        const h = Math.round(st.output.height * 0.35);
        const s = Pj.store.addSurface({
          name: f0.name.replace(/\.[^.]+$/, ''),
          x: Math.round(x - w / 2), y: Math.round(y - h / 2), w: w, h: h
        });
        Pj.media.attachToSurface(s, f0)
          .then(() => { Pj.render.setSelected(s.id, -1); flash('Media geplaatst ✓'); })
          .catch(err => meld(err.message || String(err)));
        $('#firstRun').hidden = true;
        /* eventuele extra bestanden: stapelen */
        let extra = 1;
        for (let i = 1; i < files.length; i++) {
          const fi = files[i];
          if (!(fi.type || '').startsWith('image') && !(fi.type || '').startsWith('video')) continue;
          const s2 = Pj.store.addSurface({
            name: fi.name.replace(/\.[^.]+$/, ''),
            x: Math.round(x - w / 2 + 22 * extra),
            y: Math.round(y - h / 2 + 22 * extra), w: w, h: h
          });
          Pj.media.attachToSurface(s2, fi).catch(() => {});
          extra++;
        }
      } else {
        pendingAttach = null;
        applyFile(f0);
      }
    });
  }

  function doUndo() {
    if (Pj.store.undo()) {
      const sel = Pj.render.getSel();
      if (sel.id && !Pj.store.getSurface(sel.id)) Pj.render.setSelected(null, -1);
      flash('Ongedaan gemaakt');
    } else {
      flash('Niets om ongedaan te maken');
    }
  }

  /* ================= sneltoetsen ================= */

  function inField(ev) {
    const t = ev.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' ||
                 t.tagName === 'TEXTAREA' || t.isContentEditable);
  }

  function initKeys() {
    window.addEventListener('keydown', ev => {
      const mod = ev.ctrlKey || ev.metaKey;

      if (mod && ev.key.toLowerCase() === 's') { ev.preventDefault(); saveProject(); return; }
      if (mod && ev.key.toLowerCase() === 'o') { ev.preventDefault(); $('#fileProject').click(); return; }
      if (mod && ev.key.toLowerCase() === 'z') { ev.preventDefault(); doUndo(); return; }
      if (mod && ev.key === '0') { ev.preventDefault(); Pj.render.fitView(); return; }
      if (inField(ev)) return;

      if (mod && ev.key.toLowerCase() === 'd') { ev.preventDefault(); duplicateSelected(); return; }
      if (mod && ev.key === 'ArrowUp') {
        ev.preventDefault();
        const sel = Pj.render.getSel();
        if (sel.id) { Pj.store.moveOrder(sel.id, 1); Pj.store.commit('structure'); }
        return;
      }
      if (mod && ev.key === 'ArrowDown') {
        ev.preventDefault();
        const sel = Pj.render.getSel();
        if (sel.id) { Pj.store.moveOrder(sel.id, -1); Pj.store.commit('structure'); }
        return;
      }

      switch (ev.key) {
        case 'n': case 'N':
          ev.preventDefault(); addEmptySurface(); break;
        case 'i': case 'I':
          ev.preventDefault(); chooseImage(selectedSurface()); break;
        case 'v': case 'V':
          ev.preventDefault(); chooseVideo(selectedSurface()); break;
        case 'o': case 'O':
          ev.preventDefault(); openOutput(); break;
        case 'p': case 'P':
          ev.preventDefault(); addTestPatternSurface(); break;
        case 'Delete': case 'Backspace': {
          const sel = Pj.render.getSel();
          const s = sel.id ? Pj.store.getSurface(sel.id) : null;
          if (ev.key === 'Backspace' && s && Pj.Warp.shapeOf(s) === 'poly' &&
              s.corners.length > 3 && sel.corner >= 0 &&
              sel.corner < s.corners.length) {
            ev.preventDefault();
            Pj.store.pushHistory();
            s.corners.splice(sel.corner, 1);
            Pj.render.setSelected(s.id, -1);
            Pj.store.commit('structure');
            Pj.render.markDirty();
            flash('Punt verwijderd – ' + s.corners.length + ' punten over');
            break;
          }
          ev.preventDefault(); deleteSelected(); break;
        }
        case 'Tab': {
          ev.preventDefault();
          const st = Pj.store.state;
          if (!st.surfaces.length) break;
          const cur = Pj.render.getSel().id;
          let i = st.surfaces.findIndex(s => s.id === cur);
          i = (i + 1) % st.surfaces.length;
          Pj.render.setSelected(st.surfaces[i].id, -1);
          break;
        }
        case 'Escape':
          Pj.render.setSelected(null, -1);
          break;
        case ' ': {
          ev.preventDefault();
          Pj.store.toggleBlackout();
          flash(Pj.store.state.blackout ? '● Beeld zwart – opnieuw Spatie om te tonen' : 'Beeld weer zichtbaar');
          break;
        }
        case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown': {
          const sel = Pj.render.getSel();
          if (!sel.id) break;
          ev.preventDefault();
          const step = ev.shiftKey ? 10 : 1;
          const dx = ev.key === 'ArrowLeft' ? -step : ev.key === 'ArrowRight' ? step : 0;
          const dy = ev.key === 'ArrowUp' ? -step : ev.key === 'ArrowDown' ? step : 0;
          Pj.render.nudge(dx, dy);
          break;
        }
        case '1': case '2': case '3': case '4':
        case '5': case '6': case '7': case '8': case '9':
          if (Pj.render.getSel().id) Pj.render.setActiveCorner(Number(ev.key) - 1);
          break;
      }
    });
  }

  /* ================= dubbelklik ================= */

  function initDblClick() {
    const pv = $('#preview');
    if (!pv) return;
    pv.addEventListener('dblclick', (ev) => {
      const pt = Pj.render.toOutput(ev.clientX, ev.clientY);
      const s = Pj.render.hitSurface(pt);
      if (!s || !s.visible) return;
      const shape = Pj.Warp.shapeOf(s);

      if (shape === 'poly') {
        if (s.corners.length >= 8) {
          flash('Veelhoek heeft al 8 punten (maximum)');
          return;
        }
        const scale = Pj.render.getFit().scale * Pj.render.getView().zoom;
        /* te dicht op bestaand punt? dan negeren */
        for (const c of s.corners) {
          if (Pj.Warp.dist(pt, c) * scale < 10) return;
        }
        /* dichtstbijzijnde rand: punt daar invoegen */
        const n = s.corners.length;
        let best = null;
        for (let i = 0; i < n; i++) {
          const a = s.corners[i], b = s.corners[(i + 1) % n];
          const pr = Pj.Warp.projOnSegment(pt, a, b);
          const d = Pj.Warp.dist(pt, pr) * scale;
          if (!best || d < best.d) best = { i, pr, d };
        }
        if (best && best.d < 16) {
          Pj.store.pushHistory();
          s.corners.splice(best.i + 1, 0,
            { x: Math.round(best.pr.x), y: Math.round(best.pr.y) });
          Pj.render.setSelected(s.id, -1);
          Pj.store.commit('structure');
          Pj.render.markDirty();
          syncProps(true);
          flash('Punt toegevoegd (' + s.corners.length + ' punten)');
        }
        return;
      }

      /* leeg oppervlak → direct een afbeelding kiezen */
      if (!s.media) {
        Pj.render.setSelected(s.id, -1);
        chooseImage(s);
      }
    });
  }

  /* ================= knoppen / velden ================= */

  function addTestPatternSurface() {
    let s = selectedSurface();
    if (!s || s.media) {
      s = Pj.store.addSurface({});
      Pj.store.commit('structure');
    }
    Pj.media.addTestPattern(s);
    Pj.render.setSelected(s.id, -1);
    $('#firstRun').hidden = true;
    flash('Testpatroon geplaatst – sleep de hoeken naar je projectievlak');
  }

  function initControls() {
    $('#btnAdd').onclick = addEmptySurface;
    $('#btnImage').onclick = () => chooseImage(selectedSurface());
    $('#btnVideo').onclick = () => chooseVideo(selectedSurface());
    $('#btnPattern').onclick = addTestPatternSurface;
    $('#btnUndo').onclick = doUndo;
    $('#btnFit').onclick = () => Pj.render.fitView();
    $('#btnOutput').onclick = openOutput;
    $('#btnScreen').onclick = ev => { ev.stopPropagation(); openScreenMenu(); };
    $('#screenMenu').addEventListener('click', ev => ev.stopPropagation());
    document.addEventListener('click', closeScreenMenu);
    $('#screenMenu').querySelector('[data-act="window"]').onclick = () => {
      closeScreenMenu();
      placeOnScreen({ type: 'window' });
    };
    $('#screenMenu').querySelector('[data-act="fill"]').onclick = () => {
      closeScreenMenu();
      const b = Pj.screens.currentBounds();
      placeOnScreen({ type: 'fill', bounds: b, label: 'huidig scherm' });
    };
    $('#btnSave').onclick = saveProject;
    $('#btnOpen').onclick = () => $('#fileProject').click();

    $('#fileImage').onchange = onFileChosen;
    $('#fileVideo').onchange = onFileChosen;
    $('#fileProject').onchange = ev => {
      const f = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (f) openProjectFile(f);
    };

    $('#selRes').onchange = ev => {
      const [w, h] = ev.target.value.split('x').map(Number);
      changeResolution(w, h);
    };
    $('#selBg').onchange = ev => {
      Pj.store.state.output.bg = ev.target.value;
      Pj.store.commit('change');
    };
    $('#firstRunOk').onclick = () => { $('#firstRun').hidden = true; };

    /* --- eigenschappen --- */
    ['#pName', '#pC0x', '#pC0y', '#pC1x', '#pC1y', '#pC2x', '#pC2y',
     '#pC3x', '#pC3y', '#pOpacity', '#pMesh'].forEach(sel => {
      const el = $(sel);
      if (el) el.addEventListener('focus', () => Pj.store.pushHistory());
    });

    $('#pName').oninput = ev => {
      const s = selectedSurface();
      if (s) { s.name = ev.target.value || 'Oppervlak'; Pj.store.commit('input'); }
    };


    $('#pPlay').onclick = () => {
      const s = selectedSurface();
      if (!s || !s.media) return;
      const e = Pj.store.media.get(s.media);
      if (!e || !e.el) return;
      if (e.el.paused) Pj.media.localOp(e.id, 'play');
      else Pj.media.localOp(e.id, 'pause');
      syncProps(true);
    };
    $('#pReplace').onclick = () => {
      const s = selectedSurface();
      if (!s) return;
      const e = s.media ? Pj.store.media.get(s.media) : null;
      if (e && e.type === 'video') chooseVideo(s); else chooseImage(s);
    };
    $('#pMediaDel').onclick = () => {
      const s = selectedSurface();
      if (s) Pj.media.detach(s);
    };
    $('#pLoop').onchange = ev => {
      const s = selectedSurface();
      const e = s && s.media ? Pj.store.media.get(s.media) : null;
      if (e) { e.loop = ev.target.checked; Pj.media.applyAV(e); Pj.store.commitMedia(); }
    };
    $('#pSound').onchange = ev => {
      const s = selectedSurface();
      const e = s && s.media ? Pj.store.media.get(s.media) : null;
      if (e) { e.muted = !ev.target.checked; Pj.media.applyAV(e); Pj.store.commitMedia(); }
    };

    $('#pShape').onchange = ev => {
      const s = selectedSurface();
      if (!s) return;
      Pj.store.pushHistory();
      if (Pj.store.changeShape(s, ev.target.value)) {
        Pj.store.commit('structure');
        Pj.render.markDirty();
        const opt = ev.target.selectedOptions[0];
        flash('Vorm gewijzigd: ' + (opt ? opt.textContent : ev.target.value));
      }
      syncProps(true);
    };

    $('#pVisible').onchange = ev => {
      const s = selectedSurface();
      if (s) { s.visible = ev.target.checked; Pj.store.commit('structure'); }
    };
    $('#pOpacity').oninput = ev => {
      const s = selectedSurface();
      if (s) { s.opacity = Number(ev.target.value); Pj.store.commit('input'); }
      $('#pOpacityVal').textContent = Math.round(Number(ev.target.value) * 100) + '%';
    };
    $('#pComposite').onchange = ev => {
      const s = selectedSurface();
      if (s) { s.composite = ev.target.value; Pj.store.commit('input'); }
    };
    $('#pMesh').oninput = ev => {
      const s = selectedSurface();
      if (s) {
        s.mesh = Number(ev.target.value);
        $('#pMeshVal').textContent = s.mesh;
        Pj.store.commit('input');
      }
    };

    $('#pRot').onclick = () => {
      const s = selectedSurface();
      if (s) {
        Pj.store.pushHistory();
        s.tex.rot = ((s.tex.rot || 0) + 90) % 360;
        Pj.store.commit('change');
      }
    };
    $('#pRect').onclick = () => {
      const s = selectedSurface();
      if (s) {
        Pj.store.pushHistory();
        Pj.store.resetToRect(s.id);
        Pj.store.commit('change');
        flash('Hoeken teruggezet tot rechthoek');
      }
    };
    $('#pFlipH').onclick = () => {
      const s = selectedSurface();
      if (s) { s.tex.flipX = !s.tex.flipX; Pj.store.commit('change'); }
    };
    $('#pFlipV').onclick = () => {
      const s = selectedSurface();
      if (s) { s.tex.flipY = !s.tex.flipY; Pj.store.commit('change'); }
    };

    $('#pUp').onclick = () => {
      const s = selectedSurface();
      if (s) { Pj.store.moveOrder(s.id, 1); Pj.store.commit('structure'); }
    };
    $('#pDown').onclick = () => {
      const s = selectedSurface();
      if (s) { Pj.store.moveOrder(s.id, -1); Pj.store.commit('structure'); }
    };
    $('#pDup').onclick = duplicateSelected;
    $('#pDel').onclick = deleteSelected;
  }

  /* ================= opstarten ================= */

  function init() {
    initControls();
    initKeys();
    initDnd();
    initDblClick();
    Pj.render.setOnSelect(select);

    Pj.store.subscribe(reason => {
      buildList();
      syncProps();                     // setVal slaat bewerkte velden over
      Pj.render.markDirty();
      if (reason === 'blackout') $('#stBlack').hidden = !Pj.store.state.blackout;
      if (reason === 'undo') {
        const sel = Pj.render.getSel();
        if (sel.id && !Pj.store.getSurface(sel.id)) Pj.render.setSelected(null, -1);
        if (!Pj.store.state.surfaces.length) $('#firstRun').hidden = false;
      }
    });

    buildList();
    showProps();
    updateZoomLabel();

    /* video-drift-correctie */
    setInterval(() => Pj.media.syncTick(), 2000);
    /* preview verversen zolang de geselecteerde video speelt */
    setInterval(() => {
      const s = selectedSurface();
      const e = s && s.media ? Pj.store.media.get(s.media) : null;
      if (e && e.type === 'video' && e.el && !e.el.paused) updatePreview();
    }, 250);
    /* hartslag: houdt de verbindingsstatus van het output-venster actief
       (alleen als dat venster open is – geen vuilnis anders) */
    setInterval(() => {
      if (outWin && !outWin.closed) Pj.store.send({ t: 'ping' });
    }, 3000);

    /* bestandskiezer geannuleerd? (geen change-evenement) → na korte
       tijd de wachtende koppelmodus wissen zodat een later sleep-actie
       niet per ongeluk aan de oude bron hangt */
    window.addEventListener('focus', () => {
      setTimeout(() => { pendingAttach = null; }, 700);
    });

    /* eerste-start-melding */
    if (!Pj.store.state.surfaces.length) $('#firstRun').hidden = false;
  }

  /* ================= schermkeuze ================= */

  function closeScreenMenu() {
    $('#screenMenu').hidden = true;
  }

  function screenItem(sc) {
    const div = document.createElement('div');
    div.className = 'scherm';
    const nm = document.createElement('span');
    nm.className = 'nm';
    nm.textContent = '🖥 ' + sc.label;
    const dim = document.createElement('span');
    dim.className = 'dim';
    dim.textContent = sc.width + ' × ' + sc.height;
    div.appendChild(nm);
    if (sc.current) {
      const nu = document.createElement('span');
      nu.className = 'nu';
      nu.textContent = 'nu';
      div.appendChild(nu);
    }
    div.appendChild(dim);
    div.onclick = () => {
      closeScreenMenu();
      placeOnScreen({ type: 'screen', bounds: sc, label: sc.label });
    };
    return div;
  }

  async function openScreenMenu() {
    const menu = $('#screenMenu');
    if (!menu.hidden) { closeScreenMenu(); return; }
    const btn = $('#btnScreen');
    menu.style.left = Math.max(8, btn.offsetLeft - 60) + 'px';
    menu.hidden = false;
    const listEl = $('#screenList');
    listEl.innerHTML = '<div class="hint">Monitoren worden gezocht…</div>';
    const res = await Pj.screens.list();
    listEl.innerHTML = '';
    if (!res.api) {
      const off = document.createElement('div');
      off.className = 'apiOff';
      off.textContent = '⚠ Lijst met schermen niet beschikbaar – gebruik "Huidig scherm vullen" of sleep het venster zelf naar je projector.';
      listEl.appendChild(off);
    }
    for (const sc of res.screens) listEl.appendChild(screenItem(sc));
  }

  async function ensureOutput() {
    if (!outWin || outWin.closed) {
      openOutput();
      await new Promise(r => setTimeout(r, 450));
    }
    return outWin && !outWin.closed ? outWin : null;
  }

  async function placeOnScreen(keuze) {
    const win = await ensureOutput();
    if (!win) return;
    const wat = Pj.screens.place(win, keuze);
    if (wat === 'window') flash('Output-venster: gewoon venster (1024 × 600)');
    else flash('Output verplaatst naar ' + (keuze.label || 'scherm') +
               ' – klik in dat venster op ⛶ voor volledig scherm');
  }

  function updateZoomLabel() {
    const el = $('#zoomLabel');
    if (el && Pj.render.getView) {
      el.textContent = Math.round(Pj.render.getView().zoom * 100) + '%';
    }
  }

  Pj.ui = { init, buildList, syncProps, flash, openOutput, updateZoomLabel };
})(typeof window !== 'undefined' ? window : globalThis);
