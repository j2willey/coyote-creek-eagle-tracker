// @ts-check
/**
 * The EBoR paperwork page (`/committee/ebor-paperwork`, Task 12): sign the Verified Eagle Application (Requirement 7)
 * at the board, then file it and draft the Council email. (The Advancement Report was dropped 2026-11-17: Council no
 * longer uses it.)
 *
 * Built on the Sign Workshop's engine: `pdfEngine` (decrypt, flatten, draw upright on rotated pages), `pdfPlan`
 * (placement maths, ink palette), `pdfDraw` (the touch / stylus draw pad), `pdfView` (the scrollable pages with
 * draggable marks). The page's HTML passes in the committee helpers (api, $, el, session ...) so this file stays
 * type-checked without importing the untyped committee.js.
 */
import { ensurePdfLibs, ensureGoogleScriptFonts, renderTypedSignaturePngAsync, loadSavedSignature } from './pdfWorkshop.js';
import { SCRIPT_FONTS, INK_COLORS, DEFAULT_INK, normalizeInk, SIGNATURE_BASE_WIDTH_PT, fitTextFontSize, TEXT_FONT_MIN_PT, TEXT_FONT_MAX_PT, clampItemToPage } from './pdfPlan.js';
import { createZoomControl, loadZoom } from './pdfZoom.js';
import { inspectPdfWithPdfJs, applyMarksAndFlatten } from './pdfEngine.js';
import { createPageView } from './pdfView.js';
import { createDrawPad } from './pdfDraw.js';
import { pngAspect, dataUrlToBytes, inkToPngDataUrl } from './pdfInk.js';
import { openSigningOverlay } from './pdfSignPad.js';
import { inkAspect, pixelWidthForBox } from './pdfStrokes.js';
import { findRequirement7Page, requirement7DateMarks, fitSignatureToBox } from './pdfPaperwork.js';

// Ink, font and Type / Draw only: never a signature (several people sign on one device).
const STORE_KEY = 'ccacEborPaperwork_v1';

/**
 * @typedef {{ text: string, font: string, ink: string }} Typed  a typed signature's recipe (it stays editable)
 * @typedef {{ dataUrl: string, ink: import('./pdfStrokes.js').Ink | null, typed?: Typed }} SigResult
 * @typedef {import('./pdfView.js').ViewMark & { slotKey?: string }} Mark
 * @typedef {{ key: string, label: string, rep: boolean, name: string, dataUrl: string, aspect: number,
 *   ink: import('./pdfStrokes.js').Ink | null, px: number, typed: Typed | null }} Slot  `ink`: a pen signature as strokes (its picture is drawn from them)
 * @typedef {{
 *   kind: 'application', host: any, pagesBar: any, slotsBox: any,
 *   baseBytes: Uint8Array | null, pdfjsDoc: any, view: import('./pdfView.js').PageView | null,
 *   pageSizes: Array<{ width: number, height: number }>, marks: Mark[], slots: Slot[],
 *   armed: Slot | null, verifiedId: string,
 *   bar: { el: HTMLElement, sync: () => void } | null
 * }} DocState
 */

/** @param {any} deps */
export function initPaperwork(deps) {
  const { api, $, el, session, meLine, meText, needSignIn, isSignedOut, readBase64, sizeText } = deps;
  // /sign (remote signing, Jim W., 2026-11-12): one signer on their own device, their own boxes only, on the Partial copies.
  const signer = deps.mode === 'signer';
  // Replacement copy (Jim W., 2026-12-20; ?replace=1, Dev page for now): the signed application already went to Council but
  // is hard to read. Eagle Earned Scouts Council hasn't acknowledged; only the original Verified Application is signed; the
  // row does not move; the email is a replacement (Cc the committee group only).
  const replace = deps.mode === 'replace';
  const R = replace ? { replace: true } : {};
  /** @type {any} the Scout's signatures outside the room (committee page) */
  let sigStatus = null;
  /** @type {Record<string, string>} name (lower case) -> email, for "Send for signatures" */
  let emailFor = {};

  /** @type {any} */
  let data = null;
  /** @type {any} */
  let sc = null;
  let loadSeq = 0;
  let dirty = false;
  const maxMB = () => (data && data.maxUploadMB) || 20;

  const stored = (() => { try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch { return {}; } })();
  let ink = normalizeInk(stored.ink || loadSavedSignature('').ink || DEFAULT_INK);
  let fontKey = String(stored.fontKey || 'dancing');
  let sigMode = stored.mode === 'draw' ? 'draw' : 'type';
  const saveSettings = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify({ ink, fontKey, mode: sigMode })); } catch { /* private mode */ } };

  /** @param {'application'} kind @returns {DocState} */
  const newDoc = kind => ({ kind, host: $('hostApplication'), pagesBar: $('pagesApplication'), slotsBox: $('slotsApplication'), baseBytes: null,
    pdfjsDoc: null, view: null, pageSizes: [], marks: [], slots: [], armed: null, verifiedId: '', bar: null });
  const docs = { application: newDoc('application') };

  /** @param {string} t @param {string} [c] */
  const say = (t, c) => { $('saveMsg').textContent = t; $('saveMsg').className = c || 'muted'; };
  /** @param {any} e */
  const fail = e => {
    if (isSignedOut(e)) { $('app').hidden = true; $('msg').hidden = false; needSignIn($('msg'), e.message); return; }
    say(e && e.message ? e.message : String(e), 'err');
  };

  // ---- ink palette (a row of colour dots) ----
  /** @type {Array<() => void>} */
  const inkSyncs = [];
  /** @param {any} row */
  function buildInkRow(row) {
    row.replaceChildren(el('span', { className: 'hint', textContent: 'Ink:' }));
    /** @type {any[]} */
    const btns = [];
    for (const c of INK_COLORS) {
      const b = el('button', { type: 'button', className: 'ws-ink', title: c.label });
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', c.label);
      b.style.background = c.hex;
      b.onclick = () => setInk(c.key);
      btns.push(b);
      row.appendChild(b);
    }
    const sync = () => btns.forEach((b, i) => { const on = INK_COLORS[i].key === ink; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    inkSyncs.push(sync);
    sync();
  }
  /** @param {string} key */
  function setInk(key) {
    ink = normalizeInk(key);
    saveSettings();
    inkSyncs.forEach(f => f());
    // The date follows the ink; a finished signature keeps the colour it was made in.
    // A pen signature is strokes, so it is re-drawn in the new colour; a typed one keeps the colour it was made in.
    for (const d of Object.values(docs)) {
      d.marks.forEach(m => { if (m.kind === 'text') m.ink = ink; });
      for (const s of d.slots) if (s.ink) redrawSlot(d, s);
      if (d.view) d.view.refresh();
      if (d.bar) d.bar.sync();
      refreshSlots(d);
    }
    if (sigDialogOpen) { sigPad.redraw(); void renderTyped(); }
  }

  // ---- the signature dialog (one for all signers) ----
  const dlg = $('sigDlg');
  const sigText = $('sigText');
  const sigFont = $('sigFont');
  const sigPreview = $('sigPreview');
  const sigPad = createDrawPad($('sigPad'), { getInk: () => ink, onChange: () => { $('sigMsg').textContent = ''; } });
  let sigDialogOpen = false;
  /** @type {((r: SigResult | null) => void) | null} */
  let sigResolve = null;
  buildInkRow($('sigInk'));
  sigFont.replaceChildren(...SCRIPT_FONTS.map(f => { const o = el('option', { value: f.key, textContent: f.label }); o.style.fontFamily = `'${f.family}', cursive`; return o; }));
  async function renderTyped() {
    sigFont.style.fontFamily = `"${(SCRIPT_FONTS.find(f => f.key === sigFont.value) || SCRIPT_FONTS[0]).family}", cursive`;
    sigPreview.src = sigText.value.trim() ? await renderTypedSignaturePngAsync(sigText.value, sigFont.value, ink) : '';
  }
  sigText.oninput = () => void renderTyped();
  sigFont.onchange = () => { fontKey = sigFont.value; saveSettings(); void renderTyped(); };
  /** @param {string} mode */
  function setSigMode(mode) {
    sigMode = mode === 'draw' ? 'draw' : 'type';
    saveSettings();
    dlg.querySelectorAll('.ws-tab').forEach((/** @type {any} */ b) => b.classList.toggle('active', b.dataset.mode === sigMode));
    $('sigType').hidden = sigMode !== 'type';
    $('sigDraw').hidden = sigMode !== 'draw';
    $('sigMsg').textContent = '';
  }
  dlg.querySelectorAll('.ws-tab').forEach((/** @type {any} */ b) => { b.onclick = () => setSigMode(b.dataset.mode || 'type'); });
  $('sigUndo').onclick = () => sigPad.undo();
  $('sigClear').onclick = () => sigPad.clear();
  /** @param {SigResult | null} result */
  function closeSig(result) {
    if (!sigResolve) return;
    const r = sigResolve; sigResolve = null; sigDialogOpen = false;
    if (dlg.open) dlg.close();
    r(result);
  }
  $('sigCancel').onclick = () => closeSig(null);
  dlg.addEventListener('cancel', (/** @type {Event} */ ev) => { ev.preventDefault(); closeSig(null); });
  $('sigUse').onclick = async () => {
    if (sigMode === 'type') {
      if (!sigText.value.trim()) { $('sigMsg').textContent = 'Type the signature first.'; return; }
      closeSig({ dataUrl: await renderTypedSignaturePngAsync(sigText.value, sigFont.value, ink), ink: null,
        typed: { text: sigText.value.trim(), font: sigFont.value, ink } });
    } else {
      const drawn = sigPad.getInk();
      if (!drawn) { $('sigMsg').textContent = 'Draw the signature first.'; return; }
      closeSig({ dataUrl: '', ink: drawn });
    }
  };
  /** @param {string} title @param {string} name @param {string} [mode] 'type' (default) or 'draw' @returns {Promise<SigResult | null>} a typed signature's PNG or a drawn one's strokes; null when cancelled */
  async function askSignature(title, name, mode = 'type') {
    ensureGoogleScriptFonts();
    $('sigTitle').textContent = title;
    $('sigWho').textContent = `Signer: ${name}`;
    sigText.value = name;
    sigFont.value = SCRIPT_FONTS.some(f => f.key === fontKey) ? fontKey : 'dancing';
    sigPad.clear();
    setSigMode(mode === 'draw' ? 'draw' : 'type');   // opens on Type (name + font + colour) unless asked for Draw
    inkSyncs.forEach(f => f());
    sigDialogOpen = true;
    dlg.showModal();
    void renderTyped();
    return new Promise(resolve => { sigResolve = resolve; });
  }

  // ---- documents: open a PDF into a view ----
  /** @param {DocState} d @param {Uint8Array} bytes */
  async function openPdf(d, bytes) {
    const { pdfjsLib } = await ensurePdfLibs();
    if (d.view) d.view.destroy();
    if (d.pdfjsDoc) { try { void d.pdfjsDoc.destroy(); } catch { /* ignore */ } }
    const insp = await inspectPdfWithPdfJs(pdfjsLib, bytes);
    d.pdfjsDoc = insp.pdfjsDoc;
    d.pageSizes = insp.pageSizes;
    d.baseBytes = bytes;
    d.marks = [];
    d.armed = null;
    const bar = viewBar(d);
    d.view = createPageView(d.host, {
      pdfjsDoc: d.pdfjsDoc, pageSizes: d.pageSizes, getMarks: () => d.marks,
      onRemove: m => { d.marks = d.marks.filter(x => x !== m); afterMarksChanged(d); },
      onChange: () => { dirty = true; refreshInkMarks(d); bar.sync(); },
      onPageClick: (pageIndex, point) => placeAtPoint(d, pageIndex, point),
      onCurrentPage: () => drawPageBar(d),
      onSelect: () => bar.sync(),
      zoom: loadZoom()
    });
    bar.sync();
    drawPageBar(d);
    refreshSlots(d);
    return insp;
  }
  /**
   * The signature part of the bar above a document (Jim W., 2026-11-12), shown while a signature on the page is
   * selected: Size − / + for any signature; for a TYPED one also its text, script font and colour, which stay
   * editable after it is placed (the picture is re-made from the recipe). A pen signature is redone with
   * "Sign with pen…" and follows the Ink row.
   * @param {DocState} d
   * @returns {{ el: HTMLElement, sync: () => boolean }}  sync() returns whether it is showing
   */
  function signatureBar(d) {
    const label = el('span', { className: 'hint' });
    const text = /** @type {HTMLInputElement} */ (el('input', { type: 'text', autocomplete: 'off', spellcheck: false, title: 'The typed signature' }));
    const font = /** @type {HTMLSelectElement} */ (el('select', { className: 'ws-font-select', title: 'Script font' },
      ...SCRIPT_FONTS.map(f => { const o = el('option', { value: f.key, textContent: f.label }); o.style.fontFamily = `'${f.family}', cursive`; return o; })));
    const inks = el('span', { className: 'ws-ink-row ep-inline-ink' });
    /** @type {HTMLButtonElement[]} */
    const inkBtns = INK_COLORS.map(c => {
      const b = /** @type {HTMLButtonElement} */ (el('button', { type: 'button', className: 'ws-ink', title: c.label }));
      b.style.background = c.hex;
      b.setAttribute('aria-label', c.label);
      b.onclick = () => edit({ ink: c.key });
      inks.appendChild(b);
      return b;
    });
    const typedPart = el('span', {}, text, font, inks);
    const penNote = el('span', { className: 'hint', textContent: 'Pen signature: redo it with “Sign with pen…”; colour follows the Ink row.' });
    const smaller = el('button', { type: 'button', className: 'ws-step-btn', textContent: '−', title: 'Smaller' });
    const larger = el('button', { type: 'button', className: 'ws-step-btn', textContent: '+', title: 'Larger' });
    const wrap = el('span', {}, label, typedPart, penNote, el('span', { className: 'hint', textContent: 'Size' }), smaller, larger);
    /** @returns {{ m: Mark, s: Slot } | null} */
    const current = () => {
      const selId = d.view ? d.view.selectedId() : '';
      const m = d.marks.find(x => x.id === selId && x.kind === 'image' && x.slotKey);
      const s = m && d.slots.find(x => x.key === m.slotKey);
      return m && s ? { m, s } : null;
    };
    let seq = 0;
    /** @param {Partial<Typed>} change */
    async function edit(change) {
      const cur = current();
      if (!cur || !cur.s.typed) return;
      const s = cur.s;
      s.typed = { ...s.typed, ...change };
      if (change.font) { fontKey = change.font; saveSettings(); }
      sync();
      if (!s.typed.text.trim()) return;
      const mine = ++seq;
      const url = await renderTypedSignaturePngAsync(s.typed.text, s.typed.font, s.typed.ink);
      if (mine !== seq || !url) return;
      s.dataUrl = url;
      s.aspect = await pngAspect(url);
      signatureChanged(d, s);
    }
    text.oninput = () => void edit({ text: text.value });
    font.onchange = () => void edit({ font: font.value });
    /** @param {number} f */
    const scale = f => {
      const cur = current();
      if (!cur) return;
      const { m } = cur;
      const ps = d.pageSizes[m.pageIndex];
      const w = Math.max(24, Math.min(ps.width, m.width * f)), h = w * (m.height / Math.max(1, m.width));
      const r = clampItemToPage({ x: m.x + (m.width - w) / 2, y: m.y + (m.height - h) / 2, width: w, height: h }, ps);
      m.x = Math.round(r.x * 10) / 10; m.y = Math.round(r.y * 10) / 10;
      m.width = Math.round(r.width * 10) / 10; m.height = Math.round(r.height * 10) / 10;
      dirty = true;
      refreshInkMarks(d);
      if (d.view) d.view.refresh();
    };
    smaller.onclick = () => scale(1 / 1.1);
    larger.onclick = () => scale(1.1);
    const sync = () => {
      const cur = current();
      wrap.style.display = cur ? 'contents' : 'none';
      if (!cur) return false;
      const t = cur.s.typed;
      label.textContent = `${cur.m.label}:`;
      typedPart.style.display = t ? 'contents' : 'none';
      penNote.hidden = !!t || !cur.s.ink;
      if (t) {
        if (document.activeElement !== text) text.value = t.text;
        font.value = t.font;
        font.style.fontFamily = `"${(SCRIPT_FONTS.find(f => f.key === t.font) || SCRIPT_FONTS[0]).family}", cursive`;
        inkBtns.forEach((b, i) => b.classList.toggle('on', INK_COLORS[i].key === t.ink));
      }
      return true;
    };
    return { el: wrap, sync };
  }

  /**
   * The bar above a document (Jim W., 2026-11-12): zoom, and for a text mark (the Requirement 7 date) its text and
   * font size. The text is free to edit (add or remove spaces to line the numbers up with the form's boxes); the
   * size is "Auto" (fits the box) or a fixed size in points, because each form's boxes need a different size.
   * The selected text mark is edited, else the first one. Built once per document.
   * @param {DocState} d
   */
  function viewBar(d) {
    if (d.bar) return d.bar;
    const label = el('span', { className: 'hint' });
    const input = /** @type {HTMLInputElement} */ (el('input', { type: 'text', autocomplete: 'off', spellcheck: false,
      title: 'Add or remove spaces to line the numbers up with the boxes on the form' }));
    const smaller = el('button', { type: 'button', className: 'ws-step-btn', textContent: '−', title: 'Smaller text' });
    const larger = el('button', { type: 'button', className: 'ws-step-btn', textContent: '+', title: 'Larger text' });
    const size = el('span', { className: 'ws-size-val' });
    const auto = el('button', { type: 'button', className: 'ws-linkbtn', textContent: 'Auto', title: 'Fit the text to its box' });
    const textPart = el('span', { className: 'ep-textpart' }, label, input, el('span', { className: 'hint', textContent: 'Size' }), smaller, size, larger, auto);
    const sig = signatureBar(d);
    /** @returns {Mark | undefined} */
    const target = () => {
      const texts = d.marks.filter(m => m.kind === 'text');
      const selId = d.view ? d.view.selectedId() : '';
      return texts.find(m => m.id === selId) || texts[0];
    };
    const sync = () => {
      const showSig = sig.sync();
      const m = showSig ? undefined : target();
      textPart.style.display = m ? 'contents' : 'none';
      if (!m) return;
      label.textContent = `${m.label}:`;
      if (document.activeElement !== input) input.value = String(m.text || '');
      const fixed = Number(m.fontSize) || 0;
      const pt = fitTextFontSize(String(m.text || ''), m.width, m.height, fixed);
      size.textContent = fixed > 0 ? `${pt} pt` : `Auto (${pt} pt)`;
      auto.disabled = fixed <= 0;
      smaller.disabled = pt <= TEXT_FONT_MIN_PT;
      larger.disabled = pt >= TEXT_FONT_MAX_PT;
    };
    const changed = () => { dirty = true; if (d.view) d.view.refresh(); sync(); };
    input.oninput = () => { const m = target(); if (m) { m.text = input.value; changed(); } };
    const step = (/** @type {number} */ delta) => {
      const m = target();
      if (!m) return;
      const cur = fitTextFontSize(String(m.text || ''), m.width, m.height, Number(m.fontSize) || 0);
      m.fontSize = Math.max(TEXT_FONT_MIN_PT, Math.min(TEXT_FONT_MAX_PT, Math.round((cur + delta) * 2) / 2));
      changed();
    };
    smaller.onclick = () => step(-0.5);
    larger.onclick = () => step(0.5);
    auto.onclick = () => { const m = target(); if (m) { m.fontSize = 0; changed(); } };
    const zoom = createZoomControl(d.host, z => { if (d.view) d.view.setZoom(z); }, loadZoom());
    const row = el('div', { className: 'ep-textbar' }, sig.el, textPart, zoom.el);
    d.host.before(row);
    d.bar = { el: row, sync };
    return d.bar;
  }

  /** @param {DocState} d */
  function drawPageBar(d) {
    d.pagesBar.replaceChildren(el('span', { className: 'hint', textContent: 'Jump to page:' }));
    const cur = d.view ? d.view.currentPage() : 0;
    d.pageSizes.forEach((_, i) => {
      const b = el('button', { type: 'button', className: 'ws-page-btn' + (i === cur ? ' active' : '') + (d.marks.some(m => m.pageIndex === i) ? ' marked' : ''), textContent: String(i + 1) });
      b.onclick = () => d.view && d.view.scrollToPage(i);
      d.pagesBar.appendChild(b);
    });
  }
  /** @param {DocState} d */
  function afterMarksChanged(d) {
    dirty = true;
    if (d.view) d.view.refresh();
    if (d.bar) d.bar.sync();
    drawPageBar(d);
    refreshSlots(d);
  }

  // ---- signer slots ----
  /** @param {DocState} d @param {Slot} s */
  const slotPlaced = (d, s) => d.marks.some(m => m.slotKey === s.key);
  /** @param {DocState} d */
  /** @param {DocState} d */
  function refreshSlots(d) {
    d.slotsBox.querySelectorAll('.ep-slot').forEach((/** @type {any} */ b) => { if (b.sync) b.sync(); });
  }

  /** @param {DocState} d */
  function renderSlots(d) {
    d.slotsBox.replaceChildren(
      el('h3', { textContent: signer ? (d.slots.length ? 'Your signature' + (d.slots.length > 1 ? 's' : '') : 'Nothing for you to sign here')
        : 'Requirement 7: two signatures' }),
      el('p', { className: 'hint', textContent: signer
        ? (d.slots.length ? 'Check your name, sign, and place the signature on its line. Signatures already on the document stay as they are.' : 'This document is shown so you can read it.')
        : 'Each signer types their name, then signs. At least one signer must be a District Advancement Committee / Council representative.' }),
      ...d.slots.map(s => {
        const name = el('input', { type: 'text', value: s.name, placeholder: 'Signer\'s name (type it)', autocomplete: 'off' });
        name.setAttribute('list', 'boardNames');
        name.setAttribute('aria-label', `Name of the signer: ${s.label}`);
        const rep = el('input', { type: 'checkbox', checked: s.rep });
        const sign = el('button', { type: 'button', textContent: 'Type signature…', title: 'Your name in a script font and the colour you pick (or draw it with the mouse)' });
        const pen = el('button', { type: 'button', textContent: '✍ Sign with pen…', title: 'A large pad for a pen tablet, stylus, finger or mouse' });
        const place = el('button', { type: 'button' });
        const thumb = el('img', { className: 'ep-thumb', alt: 'Signature', hidden: true });
        const status = el('span', { className: 'hint' });
        const box = el('div', { className: 'ep-slot' },
          el('h4', { textContent: s.label }), name,
          signer ? '' : el('label', { className: 'choice' }, rep, ' ' + (data.repLabel || 'District Advancement Committee / Council representative')),
          el('div', { className: 'ep-actions' }, sign, pen, thumb, place, status));
        const sync = () => {
          const placed = slotPlaced(d, s);
          sign.disabled = s.name.trim().length < 2;
          pen.disabled = s.name.trim().length < 2;
          thumb.hidden = !s.dataUrl;
          if (s.dataUrl && thumb.getAttribute('src') !== s.dataUrl) thumb.src = s.dataUrl;
          sign.textContent = s.dataUrl ? 'Type again…' : 'Type signature…';
          place.disabled = !s.dataUrl;
          place.textContent = placed ? 'Move to its line' : 'Place on the page…';
          status.textContent = !s.dataUrl ? 'Not signed yet.' : placed ? 'Placed. Drag it to adjust.' : 'Signed. Place it on the page.';
          box.classList.toggle('done', placed && s.name.trim().length >= 2);
        };
        name.oninput = () => { s.name = name.value; dirty = true; refreshSlots(d); };
        rep.onchange = () => { s.rep = rep.checked; };
        sign.onclick = async () => {
          const got = await askSignature(s.label, s.name.trim());
          if (!got) return;
          if (got.ink) { s.typed = null; setSlotInk(d, s, got.ink); }
          else {
            s.ink = null; s.typed = got.typed || null; s.dataUrl = got.dataUrl; s.aspect = await pngAspect(got.dataUrl);
            signatureChanged(d, s);
          }
        };
        pen.onclick = async () => {
          const res = await openSigningOverlay({ title: s.label, who: `Signer: ${s.name.trim()}`, inkKey: ink });
          if (!res) return;
          if (res.inkKey !== ink) setInk(res.inkKey);
          s.typed = null;
          setSlotInk(d, s, res.ink);
        };
        place.onclick = () => placeSlot(d, s);
        box.sync = sync;
        sync();
        return box;
      }));
  }

  // ---- pen signatures: strokes in, a picture of the right colour and size out ----
  /** The picture's width: 3x the placed box in points (sharp on screen and in the PDF). */
  const slotPx = (/** @type {DocState} */ d, /** @type {Slot} */ s) => {
    const m = d.marks.find(x => x.slotKey === s.key);
    return pixelWidthForBox(m ? m.width : SIGNATURE_BASE_WIDTH_PT);
  };
  /** Re-draw a stroke signature from its strokes in the current ink and size; updates the placed mark's picture. */
  function redrawSlot(/** @type {DocState} */ d, /** @type {Slot} */ s) {
    if (!s.ink) return;
    s.px = slotPx(d, s);
    s.dataUrl = inkToPngDataUrl(s.ink, ink, s.px);
    const m = d.marks.find(x => x.slotKey === s.key);
    if (m) m.dataUrl = s.dataUrl;
  }
  /** After a mark was moved or resized: re-draw stroke signatures whose size changed enough to need a new picture. */
  function refreshInkMarks(/** @type {DocState} */ d) {
    let any = false;
    for (const s of d.slots) {
      if (!s.ink) continue;
      const need = slotPx(d, s);
      if (need > s.px * 1.15 || need < s.px / 1.5) { redrawSlot(d, s); any = true; }
    }
    if (any && d.view) d.view.refresh();
  }
  /** A new signature picture for a slot: a signature already on the page is replaced in place (same width). */
  function signatureChanged(/** @type {DocState} */ d, /** @type {Slot} */ s) {
    dirty = true;
    const m = d.marks.find(x => x.slotKey === s.key);
    if (m) { m.dataUrl = s.dataUrl; m.height = Math.round((m.width / (s.aspect || 4)) * 10) / 10; if (d.view) d.view.refresh(); }
    if (d.bar) d.bar.sync();
    refreshSlots(d);
  }
  function setSlotInk(/** @type {DocState} */ d, /** @type {Slot} */ s, /** @type {import('./pdfStrokes.js').Ink} */ strokes) {
    s.ink = strokes;
    s.aspect = inkAspect(strokes);
    redrawSlot(d, s);
    signatureChanged(d, s);
  }

  /** @param {DocState} d @param {Slot} s @param {number} pageIndex @param {{x:number,y:number,width:number,height:number}} box */
  function putSignature(d, s, pageIndex, box) {
    d.marks = d.marks.filter(m => m.slotKey !== s.key);
    const id = `sig-${d.kind}-${s.key}`;
    d.marks.push({ id, slotKey: s.key, kind: 'image', pageIndex, x: box.x, y: box.y, width: box.width, height: box.height,
      label: `Signature: ${s.label}`, dataUrl: s.dataUrl });
    if (s.ink) redrawSlot(d, s);
    afterMarksChanged(d);
    if (d.view) { d.view.scrollToPage(pageIndex); d.view.select(id); }
  }
  /** @param {DocState} d @param {Slot} s */
  function placeSlot(d, s) {
    if (!s.dataUrl) return;
    d.armed = s;
    if (d.view) d.view.setArmed(true);
    say(`Click on the page where "${s.label}" signs (Escape cancels).`, 'muted');
  }
  /** @param {DocState} d @param {number} pageIndex @param {{x:number,y:number}} point */
  function placeAtPoint(d, pageIndex, point) {
    const s = d.armed;
    if (!s) return;
    d.armed = null;
    if (d.view) d.view.setArmed(false);
    say('', 'muted');
    putSignature(d, s, pageIndex, fitSignatureToBox(s.aspect, null, point, d.pageSizes[pageIndex]));
  }
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape') return;
    for (const d of Object.values(docs)) if (d.armed) { d.armed = null; if (d.view) d.view.setArmed(false); say('', 'muted'); }
  });

  // ---- loading a Scout ----
  /** @param {string} b64 */
  const toBytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

  /** @param {string} fileId @param {string} name @param {number} seq */
  async function loadVerified(fileId, name, seq) {
    $('appNote').className = 'hint';
    $('appNote').textContent = `Opening ${name}…`;
    const pick = (sc.pdfs || []).find((/** @type {any} */ x) => x.id === fileId);
    const r = await api('fetchScoutFile', { session, recordId: sc.recordId, fileId, ...(pick && pick.place === 'Archive' ? { inArchive: true } : {}) });
    if (seq !== loadSeq) return;
    docs.application.verifiedId = fileId;
    await openApplication(toBytes(r.data), r.name || name, seq);
  }
  /** @param {Uint8Array} bytes @param {string} name @param {number} seq */
  async function openApplication(bytes, name, seq) {
    const d = docs.application;
    const insp = await openPdf(d, bytes);
    if (seq !== loadSeq) return;
    /** @type {string[]} */
    const texts = [];
    for (let p = 1; p <= insp.pdfjsDoc.numPages; p++) {
      const tc = await (await insp.pdfjsDoc.getPage(p)).getTextContent();
      texts.push(tc.items.map((/** @type {any} */ it) => it.str || '').join(' '));
    }
    const r7 = findRequirement7Page(texts);
    const target = r7.index >= 0 ? r7.index : Math.min(1, d.pageSizes.length - 1);
    if (sc.requirement7) d.marks.push(...requirement7DateMarks(sc.requirement7, target, d.pageSizes[target], ink));
    afterMarksChanged(d);
    if (d.view) d.view.scrollToPage(target);
    $('appNote').className = 'hint';
    $('appNote').textContent = `${name}: ` + (r7.how === 'text' ? `Requirement 7 is on page ${target + 1}.`
      : r7.how === 'page2' ? 'Requirement 7 text not found (a scan?): opened at page 2. Scroll to the right page if it is not.'
        : 'Scroll to the page with Requirement 7.') +
      (sc.requirement7 ? ` The date ${sc.requirement7.text} is on the page: drag it onto the form's date boxes, and use the bar above the page to change its spacing and size (zoom in to line it up).` : ' No EBoR date yet: pick it above.');
  }

  function showScoutInfo() {
    const box = $('scoutBox');
    box.hidden = false;
    const district = sc.suggestions.district || [], unit = sc.suggestions.unit || [];
    const names = [...new Set([...district, ...unit, ...data.committee.map((/** @type {any} */ m) => m.name)])];
    $('boardNames').replaceChildren(...names.map(n => el('option', { value: n })));
    emailFor = {};
    for (const p of (sc.suggestions.people || [])) if (!emailFor[p.name.toLowerCase()]) emailFor[p.name.toLowerCase()] = p.email;
    if ($('boardEmails')) $('boardEmails').replaceChildren(...[...new Set(Object.values(emailFor))].map(e => el('option', { value: e })));
    const dateIn = el('input', { type: 'date', value: sc.boardYmd || '' });
    dateIn.onchange = () => { if (dateIn.value && dateIn.value !== sc.boardYmd) void loadScout(dateIn.value); };
    const signed = sc.alreadySigned.application;
    box.replaceChildren(
      el('div', {}, el('b', { textContent: sc.name }), ` · ${sc.unit} · ${sc.stage} · Board of Review `, dateIn, sc.boardTime ? ` at ${sc.boardTime}` : '',
        sc.folderUrl ? el('span', {}, ' · ', el('a', { href: sc.folderUrl, target: '_blank', rel: 'noopener', textContent: 'Scout\'s folder ↗' })) : ''),
      district.length || unit.length ? el('div', { className: 'muted' }, 'Board (suggestions for the signers\' names): ' + [
        district.length ? 'district / council: ' + district.join(', ') : '', unit.length ? 'unit: ' + unit.join(', ') : ''].filter(Boolean).join(' · ')) : '',
      sc.demo ? el('div', { className: 'hint', textContent: 'Demo with a fictional Scout: nothing is sent to Council and no Scout record changes. Save files the signed PDF in the demo folder and drafts a [DEMO] email To you only.' }) : '',
      signed ? el('div', { className: 'warnbox', textContent: 'A signed application is already in the folder: saving again moves the earlier version to Archive.' }) : '',
      replace && sc.earlierSigned ? el('div', { className: 'hint', textContent: `The copy sent earlier (${sc.earlierSigned.name}) moves to Archive as ${sc.earlierSigned.replacedName} when the replacement is filed.` }) : '');
    const probs = sc.problems || [];
    $('problems').hidden = !probs.length;
    $('problems').replaceChildren(...probs.map((/** @type {string} */ t) => el('div', { textContent: t })));
  }
  function fillVerifiedChoices() {
    const sel = $('fVerified');
    sel.replaceChildren(el('option', { value: '', textContent: sc.pdfs.length ? '— choose the Verified Application —' : '— no PDFs in the folder —' }),
      ...sc.pdfs.map((/** @type {any} */ f) => el('option', { value: f.id, textContent: `${f.verified ? '★ ' : ''}${f.name}${f.place === 'Archive' ? ' [Archive]' : ''} (${f.date}, ${sizeText(f.bytes)})` })));
    sel.value = sc.verifiedId || '';
  }

  /** @param {string} [boardYmd] */
  async function loadScout(boardYmd) {
    const seq = ++loadSeq;
    const recordId = $('fScout').value;
    sc = null;
    $('scoutBox').hidden = true; $('problems').hidden = true;
    for (const d of Object.values(docs)) {
      if (d.view) d.view.destroy();
      d.view = null; d.marks = []; d.slots = []; d.slotsBox.replaceChildren(); d.pagesBar.replaceChildren(); d.host.replaceChildren(); d.baseBytes = null; d.verifiedId = '';
    }
    $('appNote').textContent = '';
    if (!signer) renderSignatures(null);
    if (!recordId) return;
    say('Loading…', 'muted');
    try {
      if (signer) { await loadSignerScout(seq, recordId); return; }
      sc = await api('eborPaperworkScout', { session, recordId, ...R, ...(boardYmd ? { boardYmd } : {}) });
      if (seq !== loadSeq) return;
      /** @param {any} s @returns {Slot} */
      const slotOf = s => ({ key: s.key, label: s.label, rep: !!s.rep, name: '', dataUrl: '', aspect: 0, ink: null, px: 0, typed: null });
      docs.application.slots = data.slots.application.map(slotOf);
      showScoutInfo();
      fillVerifiedChoices();
      renderSlots(docs.application);
      dirty = false;
      say('', 'muted');
      if (!sc.demo) api('eborSignatureStatus', { session, recordId: sc.recordId, ...R }).then(st => { if (seq === loadSeq) renderSignatures(st); }).catch(() => { /* panel only */ });
      if (sc.verifiedId) {
        const f = sc.pdfs.find((/** @type {any} */ x) => x.id === sc.verifiedId);
        await loadVerified(sc.verifiedId, f ? f.name : 'Verified Application', seq);
      } else {
        $('appNote').className = 'hint err';
        $('appNote').textContent = replace ? 'No Verified Application in the Scout\'s folder or its Archive: see the note above.'
          : 'No file with "verified" in its name in the Scout\'s folder. Choose it from the list, or from this computer.';
      }
    } catch (e) { fail(e); }
  }

  $('fVerified').addEventListener('change', async () => {
    const id = $('fVerified').value;
    if (!id || !sc) return;
    const f = sc.pdfs.find((/** @type {any} */ x) => x.id === id);
    try { await loadVerified(id, f ? f.name : 'Verified Application', loadSeq); } catch (e) { fail(e); }
  });
  $('fVerifiedLocal').addEventListener('change', async () => {
    const f = $('fVerifiedLocal').files && $('fVerifiedLocal').files[0];
    if (!f || !sc) return;
    try {
      if (f.size > maxMB() * 1048576) throw new Error(`${f.name} is ${sizeText(f.size)}; the limit is ${maxMB()} MB.`);
      docs.application.verifiedId = '';
      $('fVerified').value = '';
      await openApplication(new Uint8Array(await f.arrayBuffer()), f.name, loadSeq);
    } catch (e) { fail(e); }
  });

  /** The replacement's "Why" (optional; goes into the email and the log). */
  const whyText = () => (replace && $('fWhy') ? String($('fWhy').value || '').trim().slice(0, 300) : '');

  // ---- save ----
  /** @returns {string} the first problem, or '' */
  function problemBeforeSave() {
    if (signer) return problemBeforeSignerSave();
    if (!sc) return 'Pick a Scout.';
    if (!sc.boardYmd) return 'Pick the Board of Review date.';
    for (const d of Object.values(docs)) {
      const label = 'the Verified Eagle Application';
      if (!d.baseBytes) return `${label} is not open yet.`;
      for (const s of d.slots) {
        if (s.name.trim().length < 2) return `Type the name of the signer on ${label}: ${s.label}.`;
        if (!s.dataUrl) return `${s.label} (${label}) has not signed yet.`;
        if (!slotPlaced(d, s)) return `Place the signature of ${s.label} on ${label}.`;
      }
      if (!d.slots.some(s => s.rep)) return `${label}: tick "${data.repLabel}" for at least one signer.`;
    }
    return '';
  }
  /** @param {DocState} d */
  async function pdfFileFor(d) {
    const { PDFLib } = await ensurePdfLibs();
    for (const s of d.slots) if (s.ink) redrawSlot(d, s); // sharp at the final placed size
    /** @type {import('./pdfEngine.js').FreeMark[]} */
    const marks = d.marks.map(m => m.kind === 'image'
      ? { id: m.id, kind: 'image', pageIndex: m.pageIndex, x: m.x, y: m.y, width: m.width, height: m.height, png: dataUrlToBytes(m.dataUrl || '') }
      : { id: m.id, kind: 'text', pageIndex: m.pageIndex, x: m.x, y: m.y, width: m.width, height: m.height, text: m.text, ink: m.ink, fontSize: m.fontSize });
    const res = await applyMarksAndFlatten(PDFLib, { pdfBytes: /** @type {Uint8Array} */ (d.baseBytes), marks });
    if (res.pdfBytes.byteLength > maxMB() * 1048576) {
      throw new Error(`The signed application is ${sizeText(res.pdfBytes.byteLength)}, over the ${maxMB()} MB limit.`);
    }
    return new File([res.pdfBytes.slice()], `${d.kind}-signed.pdf`, { type: 'application/pdf' });
  }
  /**
   * Signatures still missing on the application (2026-11-20: an unsigned application reached Council). The in-room
   * Save never sends one: a pop-up that can't be missed on a phone, with the count. -> '' or the message
   */
  function missingSignatures() {
    const d = docs.application;
    if (!d || !d.slots.length) return '';
    const miss = d.slots.filter(s => !s.dataUrl || !slotPlaced(d, s));
    if (!miss.length) return '';
    const n = d.slots.length;
    return `The application has ${n - miss.length} of ${n} signatures. Missing: ${miss.map(s => s.label).join('; ')}.\n\n` +
      'Sign now (each signer: Sign, then tap the page to place it). If a signer is not here, use "Save partial…" to ask them by email.';
  }
  $('saveBtn').addEventListener('click', async () => {
    if (signer) { await saveSigner(); return; }
    const ms = sc && !sc.demo ? missingSignatures() : '';
    if (ms) { say(ms.split('\n')[0], 'err'); alert(ms); return; }
    const p = problemBeforeSave();
    if (p) { say(p, 'err'); alert(p); return; }
    if (!docs.application.marks.some(m => m.kind === 'text') && !confirm('The date is not on Requirement 7 (the date boxes were removed). Save anyway?')) return;
    if (sc.alreadySigned.application && !confirm('Signed paperwork is already in the Scout\'s folder. Replace it? (The earlier files go to Archive.)')) return;
    if (replace && !confirm(`File this as the replacement copy for ${sc.name} and draft the replacement email to Eagle Services (Cc the committee group)?` +
      (sc.earlierSigned ? `\n\nThe copy sent earlier moves to Archive as ${sc.earlierSigned.replacedName}.` : '') + '\n\nThe Scout stays at Eagle Earned.')) return;
    const btn = $('saveBtn');
    btn.disabled = true;
    try {
      say('Checking the signers…', 'muted');
      /** @param {DocState} d */
      const signers = d => d.slots.map(s => ({ name: s.name, rep: s.rep, signed: !!s.dataUrl && slotPlaced(d, s) }));
      const st = await api('eborPaperworkStart', { session, recordId: sc.recordId, boardYmd: sc.boardYmd, ...R, why: whyText(),
        application: signers(docs.application), verifiedId: docs.application.verifiedId || '' });
      say('Flattening the signed pages…', 'muted');
      const fApp = await pdfFileFor(docs.application);
      say(`Uploading the application (${sizeText(fApp.size)})…`, 'muted');
      await api('eborPaperworkUpload', { uploadToken: st.uploadToken, kind: 'application', name: fApp.name, data: await readBase64(fApp) });
      say('Filing, archiving, drafting the email…', 'muted');
      const r = await api('eborPaperworkFinish', { session, uploadToken: st.uploadToken });
      dirty = false;
      try { localStorage.removeItem('ccacHome'); } catch { /* ignore */ }
      if (r.outboxId) {
        try { sessionStorage.setItem('ccacReviewDone', r.message); } catch { /* ignore */ }
        location.href = '/committee/outbox?id=' + encodeURIComponent(r.outboxId);
        return;
      }
      say(r.message, 'ok');
    } catch (e) { fail(e); }
    finally { btn.disabled = false; }
  });
  window.addEventListener('beforeunload', ev => { if (dirty) { ev.preventDefault(); ev.returnValue = ''; } });

  // ---- signing outside the room: committee side (Save partial, Send for signatures, Finish) ----
  /** @returns {string} the first problem, or '' */
  function problemBeforePartial() {
    if (!sc) return 'Pick a Scout.';
    if (sc.demo) return 'The Demo Scout can\'t be saved partly signed (it has no tracking row). Use a staging Scout.';
    if (!sc.boardYmd) return 'Pick the Board of Review date.';
    for (const d of Object.values(docs)) {
      const label = 'the Verified Eagle Application';
      if (!d.baseBytes) return `${label} is not open yet.`;
      for (const s of d.slots) {
        if (!s.dataUrl) continue;
        if (s.name.trim().length < 2) return `Type the name of the signer on ${label}: ${s.label}.`;
        if (!slotPlaced(d, s)) return `Place the signature of ${s.label} on ${label} (or remove it).`;
      }
    }
    return '';
  }
  const partialBtn = $('partialBtn');
  if (partialBtn) partialBtn.addEventListener('click', async () => {
    const p = problemBeforePartial();
    if (p) { say(p, 'err'); return; }
    if (sigStatus && sigStatus.requestId && !confirm('Partly signed paperwork is already in progress for this Scout. Start over with these copies? (Its pending requests are cancelled.)')) return;
    if (!sigStatus || !sigStatus.requestId) {
      const d = docs.application, signedN = d.slots.filter(s => s.dataUrl && slotPlaced(d, s)).length;
      if (!confirm(signedN ? `Save the application with ${signedN} of ${d.slots.length} signatures, then ask the other signer${d.slots.length - signedN > 1 ? 's' : ''} to sign (a link by email, or the copy emailed to them and uploaded here)?`
        : `Nobody has signed yet. Save the application UNSIGNED, then ask the signers to sign by email?`)) return;
    }
    partialBtn.disabled = true;
    try {
      /** @param {DocState} d */
      const signers = d => d.slots.map(s => ({ name: s.name, rep: s.rep, signed: !!s.dataUrl && slotPlaced(d, s) }));
      const st = await api('eborPaperworkStart', { session, recordId: sc.recordId, boardYmd: sc.boardYmd, partial: true, ...R, why: whyText(),
        application: signers(docs.application), verifiedId: docs.application.verifiedId || '' });
      say('Flattening the pages…', 'muted');
      const fApp = await pdfFileFor(docs.application);
      say(`Uploading (${sizeText(fApp.size)})…`, 'muted');
      await api('eborPaperworkUpload', { uploadToken: st.uploadToken, kind: 'application', name: fApp.name, data: await readBase64(fApp) });
      say('Filing…', 'muted');
      const r = await api('eborPaperworkSavePartial', { session, uploadToken: st.uploadToken });
      dirty = false;
      say(r.message, 'ok');
      renderSignatures(r.status);
      $('sigPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) { fail(e); }
    finally { partialBtn.disabled = false; }
  });

  /** @param {string} t @param {string} [c] */
  const sigSay = (t, c) => { const m = $('sigPanelMsg'); if (m) { m.textContent = t; m.className = c || 'muted'; } };
  /**
   * A button that runs an action and re-draws the panel from its answer ({message, status}); null = nothing to do.
   * @param {string} label @param {() => Promise<any> | any} fn @param {boolean} [primary] @param {boolean} [disabled]
   */
  const sigBtn = (label, fn, primary, disabled) => {
    const b = el('button', { type: 'button', textContent: label, className: primary ? 'primary' : '', disabled: !!disabled });
    b.onclick = async () => {
      b.disabled = true;
      try {
        const r = await fn();
        if (r) {
          if ('status' in r) renderSignatures(r.status);   // re-drawn first: the message goes into the new panel
          if (r.message) { if (r.status === null) say(r.message, 'ok'); else sigSay(r.message, 'ok'); }
        }
      } catch (e) { if (isSignedOut(e)) fail(e); else sigSay(e && e.message ? e.message : String(e), 'err'); }
      finally { b.disabled = false; }
    };
    return b;
  };
  /** @param {boolean} [confirmed] @returns {Promise<any>} */
  async function finishPartial(confirmed) {
    const r = await api('eborPaperworkFinishPartial', { session, recordId: sc.recordId, confirm: !!confirmed, ...R });
    if (r.needsConfirm) return confirm(r.warnings.join('\n') + '\n\nFinish anyway?') ? finishPartial(true) : null;
    dirty = false;
    try { localStorage.removeItem('ccacHome'); } catch { /* ignore */ }
    if (r.outboxId) {
      try { sessionStorage.setItem('ccacReviewDone', r.message); } catch { /* ignore */ }
      location.href = '/committee/outbox?id=' + encodeURIComponent(r.outboxId);
      return null;
    }
    return { message: r.message, status: null };
  }
  /** The "Signatures outside the room" panel. @param {any} st */
  function renderSignatures(st) {
    sigStatus = st;
    const box = $('sigPanel');
    if (!box) return;
    if (!st || !st.requestId) { box.hidden = true; box.replaceChildren(); return; }
    box.hidden = false;
    const shown = st.rows.filter((/** @type {any} */ r) => !r.room || r.slots.length);
    const table = el('table', { className: 'admtable' },
      el('thead', {}, el('tr', {}, ...['Signer', 'Email', 'Boxes', 'Status', ''].map(t => el('th', { textContent: t })))),
      el('tbody', {}, ...shown.map((/** @type {any} */ r) => {
        const open = r.status === 'Pending' || r.status === 'Expired';
        const email = open ? el('input', { type: 'email', value: r.email, title: 'Fix a wrong address: the old one loses access and the new one gets the email' })
          : el('span', { textContent: r.room ? '(signed in the room)' : r.email });
        const when = r.status === 'Pending' ? ` (until ${r.expires})` : r.status === 'Signed' && r.signed ? ` ${r.signed}` : r.status === 'Expired' ? ` (${r.expires})` : '';
        const acts = open ? [
          sigBtn('Save email', () => api('eborSignatureEdit', { session, rowId: r.id, email: /** @type {any} */ (email).value })), ' ',
          sigBtn('Resend', () => api('eborSignatureEdit', { session, rowId: r.id, resend: true })), ' ',
          sigBtn('Cancel', () => (confirm(`Cancel the request to ${r.name}?`) ? api('eborSignatureEdit', { session, rowId: r.id, cancel: true }) : null))] : [];
        return el('tr', {}, el('td', { textContent: r.name }), el('td', {}, email), el('td', { textContent: r.slots.join('; ') }),
          el('td', { textContent: r.status + when }), el('td', {}, ...acts));
      })));
    // Boxes nobody signed and nobody is asked for.
    const asked = new Set();
    st.rows.forEach((/** @type {any} */ r) => { if (r.status === 'Pending') (r.keys || []).forEach((/** @type {string} */ k) => asked.add(k)); });
    const free = st.slots.filter((/** @type {any} */ s) => !s.signedBy && !asked.has(s.key));
    /** @type {Array<{ name: any, email: any, rep: any, checks: Array<{ key: string, box: any }> }>} */
    const lines = [];
    const linesBox = el('div');
    const addLine = () => {
      const name = el('input', { type: 'text', placeholder: 'Name', autocomplete: 'off' });
      name.setAttribute('list', 'boardNames');
      const email = el('input', { type: 'email', placeholder: 'email@example.org', autocomplete: 'off' });
      email.setAttribute('list', 'boardEmails');
      name.addEventListener('change', () => { const e = emailFor[name.value.trim().toLowerCase()]; if (e && !email.value) email.value = e; });
      const rep = el('input', { type: 'checkbox' });
      const checks = free.map((/** @type {any} */ s) => ({ key: s.key, box: el('input', { type: 'checkbox' }), label: s.label }));
      lines.push({ name, email, rep, checks });
      linesBox.append(el('div', { className: 'ep-slot' }, el('div', { className: 'file-row' }, name, email),
        el('div', {}, ...checks.map(c => el('label', { className: 'choice', style: 'display:block' }, c.box, ' ' + c.label))),
        el('label', { className: 'choice' }, rep, ' ' + (data.repLabel || 'District Advancement Committee / Council representative'))));
    };
    if (free.length) addLine();
    const send = sigBtn('Send for signatures', async () => {
      const signers = lines.filter(l => l.name.value.trim() || l.email.value.trim() || l.checks.some(c => c.box.checked))
        .map(l => ({ name: l.name.value, email: l.email.value, rep: l.rep.checked, slots: l.checks.filter(c => c.box.checked).map(c => c.key) }));
      if (!signers.length) { sigSay('Fill in a signer first.', 'err'); return null; }
      return api('eborSignatureRequest', { session, recordId: sc.recordId, signers, ...R });
    }, true);
    const more = el('button', { type: 'button', textContent: '+ Another signer' });
    more.onclick = () => addLine();
    const outside = outsideSection(st);
    box.replaceChildren(
      el('h3', { textContent: st.replace ? 'Replacement copy: signatures outside the room' : 'Signatures outside the room' }),
      el('p', { className: 'hint', textContent: (st.summary || 'Nobody has signed yet.') + '. Saving on this page again (Save / Save partial) starts over.' }),
      shown.length ? table : '',
      free.length ? el('div', {}, el('h4', { textContent: 'Ask for signatures' }),
        el('p', { className: 'hint', textContent: 'Each signer gets an email, to them only, with a link to sign in their own browser (nothing to print). Pick the box(es) each one signs. Any address can be typed: a last-minute board member, or a corrected address.' }),
        linesBox, el('div', { className: 'ep-actions' }, more, ' ', send))
        : el('p', { className: 'hint', textContent: st.complete ? 'Every box is signed.' : 'Every empty box has been asked of someone.' }),
      outside,
      el('div', { className: 'ep-actions' }, sigBtn(st.complete ? 'Finish: file the signed paperwork…' : 'Finish (once every box is signed)', () => finishPartial(), st.complete, !st.complete),
        ' ', el('span', { id: 'sigPanelMsg', role: 'status', className: 'muted' })));
  }

  /**
   * A box signed outside the app (2026-12-20): the member downloads the partly signed copy, emails it from their own
   * account, the signer signs it in their own PDF app and emails it back; the member uploads it here. The page checks the
   * page count against the partly signed copy and shows it before saving. Uncommon: the email link (above) is the usual way.
   * @param {any} st @returns {any}
   */
  function outsideSection(st) {
    const open = st.slots.filter((/** @type {any} */ s) => !s.signedBy);
    const file = st.files && st.files.application;
    if (!open.length || !file) return '';
    const dl = el('button', { type: 'button', textContent: 'Download the partly signed copy' });
    dl.onclick = async () => {
      dl.disabled = true;
      try {
        const r = await api('fetchScoutFile', { session, recordId: sc.recordId, fileId: file.id });
        const url = URL.createObjectURL(new Blob([toBytes(r.data)], { type: 'application/pdf' }));
        const a = el('a', { href: url, download: r.name || file.name });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        sigSay('Downloaded ' + (r.name || file.name) + '. Email it to the signer; ask them to sign it in a PDF app (not printed and scanned) and email it back.', 'ok');
      } catch (e) { if (isSignedOut(e)) fail(e); else sigSay(e && e.message ? e.message : String(e), 'err'); }
      finally { dl.disabled = false; }
    };
    const slot = el('select', {}, ...open.map((/** @type {any} */ s) => el('option', { value: s.key, textContent: s.label })));
    const name = el('input', { type: 'text', placeholder: 'Name of the person who signed', autocomplete: 'off' });
    name.setAttribute('list', 'boardNames');
    const rep = el('input', { type: 'checkbox' });
    const pick = el('input', { type: 'file', accept: '.pdf,application/pdf' });
    const go = el('button', { type: 'button', className: 'primary', textContent: 'Check and save the signed copy…' });
    go.onclick = async () => {
      const f = pick.files && pick.files[0];
      if (name.value.trim().length < 2) { sigSay('Type the name of the person who signed.', 'err'); return; }
      if (!f) { sigSay('Choose the signed PDF they emailed back (save it from the email to Downloads first).', 'err'); return; }
      if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') { sigSay('The signed copy must be a PDF.', 'err'); return; }
      if (f.size > maxMB() * 1048576) { sigSay(`${f.name} is ${sizeText(f.size)}; the limit is ${maxMB()} MB.`, 'err'); return; }
      go.disabled = true;
      try {
        sigSay('Checking the file…', 'muted');
        const bytes = new Uint8Array(await f.arrayBuffer());
        const { pdfjsLib } = await ensurePdfLibs();
        const base = await api('fetchScoutFile', { session, recordId: sc.recordId, fileId: file.id });
        const [mine, theirs] = await Promise.all([inspectPdfWithPdfJs(pdfjsLib, bytes), inspectPdfWithPdfJs(pdfjsLib, toBytes(base.data))]);
        const n = mine.pdfjsDoc.numPages, want = theirs.pdfjsDoc.numPages;
        if (n !== want) throw new Error(`${f.name} has ${n} page${n === 1 ? '' : 's'}; the partly signed copy has ${want}. Is it the right file?`);
        // Show it before it is saved (the whole page, where the application is shown).
        await openPdf(docs.application, bytes);
        $('appNote').className = 'hint';
        $('appNote').textContent = `Showing ${f.name}, the copy signed outside the app. Check the signature is on the right line and the page is clean.`;
        $('panelApplication').scrollIntoView({ behavior: 'smooth', block: 'start' });
        const label = /** @type {any} */ (slot).selectedOptions[0].textContent;
        if (!confirm(`Save ${f.name} as signed by ${name.value.trim()} (${label})?\n\nOnly if it was signed electronically on the copy you sent: a printed and rescanned copy is what we are replacing.`)) { sigSay('Not saved.', 'muted'); return; }
        sigSay('Uploading…', 'muted');
        const t = await api('eborOutsideStart', { session, recordId: sc.recordId, slot: slot.value, name: name.value, rep: rep.checked, ...R });
        await api('eborPaperworkUpload', { uploadToken: t.uploadToken, kind: 'application', name: f.name, data: await readBase64(f) });
        sigSay('Saving…', 'muted');
        const r = await api('eborOutsideFinish', { session, uploadToken: t.uploadToken });
        dirty = false;
        if (r.outboxId) {
          try { sessionStorage.setItem('ccacReviewDone', r.message); } catch { /* ignore */ }
          location.href = '/committee/outbox?id=' + encodeURIComponent(r.outboxId);
          return;
        }
        if (r.status) { renderSignatures(r.status); sigSay(r.message, 'ok'); } else say(r.message, 'ok');
      } catch (e) { if (isSignedOut(e)) fail(e); else sigSay(e && e.message ? e.message : String(e), 'err'); }
      finally { go.disabled = false; }
    };
    return el('div', {}, el('h4', { textContent: 'Signed outside the app (emailed copy)' }),
      el('p', { className: 'hint', textContent: 'Only if the signer can\'t use the email link: download the partly signed copy, email it from your own account, ' +
        'ask them to sign it in a PDF app (not print and scan) and email it back. Save their PDF to your Downloads, then upload it here.' }),
      el('div', { className: 'ep-actions' }, dl),
      el('div', { className: 'ep-slot' }, el('div', { className: 'file-row' }, slot, name),
        el('label', { className: 'choice' }, rep, ' ' + (data.repLabel || 'District Advancement Committee / Council representative')),
        el('div', { className: 'file-row' }, pick), el('div', { className: 'ep-actions' }, go)));
  }

  // ---- signing outside the room: the signer's page (/sign) ----
  /** @param {number} seq @param {string} recordId */
  async function loadSignerScout(seq, recordId) {
    sc = await api('signerDocs', { session, recordId });
    if (seq !== loadSeq) return;
    /** @param {'application'} kind @param {string} key */
    const label = (kind, key) => ((sc.labels[kind] || []).find((/** @type {any} */ x) => x.key === key) || { label: key }).label;
    for (const kind of /** @type {Array<'application'>} */ (['application'])) {
      docs[kind].slots = sc.slots[kind].map((/** @type {string} */ key) => ({ key, label: label(kind, key), rep: !!sc.rep, name: sc.name,
        dataUrl: '', aspect: 0, ink: null, px: 0, typed: null }));
    }
    const box = $('scoutBox');
    box.hidden = false;
    $('boardNames').replaceChildren(el('option', { value: sc.name }));
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(sc.boardYmd || '');
    box.replaceChildren(el('div', {}, el('b', { textContent: sc.scout }), ` · ${sc.unit}` + (m ? ` · Board of Review ${+m[2]}/${+m[3]}/${m[1]}` : '')),
      sc.replace ? el('div', { className: 'hint', textContent: 'A clean replacement copy: the copy sent to Council earlier came out hard to read. Please sign again here.' }) : '',
      sc.signedBy.length ? el('div', { className: 'muted', textContent: 'Already signed: ' + sc.signedBy.map((/** @type {any} */ x) => `${x.name} (${x.label})`).join('; ') }) : '');
    renderSlots(docs.application);
    dirty = false;
    say('', 'muted');
    await openSignerDocs(seq);
  }
  /** Open the current Partial copies; `base` (what was opened) goes with the save. @param {number} seq */
  async function openSignerDocs(seq) {
    for (const kind of /** @type {Array<'application'>} */ (['application'])) {
      const d = docs[kind], note = $('appNote');
      note.className = 'hint'; note.textContent = 'Opening…';
      const r = await api('signerFetch', { session, recordId: sc.recordId, kind });
      if (seq !== loadSeq) return;
      sc.files[kind] = { id: r.id, modified: r.modified };
      await openPdf(d, toBytes(r.data));
      note.textContent = d.slots.length ? 'Sign, then place your signature on its line (drag to adjust; zoom in to line it up).' : 'Nothing for you to sign on this document: shown for reference.';
    }
  }
  /** @returns {string} */
  function problemBeforeSignerSave() {
    if (!sc) return 'Pick the Scout.';
    for (const d of Object.values(docs)) {
      if (!d.slots.length) continue;
      const label = 'the Eagle Application';
      if (!d.baseBytes) return 'The application is not open yet.';
      for (const s of d.slots) {
        if (s.name.trim().length < 2) return `Type your name (${s.label}).`;
        if (!s.dataUrl) return `Sign first: ${s.label} on ${label}.`;
        if (!slotPlaced(d, s)) return `Place your signature (${s.label}) on ${label}.`;
      }
    }
    return '';
  }
  /** After "someone else saved": the newest copies, with this signer's placed signatures put back. */
  async function reloadKeepingSignatures() {
    const keep = docs.application.marks.slice();
    await openSignerDocs(loadSeq);
    docs.application.marks = keep; afterMarksChanged(docs.application);
  }
  async function saveSigner() {
    const p = problemBeforeSave();
    if (p) { say(p, 'err'); return; }
    const btn = $('saveBtn');
    btn.disabled = true;
    try {
      say('Starting…', 'muted');
      const first = docs.application.slots[0];
      const st = await api('signerStart', { session, recordId: sc.recordId, base: { application: sc.files.application }, name: first ? first.name : sc.name });
      for (const kind of st.kinds) {
        say('Preparing the Eagle Application…', 'muted');
        const f = await pdfFileFor(docs[/** @type {'application'} */ (kind)]);
        say(`Uploading (${sizeText(f.size)})…`, 'muted');
        await api('signerUpload', { uploadToken: st.uploadToken, kind, name: f.name, data: await readBase64(f) });
      }
      say('Saving…', 'muted');
      const r = await api('signerFinish', { session, uploadToken: st.uploadToken });
      dirty = false;
      say(r.message, 'ok');
      btn.hidden = true;
    } catch (e) {
      if (/Someone else saved/.test(String(e && /** @type {any} */ (e).message))) {
        say(/** @type {any} */ (e).message, 'err');
        try { await reloadKeepingSignatures(); say('Reloaded with the newest copies; your signature is still placed. Check it, then save again.', 'muted'); }
        catch (e2) { fail(e2); }
      } else fail(e);
    } finally { btn.disabled = false; }
  }

  // ---- start ----
  async function startSigner() {
    const r = await api('signerChoices', { session });
    data = { repLabel: '', committee: [], maxUploadMB: 20, items: r.items };
    meLine.textContent = 'Signed in as ' + r.email;
    if (!r.items.length) {
      $('msg').hidden = false; $('msg').className = 'muted';
      $('msg').textContent = 'Nothing is waiting for your signature right now (it may have been signed, cancelled or expired).';
      return;
    }
    $('fScout').replaceChildren(...r.items.map((/** @type {any} */ x) => el('option', { value: x.recordId, textContent: `${x.scout} (${x.unit}) · ${x.boxes.join('; ')}` })));
    const want = new URLSearchParams(location.search).get('r');
    if (want && r.items.some((/** @type {any} */ x) => x.recordId === want)) $('fScout').value = want;
    $('fScout').addEventListener('change', () => { void loadScout(); });
    buildInkRow($('inkRow'));
    $('app').hidden = false; $('msg').hidden = true;
    await loadScout();
  }

  async function start() {
    if (signer) { await startSigner(); return; }
    data = await api('eborPaperworkChoices', { session, ...R });
    meLine.textContent = meText(data.me, data.testMode);
    if (replace) {
      for (const x of document.querySelectorAll('[data-page-mode="normal"]')) /** @type {HTMLElement} */ (x).hidden = true;
      for (const x of document.querySelectorAll('[data-page-mode="replace"]')) /** @type {HTMLElement} */ (x).hidden = false;
      $('saveBtn').textContent = 'Save and draft the replacement email…';
      $('saveBtn').title = 'Files the replacement copy and opens the replacement email to Eagle Services in the Outbox';
    }
    /** @param {string} ymd */
    const nice = ymd => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || ''); return m ? `${+m[2]}/${+m[3]}/${m[1]}` : ''; };
    $('fScout').replaceChildren(el('option', { value: '', textContent: data.scouts.length ? '— Pick a Scout —'
      : replace ? '— No Eagle Earned Scouts waiting on Council —' : '— No Scouts at EBoR Booked or Paused —' }),
      ...data.scouts.map((/** @type {any} */ s) => el('option', { value: s.recordId, textContent: s.label || `${s.name} (${s.unit}) · ${s.stage}${s.boardYmd ? ' · board ' + nice(s.boardYmd) + (s.boardTime ? ' ' + s.boardTime : '') : ' · no board on the schedule'}` })));
    const want = new URLSearchParams(location.search).get('r');
    $('fScout').value = (want && data.scouts.some((/** @type {any} */ s) => s.recordId === want)) ? want : (data.selected || '');
    const syncDemoLink = () => { $('demoReset').hidden = $('fScout').value !== 'DEMO'; };
    $('fScout').addEventListener('change', () => { syncDemoLink(); void loadScout(); });
    $('demoReset').addEventListener('click', async ev => {
      ev.preventDefault();
      if (!confirm('Reset the demo? The demo\'s signed files move to its Archive so it starts from scratch.')) return;
      try { const r = await api('eborPaperworkDemoReset', { session }); dirty = false; await loadScout(); say(r.message, 'ok'); } catch (e) { fail(e); }
    });
    syncDemoLink();
    buildInkRow($('inkRow'));
    $('app').hidden = false; $('msg').hidden = true;
    await loadScout();
  }

  if (!session) needSignIn($('msg'));
  else start().catch(e => { if (isSignedOut(e)) needSignIn($('msg'), e.message); else { $('msg').textContent = e.message; $('msg').className = 'err'; } });
}
