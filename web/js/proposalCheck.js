// @ts-check
/**
 * Submission check, browser half (Jim W., 2026-12-06): read what a Scout's Proposal PDF holds, so the committee's
 * Intake Check starts from a list instead of a blank page. The rules (what is required, what only needs a look)
 * live on the server in apps-script/src/lib/proposalCheck.js; this file only reads the PDF.
 *
 * Why here: the official workbooks are AESV3-encrypted, which Apps Script can't open; pdf.js (already used for the
 * Workshop) reads them. Nothing is shown to the Scout (committee only, Jim W., 2026-12-06), and a failure here never
 * stops an upload: the server treats a missing or broken extract as "check by hand".
 *
 * extractProposal(pdfjsLib, bytes) -> ProposalExtract (plain JSON, a few KB):
 *   edition       '2026' | '2023a' | 'unknown' (pdfPlan.js analyzeWorkbookPages)
 *   pages         page count
 *   widgets       form fields seen on the Proposal pages (0 = flattened or scanned)
 *   textChars     characters of real text on the Proposal pages (≈0 = a scan: page images only)
 *   fields        { field name: value } for the non-empty fields on the Proposal pages (up to the approval page), under
 *                 the 2026 workbook's own names even when an editor renamed them (fieldName2026)
 *   signatures    { signature field name: { marked, page } }: is there ink, a typed name, an image or a digital
 *                 signature inside the box? (pen strokes, Fill & Sign, a pasted image and a typed name all count)
 *
 * markBoxes / boxHasMark are pure and tested with made-up geometry; extractProposal is tested on the real blank
 * 2026 workbook when it is present locally (workbooks/, gitignored).
 */
import { analyzeWorkbookPages } from './pdfPlan.js';
import { LAYOUT_2026 } from './workbookLayout2026.js';

/** @typedef {[number, number, number, number]} Box  x1, y1, x2, y2 in PDF user space */
/**
 * @typedef {Object} ProposalExtract
 * @property {number} v
 * @property {string} edition
 * @property {number} pages
 * @property {number} proposalPages
 * @property {number} widgets
 * @property {number} textChars
 * @property {Record<string, string>} fields
 * @property {Record<string, { marked: boolean, page: number, flattened?: boolean }>} signatures
 * @property {string} [error]
 */

export const EXTRACT_VERSION = 2;   // 2 (2026-12-29): renamed fields found by their place (fieldName2026)
/** Pages read at most: the Proposal is the first 11 pages of the 2026 workbook, 15 of the 2023a one. */
const MAX_PAGES = 16;
/** A field value longer than this is cut: enough to tell "something written" from a stray character. */
const MAX_VALUE = 200;
/**
 * The four Proposal signature boxes of the 2026 workbook (page 11, PDF points), used when the page has been flattened
 * (printed to PDF, Fill & Sign "flatten"): the form fields are gone but the ink is still in the same place.
 */
export const BOXES_2026 = {
  "Candidate's Promise Signature": [100, 498, 299, 522],
  'Scoutmaster’s Approval Signature': [98, 349, 208, 372],
  'Unit Committee Approval Signature': [346, 349, 461, 372],
  'Beneficiary Approval Signature': [98, 130, 208, 152]
};

const NAMES_2026 = new Set(LAYOUT_2026.map(r => r[1]));
/**
 * The 2026 workbook's own name for a form field. A PDF editor may have renamed it when saving (DocHub: number names,
 * "?" for ’; Jim W., 2026-12-29), but it is still in the same place: a name the blank workbook doesn't have is looked
 * up by page and position (within 2 points). Anything else keeps its name.
 * @param {number} pageNumber 1-based
 * @param {string} name
 * @param {number[]} rect
 */
export function fieldName2026(pageNumber, name, rect) {
  if (NAMES_2026.has(name) || !Array.isArray(rect) || rect.length !== 4) return name;
  const box = normBox(rect);
  const hit = LAYOUT_2026.find(r => r[0] === pageNumber && [r[2], r[3], r[4], r[5]].every((v, k) => Math.abs(v - box[k]) <= 2));
  return hit ? hit[1] : name;
}

/** 2×3 matrix product, PDF order (m applied after n). */
export function mul(m, n) {
  return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
}

/** Bounding box of the rectangle (x1, y1)–(x2, y2) after matrix m. */
export function boxThrough(m, x1, y1, x2, y2) {
  const pts = [[x1, y1], [x2, y1], [x1, y2], [x2, y2]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return /** @type {Box} */ ([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
}

const normBox = (/** @type {number[]} */ r) => /** @type {Box} */ ([Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])]);

/**
 * Something drawn inside a signature box? A mark counts when it overlaps the box shrunk by 2 pt (the box's own border
 * and the table rules around it don't), and it is not a ruling line (thinner than 1.2 pt one way) or a background
 * that covers the whole box.
 * @param {Box} box
 * @param {{ kind: string, box: Box }[]} marks
 */
export function boxHasMark(box, marks) {
  const [bx1, by1, bx2, by2] = [box[0] + 2, box[1] + 2, box[2] - 2, box[3] - 2];
  return marks.some(({ kind, box: m }) => {
    if (m[2] <= bx1 || m[0] >= bx2 || m[3] <= by1 || m[1] >= by2) return false;     // no overlap
    if (kind === 'text' || kind === 'annot' || kind === 'image') {
      return !(kind === 'image' && m[0] <= box[0] && m[1] <= box[1] && m[2] >= box[2] && m[3] >= box[3] && (m[2] - m[0]) * (m[3] - m[1]) > 4 * (box[2] - box[0]) * (box[3] - box[1]));
    }
    const w = m[2] - m[0], h = m[3] - m[1];
    if (w < 1.2 || h < 1.2) return false;                                          // a ruling line
    // A background or frame: covers the box to within 2 points (DocHub draws one in every empty signature box, just
    // inside its edges; Jim W., 2026-12-29).
    if (m[0] <= box[0] + 2 && m[1] <= box[1] + 2 && m[2] >= box[2] - 2 && m[3] >= box[3] - 2) return false;
    return true;
  });
}

/**
 * Marks on one page from pdf.js's operator list: painted paths (fill or stroke, not clips), images, and every
 * annotation that is not an empty form field. Text is added by the caller from getTextContent.
 * @param {any} OPS        pdfjsLib.OPS
 * @param {{ fnArray: number[], argsArray: any[] }} ol
 */
export function markBoxes(OPS, ol) {
  /** @type {{ kind: string, box: Box }[]} */
  const out = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  /** @type {number[][]} */
  const stack = [];
  /** @type {Box | null} */
  let pending = null;                         // a path waiting for its paint op
  const PAINT = new Set([OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke,
    OPS.closeFillStroke, OPS.closeEOFillStroke].filter(x => x !== undefined));
  const IMAGE = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject,
    OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectRepeat, OPS.paintSolidColorImageMask,
    OPS.paintInlineImageXObjectGroup, OPS.paintImageMaskXObjectGroup].filter(x => x !== undefined));
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], a = ol.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() || ctm;
    else if (fn === OPS.transform) ctm = mul(ctm, a);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(ctm); if (Array.isArray(a && a[0])) ctm = mul(ctm, a[0]); }
    else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() || ctm;
    else if (fn === OPS.beginAnnotation) {
      // [id, rect, transform, matrix, ...]: the appearance is drawn in the rect; content inside is judged as marks.
      stack.push(ctm);
      const rect = a && a[1], tr = a && a[2], mat = a && a[3];
      if (Array.isArray(rect) && Array.isArray(tr)) {
        // pdf.js maps the appearance's bbox onto rect with `transform`, then applies `matrix`.
        ctm = mul(ctm, tr);
        if (Array.isArray(mat)) ctm = mul(ctm, mat);
      }
    } else if (fn === OPS.endAnnotation) ctm = stack.pop() || ctm;
    else if (fn === OPS.constructPath) {
      const mm = a && a[2];
      pending = mm && mm.length >= 4 && isFinite(mm[0]) ? boxThrough(ctm, mm[0], mm[2], mm[1], mm[3]) : null;
    } else if (PAINT.has(fn)) { if (pending) out.push({ kind: 'path', box: pending }); pending = null; }
    else if (fn === OPS.endPath || fn === OPS.clip || fn === OPS.eoClip) { if (fn === OPS.endPath) pending = null; }
    else if (IMAGE.has(fn)) out.push({ kind: 'image', box: boxThrough(ctm, 0, 0, 1, 1) });
  }
  return out;
}

/** Does the page show exactly this view box, unrotated (so the 2026 coordinates apply)? */
function sameView(page, vb) {
  const v = page.view || [];
  return !(page.rotate % 360) && v.length === 4 && v.every((x, k) => Math.abs(x - vb[k]) < 1);
}

/**
 * Read a Proposal PDF. Never throws: a problem comes back as { error } so the server can say "check by hand".
 * @param {any} pdfjsLib
 * @param {Uint8Array} bytes
 * @returns {Promise<ProposalExtract>}
 */
export async function extractProposal(pdfjsLib, bytes) {
  /** @type {ProposalExtract} */
  const out = { v: EXTRACT_VERSION, edition: 'unknown', pages: 0, proposalPages: 0, widgets: 0, textChars: 0, fields: {}, signatures: {} };
  let doc = null;
  try {
    const copy = new Uint8Array(bytes.byteLength); copy.set(bytes);
    doc = await pdfjsLib.getDocument({ data: copy, verbosity: 0 }).promise;
    out.pages = doc.numPages;
    const n = Math.min(doc.numPages, MAX_PAGES);
    /** @type {any[]} */
    const pages = [];
    for (let p = 1; p <= n; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const annots = await page.getAnnotations();
      const text = tc.items.map((/** @type {any} */ it) => it.str || '').join(' ').replace(/\s+/g, ' ').trim();
      const fields = annots.filter((/** @type {any} */ x) => x.subtype === 'Widget' && x.fieldName).map((/** @type {any} */ x) => String(x.fieldName));
      pages.push({ page, tc, annots, text, fields });
    }
    const analysis = analyzeWorkbookPages(pages.map((x, i) => ({ pageIndex: i, text: x.text, fields: x.fields, fieldValues: {} })));
    out.edition = analysis.edition;
    // The Proposal pages: up to the approval page, or up to the first Plan / Report page, or all we read.
    const last = analysis.approvalPageIndices.length ? Math.max(...analysis.approvalPageIndices)
      : Math.min(pages.length, analysis.firstNotOursPageIndex) - 1;
    out.proposalPages = last + 1;
    for (let i = 0; i <= last && i < pages.length; i++) {
      const { page, tc, annots, text } = pages[i];
      out.textChars += text.replace(/\s/g, '').length;
      /** @type {any[]} */
      const sigs = [];
      for (const a of annots) {
        if (a.subtype !== 'Widget' || !a.fieldName) continue;
        out.widgets++;
        const name = out.edition === '2026' ? fieldName2026(i + 1, String(a.fieldName), a.rect) : String(a.fieldName);
        if (a.fieldType === 'Sig') { sigs.push({ fieldName: name, rect: a.rect }); continue; }
        let v = '';
        if (a.fieldType === 'Btn') {
          if (a.checkBox || a.radioButton) {
            const on = a.fieldValue != null && String(a.fieldValue) !== 'Off' && (a.radioButton ? String(a.fieldValue) === String(a.buttonValue) : true);
            if (on) v = String(a.radioButton ? a.buttonValue : a.exportValue || a.fieldValue);
            else if (a.radioButton && out.fields[name]) continue;               // keep the option already found
          }
        } else if (a.fieldValue != null) v = Array.isArray(a.fieldValue) ? a.fieldValue.join(', ') : String(a.fieldValue);
        v = v.trim().slice(0, MAX_VALUE);
        if (v && !out.fields[name]) out.fields[name] = v;
      }
      const flatApproval = !sigs.length && out.edition === '2026' && analysis.approvalPageIndices.includes(i) && sameView(page, [0, 0, 612, 792]);
      if (flatApproval) for (const [name, rect] of Object.entries(BOXES_2026)) sigs.push({ fieldName: name, rect, known: true });
      if (!sigs.length) continue;
      const ol = await page.getOperatorList();
      const marks = markBoxes(pdfjsLib.OPS, ol);
      for (const it of tc.items) {
        if (!it.str || !it.str.trim() || !it.transform) continue;
        const [, , , d, e, f] = it.transform;
        const h = Math.abs(d) || it.height || 8;
        marks.push({ kind: 'text', box: [e, f, e + (it.width || 0), f + h] });
      }
      for (const a of annots) {
        if (a.subtype === 'Widget' || a.subtype === 'Link' || a.subtype === 'Popup' || !Array.isArray(a.rect)) continue;
        marks.push({ kind: 'annot', box: normBox(a.rect) });                    // Ink, Stamp, FreeText, Square…
      }
      for (const s of sigs) {
        const box = normBox(s.rect);
        // A digital signature: pdf.js keeps the widget only when it is signed (or always, depending on version):
        // its appearance ops are already among the marks, so an empty field adds nothing.
        const marked = boxHasMark(box, marks);
        const name = String(s.fieldName);
        if (!out.signatures[name] || marked) out.signatures[name] = s.known ? { marked, page: i + 1, flattened: true } : { marked, page: i + 1 };
      }
    }
  } catch (e) {
    out.error = String((e && /** @type {any} */ (e).message) || e).slice(0, 200);
  } finally {
    try { if (doc) await doc.destroy(); } catch (e) { /* ignore */ }
  }
  return out;
}

/**
 * The upload pages' wrapper: read a File, give up after `ms` (a slow phone must not hold the upload), and return a
 * JSON string for the `check` request field, or '' when there is nothing to send.
 * @param {File} file
 * @param {() => Promise<{ pdfjsLib: any }>} ensureLibs
 * @param {number} [ms]
 */
export async function proposalCheckJson(file, ensureLibs, ms = 20000) {
  if (!file || !/\.pdf$/i.test(file.name || '')) return '';
  const work = (async () => {
    const { pdfjsLib } = await ensureLibs();
    const bytes = new Uint8Array(await file.arrayBuffer());
    return extractProposal(pdfjsLib, bytes);
  })();
  const timeout = new Promise(resolve => setTimeout(() => resolve({ v: EXTRACT_VERSION, error: 'timed out' }), ms));
  try { return JSON.stringify(await Promise.race([work, timeout])); }
  catch (e) { return JSON.stringify({ v: EXTRACT_VERSION, error: String((e && /** @type {any} */ (e).message) || e).slice(0, 200) }); }
}
