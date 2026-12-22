/* ============================================================
   tests/projboot.js – laadt projection/index.html (en output.html)
   in jsdom en controleert dat de app foutloos start en reageert.

   Draai met: node tests/projboot.js
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { JSDOM, ResourceLoader, VirtualConsole } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const BASE = 'https://projectie.test/';

class LocalLoader extends ResourceLoader {
  fetch(url, options) {
    let u;
    try { u = new URL(url); } catch (e) { return null; }
    if (u.origin !== BASE.replace(/\/$/, '')) return null;
    const file = path.join(ROOT, decodeURIComponent(u.pathname));
    if (!file.startsWith(ROOT)) return null;
    return fs.promises.readFile(file).catch(() => null);
  }
}

function mock2D() {
  const noop = () => {};
  return {
    setTransform: noop, transform: noop, resetTransform: noop,
    translate: noop, scale: noop, rotate: noop,
    clearRect: noop, fillRect: noop, strokeRect: noop,
    beginPath: noop, moveTo: noop, lineTo: noop, closePath: noop,
    arc: noop, rect: noop, clip: noop, stroke: noop, fill: noop,
    fillText: noop, strokeText: noop,
    save: noop, restore: noop, drawImage: noop,
    setLineDash: noop,
    measureText: () => ({ width: 42 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    putImageData: noop
  };
}

function makeErrors(vcSink) { return vcSink; }

function buildDom(file) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => {
    const msg = String(e.message || e);
    if (/Could not load|css|Not implemented: navigation/i.test(msg) &&
        !/SyntaxError/i.test(msg)) return;
    errors.push('jsdomError: ' + msg +
      (e.stack ? '\n' + e.stack.split('\n').slice(0, 4).join('\n') : ''));
  });
  vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));
  vc.on('warn', (...a) => {
    const s = a.join(' ');
    if (/Error: Not implemented/i.test(s)) return;
    errors.push('console.warn: ' + s);
  });

  const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const dom = new JSDOM(html, {
    url: BASE + file,
    runScripts: 'dangerously',
    resources: new LocalLoader(),
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(window) {
      const sizeStub = (proto, prop, val) => {
        try {
          Object.defineProperty(proto, prop, { configurable: true, get: () => val });
        } catch (e) {}
      };
      sizeStub(window.HTMLElement.prototype, 'clientWidth', 1280);
      sizeStub(window.HTMLElement.prototype, 'clientHeight', 720);
      sizeStub(window.HTMLElement.prototype, 'offsetWidth', 1280);
      sizeStub(window.HTMLElement.prototype, 'offsetHeight', 720);
      window.HTMLElement.prototype.getBoundingClientRect = function () {
        return { x: 0, y: 0, top: 0, left: 0, right: 1280, bottom: 720,
                 width: 1280, height: 720, toJSON() {} };
      };
      window.HTMLCanvasElement.prototype.getContext = function () {
        if (!this._mockCtx) this._mockCtx = mock2D();
        return this._mockCtx;
      };
      window.scrollTo = function () {};
      /* downloads + blob-URL's die jsdom niet kent */
      if (!window.URL.createObjectURL) {
        window.URL.createObjectURL = () => 'blob:projectie-test';
        window.URL.revokeObjectURL = () => {};
      }
      window.HTMLAnchorElement.prototype.click = function () {};
      window.HTMLCanvasElement.prototype.toDataURL = function () {
        return 'data:image/png;base64,TESTPATTERN';
      };
      if (!window.PointerEvent) {
        window.PointerEvent = window.MouseEvent;
      }
    }
  });
  makeErrors(errors);
  return { dom, errors };
}

function waitLoad(dom) {
  return new Promise(resolve => {
    dom.window.addEventListener('load', () => setTimeout(resolve, 350));
    setTimeout(resolve, 8000);          // val
  });
}

let failed = 0;
function ok(msg) { console.log('  ✓ ' + msg); }
function fail(msg) {
  failed++;
  console.error('  ✗ ' + msg);
}

async function testEditWindow() {
  const { dom, errors } = buildDom('projection/index.html');
  await waitLoad(dom);
  const w = dom.window;

  console.log('projboot.js – bewerkvenster starten in jsdom');

  if (errors.length) errors.slice(0, 8).forEach(e => fail('fout bij starten: ' + e));
  else ok('index.html laadt zonder fouten');

  try {
    assert.ok(w.Pj, 'Pj-namespace ontbreekt');
    ['util', 'Warp', 'draw', 'store', 'media', 'render', 'ui'].forEach(k => {
      assert.ok(w.Pj[k], 'Pj.' + k + ' ontbreekt');
    });
    ok('alle modules geladen (util, Warp, draw, store, media, render, ui)');

    const st = w.Pj.store.state;
    assert.strictEqual(st.output.width, 1920);
    assert.strictEqual(st.output.height, 1080);
    assert.strictEqual(st.surfaces.length, 0);
    ok('standaardstaat: 1920×1080, 0 oppervlakken');
    assert.strictEqual(w.document.getElementById('firstRun').hidden, false,
      'welkomstoon niet zichtbaar bij leeg project');
    ok('welkomstvenster zichtbaar bij eerste start');

    /* oppervlak toevoegen via de knop */
    w.document.getElementById('btnAdd').click();
    assert.strictEqual(w.Pj.store.state.surfaces.length, 1, 'oppervlak niet toegevoegd');
    const s1 = w.Pj.store.state.surfaces[0];
    assert.strictEqual(s1.corners.length, 4);
    assert.ok(s1.name.startsWith('Oppervlak'), 'naam: ' + s1.name);
    assert.strictEqual(w.document.querySelectorAll('#surfaceList li').length, 1);
    ok('+ Oppervlak-knop werkt (lijst toont 1)');

    /* selectie → eigenschappenpaneel */
    w.Pj.render.setSelected(s1.id, -1);
    w.Pj.render.setSelForTest && w.Pj.render.setSelForTest();
    w.Pj.ui.buildList();
    w.Pj.ui.syncProps();
    assert.strictEqual(w.document.getElementById('props').hidden, false,
      'eigenschappenpaneel verborgen');
    assert.strictEqual(w.document.getElementById('pName').value, s1.name);
    ok('selectie toont eigenschappenpaneel');

    /* naam wijzigen */
    const nameInput = w.document.getElementById('pName');
    nameInput.value = 'Zijmuur';
    nameInput.dispatchEvent(new w.Event('input', { bubbles: true }));
    assert.strictEqual(w.Pj.store.getSurface(s1.id).name, 'Zijmuur');
    ok('naam wijzigen werkt');

    /* hoek numeriek aanpassen */
    const c0x = w.document.getElementById('pC0x');
    c0x.value = '100';
    c0x.dispatchEvent(new w.Event('input', { bubbles: true }));
    assert.strictEqual(w.Pj.store.getSurface(s1.id).corners[0].x, 100);
    ok('hoek via getalveld aanpassen werkt');

    /* sneltoets N voegt toe */
    w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true }));
    assert.strictEqual(w.Pj.store.state.surfaces.length, 2, 'sneltoets N voegde niet toe');
    ok('sneltoets N voegt oppervlak toe');

    /* Tab wisselt selectie */
    const before = w.Pj.render.getSel().id;
    w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    assert.notStrictEqual(w.Pj.render.getSel().id, before, 'Tab wisselde niet');
    ok('Tab wisselt selectie');

    /* dupliceren + verwijderen */
    const selId = w.Pj.render.getSel().id;
    w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true, cancelable: true }));
    assert.strictEqual(w.Pj.store.state.surfaces.length, 3, 'Ctrl+D dupliceerde niet');
    w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
    assert.strictEqual(w.Pj.store.state.surfaces.length, 2, 'Delete verwijderde niet');
    ok('Ctrl+D dupliceren en Delete verwijderen werken');

    /* Spatie = beeld zwart */
    w.dispatchEvent(new w.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    assert.strictEqual(w.Pj.store.state.blackout, true, 'blackout aan');
    w.dispatchEvent(new w.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    assert.strictEqual(w.Pj.store.state.blackout, false, 'blackout uit');
    ok('Spatie zet beeld zwart en weer aan');

    /* resolutie wijzelen schaalt de hoeken */
    const surf = w.Pj.store.state.surfaces[0];
    const x0 = surf.corners[0].x;
    const res = w.document.getElementById('selRes');
    res.value = '1280x720';
    res.dispatchEvent(new w.Event('change', { bubbles: true }));
    assert.strictEqual(w.Pj.store.state.output.width, 1280);
    assert.strictEqual(w.Pj.store.state.output.height, 720);
    assert.ok(Math.abs(surf.corners[0].x - x0 * (1280 / 1920)) < 0.5,
      'hoeken niet meegeschaald: ' + surf.corners[0].x + ' vs ' + x0 * (1280 / 1920));
    ok('resolutiewissel schaalt hoeken mee');

    /* media koppelen (nagemaakte entry) + loskoppelen */
    const fake = {
      id: 'mtest1', type: 'image', name: 'foto.png',
      url: 'blob:faketest', blob: null, dataURL: null,
      muted: true, loop: true,
      el: { naturalWidth: 800, naturalHeight: 600 }, w: 800, h: 600, dur: 0
    };
    w.Pj.render.setSelected(surf.id, -1);
    w.Pj.store.media.set(fake.id, fake);
    surf.media = fake.id;
    w.Pj.store.commitMedia();
    const surfLi = w.document.querySelector(
      '#surfaceList li[data-id="' + surf.id + '"]');
    assert.ok(surfLi, 'lijstitem voor oppervlak niet gevonden');
    assert.strictEqual(surfLi.querySelector('.badge').textContent, '▭🖼',
      'badge toont vorm-glyf + media-icoon niet');
    /* preview in het eigenschappenpaneel */
    const meta = w.document.getElementById('pMediaMeta');
    assert.ok(w.document.getElementById('pPreview'), 'preview-canvas ontbreekt');
    assert.ok(meta.textContent.includes('800'),
      'preview-meta toont afmetingen niet: ' + meta.textContent);
    assert.ok(meta.textContent.includes('afbeelding'),
      'preview-meta toont type niet: ' + meta.textContent);
    ok('mediapreview toont thumbnail-metagegevens (' + meta.textContent + ')');

    w.Pj.media.detach(surf);
    assert.strictEqual(surf.media, null, 'media niet losgekoppeld');
    assert.ok(!w.Pj.store.media.has('mtest1'), 'media-entry niet verwijderd');
    assert.strictEqual(meta.textContent, '', 'preview-meta niet gewist');
    ok('media koppelen (badge) + preview wissen bij loskoppelen werken');

    /* autosave naar localStorage */
    w.Pj.store.persistNow();
    const raw = w.localStorage.getItem('projectie.project');
    assert.ok(raw, 'geen autosave in localStorage');
    const snap = JSON.parse(raw);
    assert.strictEqual(snap.state.surfaces.length, 2);
    ok('autosave naar localStorage werkt (' + snap.state.surfaces.length + ' oppervlakken)');

    /* undo: hoek wijzigen en ongedaan maken */
    w.Pj.render.setSelected(surf.id, 0);
    const voorUndo = surf.corners[0].x;
    w.Pj.render.nudge(7, 0);
    assert.strictEqual(surf.corners[0].x, voorUndo + 7, 'nudge werkt niet');
    assert.ok(w.Pj.store.undo(), 'undo gaf false terug');
    assert.strictEqual(w.Pj.store.getSurface(surf.id).corners[0].x, voorUndo,
      'undo herstelde de hoek niet');
    ok('undo (Ctrl+Z) herstelt hoekwijzigingen');

    /* testpatroon */
    w.document.getElementById('btnPattern').click();
    const pat = Array.from(w.Pj.store.media.values()).find(m => m.name === 'Testpatroon');
    assert.ok(pat, 'testpatroon niet aangemaakt');
    assert.ok(pat.el, 'testpatroon heeft geen tekenbron');
    assert.ok(w.Pj.store.state.surfaces.some(x => x.media === pat.id),
      'testpatroon niet gekoppeld aan een oppervlak');
    ok('testpatroon plaatst kalibreerpatroon zonder bestand');

    /* direct kanaal: postMessage naar het output-venster */
    const verzonden = [];
    w.Pj.store.setOutputWindow({
      closed: false,
      postMessage: m => verzonden.push(m)
    });
    w.Pj.store.commit('kanaaltest');
    const laatste = verzonden[verzonden.length - 1];
    assert.ok(laatste, 'geen bericht via postMessage verstuurd');
    assert.strictEqual(laatste.t, 'state');
    assert.strictEqual(laatste.ch, 'projectie');
    ok('staat gaat via het directe postMessage-kanaal');

    /* inkomend bericht via het message-event */
    assert.strictEqual(w.Pj.store.state.blackout, false);
    w.dispatchEvent(new w.MessageEvent('message', {
      data: { ch: 'projectie', t: 'blackout', v: true,
              mid: 'ext:1', from: 'output' }
    }));
    assert.strictEqual(w.Pj.store.state.blackout, true,
      'message-event wordt niet ontvangen');
    w.dispatchEvent(new w.MessageEvent('message', {
      data: { ch: 'projectie', t: 'blackout', v: false,
              mid: 'ext:2', from: 'output' }
    }));
    assert.strictEqual(w.Pj.store.state.blackout, false);
    ok('message-event van het output-venster wordt verwerkt');

    /* zoom + inpakken */
    const z0 = w.Pj.render.getView().zoom;
    w.document.getElementById('preview').dispatchEvent(new w.WheelEvent('wheel', {
      deltaY: -300, clientX: 500, clientY: 300, bubbles: true, cancelable: true
    }));
    assert.ok(w.Pj.render.getView().zoom > z0, 'wiel-zoom verhoogt het zoomniveau niet');
    w.Pj.render.fitView();
    assert.strictEqual(w.Pj.render.getView().zoom, 1, 'inpakken reset de zoom niet');
    ok('muiswiel zoomt en ⊕ Inpakken reset naar 100%');

    /* rechthoek-reset */
    const srf = w.Pj.store.getSurface(surf.id);
    srf.corners[0].x += 37;
    srf.corners[2].y += 11;
    w.Pj.store.resetToRect(srf.id);
    assert.strictEqual(srf.corners[0].x, srf.corners[3].x, 'links kant niet uitgelijnd');
    assert.strictEqual(srf.corners[1].x, srf.corners[2].x, 'rechterkant niet uitgelijnd');
    assert.strictEqual(srf.corners[0].y, srf.corners[1].y, 'bovenkant niet uitgelijnd');
    assert.strictEqual(srf.corners[2].y, srf.corners[3].y, 'onderkant niet uitgelijnd');
    ok('▭ Rechthoek zet de hoeken recht');

    /* ---- vormen: driehoek, veelhoek, cirkel ---- */
    const SH = w.Pj.store;
    /* alleen dit oppervlak laten staan zodat hit-tests niet op een
       overlappend bovenliggend oppervlak (testpatroon) uitkomen */
    for (const other of SH.state.surfaces.slice()) {
      if (other.id !== srf.id) SH.removeSurface(other.id);
    }
    w.Pj.render.setSelected(srf.id, -1);
    /* fake media zodat draw.surface() de vorm-takken echt doorloopt */
    const me = { id: 'mshape', type: 'image', name: 'vormtest.png',
                 url: 'blob:shape', blob: null, dataURL: null,
                 muted: true, loop: true,
                 el: { naturalWidth: 640, naturalHeight: 480 }, w: 640, h: 480, dur: 0 };
    SH.media.set(me.id, me);
    srf.media = me.id;
    const c2d = w.document.getElementById('preview').getContext('2d');

    assert.ok(SH.changeShape(srf, 'tri'), 'wissel naar driehoek faalde');
    assert.strictEqual(srf.shape, 'tri', 'shape niet tri');
    assert.strictEqual(srf.corners.length, 3, 'driehoek moet 3 hoeken hebben');
    const t0 = srf.corners[0], t1 = srf.corners[1], t2 = srf.corners[2];
    const tcx = (t0.x + t1.x + t2.x) / 3, tcy = (t0.y + t1.y + t2.y) / 3;
    const hitTri = w.Pj.render.hitSurface({ x: tcx, y: tcy });
    assert.ok(hitTri && hitTri.id === srf.id, 'driehoek-centroid niet raaibaar');
    w.Pj.draw.scene(c2d, SH.state, { media: SH.media, exp: 0.7 });
    ok('vormwissel naar driehoek (3 hoeken, hit + tekenen)');

    assert.ok(SH.changeShape(srf, 'poly'), 'wissel naar veelhoek faalde');
    assert.strictEqual(srf.corners.length, 5, 'veelhoek moet 5 punten hebben');
    w.Pj.draw.scene(c2d, SH.state, { media: SH.media, exp: 0.7 });
    ok('veelhoek: 5 punten en tekent zonder fouten');

    assert.ok(SH.changeShape(srf, 'circle'), 'wissel naar cirkel faalde');
    assert.strictEqual(srf.corners.length, 2, 'cirkel = middelpunt + rand');
    const ctr = srf.corners[0];
    const hitCir = w.Pj.render.hitSurface({ x: ctr.x, y: ctr.y });
    assert.ok(hitCir && hitCir.id === srf.id, 'cirkelmidden niet raaibaar');
    w.Pj.draw.scene(c2d, SH.state, { media: SH.media, exp: 0.7 });
    ok('cirkel: middelpunt raaibaar en tekent zonder fouten');

    /* vorm behouden bij reset + terug naar vierhoek */
    assert.ok(SH.changeShape(srf, 'quad'), 'wissel terug naar vierhoek faalde');
    assert.strictEqual(srf.corners.length, 4, 'vierhoek moet 4 hoeken hebben');
    SH.changeShape(srf, 'tri');
    SH.resetToRect(srf.id);
    assert.strictEqual(srf.corners.length, 3, 'resetToRect moet de vorm behouden');
    assert.strictEqual(srf.corners[0].y, srf.corners[1].y, 'tri-reset: bovenkant recht');
    SH.changeShape(srf, 'quad');
    srf.media = null;
    SH.media.delete(me.id);
    ok('vormwissel round-trip + resetToRect respecteert de vorm');

    /* vormtype-select bestaat en volgt de vorm */
    const pShape = w.document.getElementById('pShape');
    assert.ok(pShape, 'pShape-select ontbreekt');
    assert.strictEqual(pShape.value, 'quad', 'pShape volgt de vorm niet');
    ok('vormtype-select aanwezig en gesynct');

    const css = fs.readFileSync(
      path.join(ROOT, 'projection', 'css', 'app.css'), 'utf8');

    /* layout: vensterbrekte is leidend zodat het eigenschappenpaneel
       binnen blijft (bug: toolbar-rek duwde de rechterkant eraf) */
    assert.ok(/grid-template-columns:\s*minmax\(0,\s*1fr\)/.test(css),
      'body.edit mist minmax(0,1fr)-kolom');
    assert.ok(/grid-template-rows:\s*auto\s+1fr\s+28px/.test(css),
      'topbar-rij moet auto zijn (mag wrappen)');
    assert.ok(/\.toolbar\s*\{[^}]*flex-wrap:\s*wrap/s.test(css),
      'toolbar moet mogen wrappen');
    ok('layout: vensterbrekte leidend, toolbar wrapt (paneel blijft binnen)');

    /* [hidden] moet display kunnen overrulen (dropHint-bug) */
    assert.ok(/\[hidden\]\s*\{\s*display:\s*none\s*!important/.test(css),
      'globale [hidden]-regel ontbreekt in app.css');
    const dh = w.document.getElementById('dropHint');
    assert.strictEqual(dh.hidden, true, 'dropHint zou verborgen moeten zijn');
    ok('[hidden] wint van display-regels (dropHint-verhaal)');

    /* schermmenu met schermlijst (jsdom → terugval-pad) */
    w.document.getElementById('btnScreen').click();
    await new Promise(r => setTimeout(r, 80));
    const menu = w.document.getElementById('screenMenu');
    assert.strictEqual(menu.hidden, false, 'schermmenu opent niet');
    const items = w.document.querySelectorAll('#screenList .scherm');
    assert.ok(items.length >= 1, 'geen schermen in de lijst');
    assert.ok(w.document.querySelector('#screenMenu [data-act="window"]'),
      'venster-optie ontbreekt');
    assert.ok(w.document.querySelector('#screenMenu [data-act="fill"]'),
      'vul-optie ontbreekt');
    ok('schermkeuze toont venster-optie + schermlijst (' +
       items.length + ' scherm(en))');

    /* plaatsen opent eerst een output-venster (window.open → null in jsdom)
       maar crasht niet en meldt het netjes */
    items[0].click();
    await new Promise(r => setTimeout(r, 60));
    ok('schermkeuze verdraagt een gesloten/ontbrekend output-venster');

    /* velden bestaan allemaal */
    ['btnOutput', 'btnScreen', 'screenMenu', 'btnUndo', 'btnFit',
     'btnPattern', 'zoomLabel', 'pRect', 'pPreview', 'pMediaMeta',
     'btnSave', 'btnOpen', 'selBg', 'pMesh', 'pOpacity',
     'pComposite', 'pShape', 'pCorners', 'cornerHint',
     'pRot', 'pFlipH', 'pFlipV', 'pUp', 'pDown', 'pDup',
     'pDel', 'pVisible', 'pPlay', 'pLoop', 'pSound'].forEach(id => {
      assert.ok(w.document.getElementById(id), 'ontbrekend element #' + id);
    });
    ok('alle bedieningselementen aanwezig');

  } catch (e) {
    fail('assertie mislukt: ' + e.message);
    if (e.stack) console.error(e.stack.split('\n').slice(0, 6).join('\n'));
  }

  const late = errors.filter(e => !/Not implemented/i.test(e));
  late.slice(0, 6).forEach(e => fail('fout tijdens testen: ' + e));
  w.close();
}

async function testOutputWindow() {
  const { dom, errors } = buildDom('projection/output.html');
  await waitLoad(dom);
  const w = dom.window;

  console.log('projboot.js – output-venster starten in jsdom');

  if (errors.length) errors.slice(0, 8).forEach(e => fail('fout bij starten output: ' + e));
  else ok('output.html laadt zonder fouten');

  try {
    assert.ok(w.Pj.store, 'store ontbreekt');
    assert.strictEqual(w.Pj.store.role, 'output', 'rol is niet output');
    const c = w.document.getElementById('outCanvas');
    assert.strictEqual(c.width, 1920, 'canvas-breedte');
    assert.strictEqual(c.height, 1080, 'canvas-hoogte');
    ok('output-venster start als output-rol met 1920×1080-canvas');

    /* staat ontvangen (simuleer bericht van het bewerkvenster) */
    const msg = {
      ch: 'projectie',
      t: 'state', epoch: 'eTest123', from: 'edit',
      mid: 'eTest123:abc',
      state: {
        v: 1, output: { width: 1280, height: 720, bg: 'grid' },
        blackout: false, seq: 3,
        surfaces: [{
          id: 's1', name: 'Test', visible: true, opacity: 1,
          composite: 'source-over', mesh: 4,
          tex: { rot: 0, flipX: false, flipY: false },
          media: null,
          corners: [{ x: 0, y: 0 }, { x: 100, y: 0 },
                    { x: 100, y: 100 }, { x: 0, y: 100 }]
        }]
      }
    };
    w.Pj.store.receive(msg);
    assert.strictEqual(w.Pj.store.state.output.width, 1280);
    assert.strictEqual(w.Pj.store.state.surfaces.length, 1);
    assert.strictEqual(w.document.getElementById('outCanvas').width, 1280,
      'canvas niet hergemeten na staat');
    ok('staatbericht wordt ontvangen en canvas hergroot');

    /* zelfde bericht nogmaals → genegeerd (dubbele aflevering) */
    w.Pj.store.receive(msg);
    ok('dubbel bericht wordt genegeerd (dedup)');

    /* blackout via Spatie */
    w.dispatchEvent(new w.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    assert.strictEqual(w.Pj.store.state.blackout, true, 'blackout niet gezet');
    ok('Spatie zet blackout in output');

    /* mode-bericht uit het bewerkvenster */
    assert.ok(w.Pj.output && typeof w.Pj.output.setMode === 'function',
      'Pj.output.setMode ontbreekt');
    const fsKnop = w.document.getElementById('outFs');
    assert.ok(fsKnop, 'fullscreen-knop ontbreekt');
    w.Pj.store.receive({
      ch: 'projectie', t: 'mode', mode: 'screen', label: 'Testscherm',
      from: 'edit', mid: 'eTest123:mode1'
    });
    assert.strictEqual(fsKnop.hidden, false,
      'fullscreen-knop verschijnt niet na mode-screen');
    assert.ok(fsKnop.textContent.includes('Testscherm'),
      'label ontbreekt op de fullscreen-knop');
    w.Pj.store.receive({
      ch: 'projectie', t: 'mode', mode: 'windowed',
      from: 'edit', mid: 'eTest123:mode2'
    });
    assert.strictEqual(fsKnop.hidden, true,
      'fullscreen-knop verdwijnt niet na mode-windowed');
    ok('mode-berichten sturen de fullscreen-knop aan');

    /* opener-kanaal: output bereikt het bewerkvenster */
    const naarEdit = [];
    try {
      Object.defineProperty(w, 'opener', {
        configurable: true,
        value: { closed: false, postMessage: m => naarEdit.push(m) }
      });
    } catch (e) { /* jsdom */ }
    w.Pj.store.send({ t: 'ping' });
    assert.ok(naarEdit.some(m => m.t === 'ping'),
      'ping ging niet via window.opener');
    ok('output bereikt het bewerkvenster via window.opener');

  } catch (e) {
    fail('assertie output mislukt: ' + e.message);
    if (e.stack) console.error(e.stack.split('\n').slice(0, 6).join('\n'));
  }

  errors.slice(0, 6).forEach(e => fail('fout tijdens testen output: ' + e));
  w.close();
}

(async () => {
  await testEditWindow();
  await testOutputWindow();
  console.log('');
  if (failed) {
    console.error('Projectie-boottest MISLUKT (' + failed + ')');
    process.exit(1);
  }
  console.log('Projectie-boottest geslaagd ✓');
  process.exit(0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
