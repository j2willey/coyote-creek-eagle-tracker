// @ts-check
/**
 * Pure rules for shrinking an oversized PDF (Jim W., 2026-11-30): a Scout's Proposal or workbook with full-size phone
 * photos stored uncompressed (one 96 MB workbook had seven 2250×3000 photos at 11–16 MB each).
 *
 * What gets shrunk: only photo-like images (8 bits per channel, gray or RGB) that are drawn on a page at more than
 * SHRINK_DPI × 1.15 dots per inch. They are resampled to SHRINK_DPI at the size they are drawn and saved as JPEG, in
 * the same object, so every page that uses them shows them at the same place and size. Images already at print
 * resolution are left as they are, even when stored losslessly: a scanned signature page stays byte-identical.
 *
 * What is never touched (skipReason): images with transparency (/SMask, /Mask) or used as a mask (signatures, stamps,
 * logos: re-encoding those is what turns them black), 1-bit and fax / JBIG2 scans, indexed or spot colour, CMYK,
 * /Decode arrays, small images, and images not drawn by any page's content (annotation appearances, e.g. a signature
 * stamp, are left alone that way). Text, form fields and vector drawings are not changed.
 *
 * Used by pdfShrink.js (the pdf-lib adapter) in the Scout's browser at upload and from the dashboard;
 * tools/shrink_pdf.py does the same on a computer.
 */

export const SHRINK_DPI = 200;
export const SHRINK_QUALITY = 0.8;
/** Images whose stored bytes are below this are left alone. */
export const SHRINK_MIN_BYTES = 200 * 1024;
/** Keep a re-encoded image only when it is at most this fraction of the old bytes. */
export const SHRINK_KEEP_RATIO = 0.8;

/** @typedef {[number, number, number, number, number, number]} Matrix */
/** @typedef {{ kind: 'image', key: string } | { kind: 'form', key: string, content: Uint8Array | string, matrix?: number[], resolve: Resolver }} XObj */
/** @typedef {(name: string) => XObj | null} Resolver */
/** @typedef {{ w: number, h: number, pages: Set<number> }} Drawn */

export const IDENTITY = /** @type {Matrix} */ ([1, 0, 0, 1, 0, 0]);

/** m × n (PDF row-vector convention: the new CTM after `m cm` is m × CTM). */
export function mul(m, n) {
  return /** @type {Matrix} */ ([
    m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]
  ]);
}

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37]);   // ( ) < > [ ] { } / %

/**
 * Tokenize a content stream into operators with their operands (numbers and names only; strings, arrays and dicts
 * become null operands). Inline images (BI … ID … EI) are skipped.
 * @param {Uint8Array | string} content
 * @returns {Generator<{ op: string, args: (number | string | null)[] }>}
 */
export function* contentOps(content) {
  const b = typeof content === 'string' ? Uint8Array.from(content, c => c.charCodeAt(0) & 255) : content;
  const n = b.length;
  let i = 0;
  /** @type {(number | string | null)[]} */
  let args = [];
  const word = () => { const s = i; while (i < n && !WS.has(b[i]) && !DELIM.has(b[i])) i++; return String.fromCharCode(...b.subarray(s, i)); };
  while (i < n) {
    const c = b[i];
    if (WS.has(c)) { i++; continue; }
    if (c === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; continue; }            // % comment
    if (c === 40) {                                                                            // ( string )
      let depth = 0;
      for (; i < n; i++) {
        if (b[i] === 92) { i++; continue; }
        if (b[i] === 40) depth++;
        else if (b[i] === 41 && --depth === 0) { i++; break; }
      }
      args.push(null); continue;
    }
    if (c === 60 && b[i + 1] === 60) { i += 2; continue; }                                    // <<
    if (c === 62 && b[i + 1] === 62) { i += 2; continue; }                                    // >>
    if (c === 60) { while (i < n && b[i] !== 62) i++; i++; args.push(null); continue; }      // <hex>
    if (c === 91 || c === 93 || c === 123 || c === 125 || c === 41 || c === 62) { i++; continue; }
    if (c === 47) {                                                                            // /Name
      i++;
      const raw = word();
      args.push(raw.replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
      continue;
    }
    const w = word();
    if (!w) { i++; continue; }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) { args.push(Number(w)); continue; }
    if (w === 'ID') {                                                                          // inline image data
      i++;
      while (i < n && !(WS.has(b[i - 1]) && b[i] === 69 && b[i + 1] === 73 && (i + 2 >= n || WS.has(b[i + 2])))) i++;
      i += 2; args = []; continue;
    }
    yield { op: w, args };
    args = [];
  }
}

/**
 * Walk a page's content (and Form XObjects it draws) and record, per image, the largest size it is drawn at, in points.
 * @param {Uint8Array | string} content
 * @param {Resolver} resolve  XObject name (without the slash) -> what it is
 * @param {number} page  page index recorded in `pages`
 * @param {Map<string, Drawn>} [out]
 * @param {Matrix} [ctm]
 * @param {number} [depth]
 * @returns {Map<string, Drawn>}
 */
export function drawnImages(content, resolve, page, out = new Map(), ctm = IDENTITY, depth = 0) {
  if (depth > 8) return out;
  /** @type {Matrix[]} */
  const stack = [];
  let m = ctm;
  for (const { op, args } of contentOps(content)) {
    if (op === 'q') stack.push(m);
    else if (op === 'Q') m = stack.pop() || ctm;
    else if (op === 'cm' && args.length >= 6 && args.slice(-6).every(a => typeof a === 'number')) {
      m = mul(/** @type {Matrix} */ (args.slice(-6)), m);
    } else if (op === 'Do' && typeof args[args.length - 1] === 'string') {
      const x = resolve(/** @type {string} */ (args[args.length - 1]));
      if (!x) continue;
      if (x.kind === 'image') {
        const w = Math.hypot(m[0], m[1]), h = Math.hypot(m[2], m[3]);
        const d = out.get(x.key) || { w: 0, h: 0, pages: new Set() };
        d.w = Math.max(d.w, w); d.h = Math.max(d.h, h); d.pages.add(page);
        out.set(x.key, d);
      } else if (x.kind === 'form') {
        const fm = x.matrix && x.matrix.length === 6 ? /** @type {Matrix} */ (x.matrix) : IDENTITY;
        drawnImages(x.content, x.resolve, page, out, mul(fm, m), depth + 1);
      }
    }
  }
  return out;
}

/**
 * @typedef {Object} ImageInfo
 * @property {number} width
 * @property {number} height
 * @property {number} bytes        stored (encoded) size
 * @property {number} bpc          BitsPerComponent (0 if missing)
 * @property {string[]} filters    e.g. ['FlateDecode'] or ['DCTDecode']
 * @property {string} colorSpace   'DeviceRGB' | 'DeviceGray' | 'DeviceCMYK' | 'ICCBased' | 'Indexed' | …
 * @property {number} components   1, 3 or 4 (from the colour space)
 * @property {boolean} [imageMask]
 * @property {boolean} [hasSMask]
 * @property {boolean} [hasMask]
 * @property {boolean} [usedAsMask] another image's /SMask or /Mask
 * @property {boolean} [hasDecode]
 * @property {number} [predictor]  DecodeParms /Predictor (1 if none)
 * @property {number} [colors]     DecodeParms /Colors
 */

/** '' when the image may be re-encoded, else why not. @param {ImageInfo} x @param {number} [minBytes] */
export function skipReason(x, minBytes = SHRINK_MIN_BYTES) {
  if (x.imageMask) return 'stencil mask';
  if (x.usedAsMask) return 'mask of another image';
  if (x.hasSMask || x.hasMask) return 'transparency';
  if (x.bytes < minBytes) return 'small';
  if (x.bpc !== 8) return 'not 8-bit';
  if (x.hasDecode) return 'decode array';
  const f = x.filters;
  if (f.length !== 1 || (f[0] !== 'FlateDecode' && f[0] !== 'DCTDecode')) return 'other encoding';
  if (!['DeviceRGB', 'DeviceGray', 'ICCBased', 'CalRGB', 'CalGray'].includes(x.colorSpace)) return 'colour space';
  if (x.components !== 1 && x.components !== 3) return 'colour space';
  if (f[0] === 'FlateDecode' && (x.predictor || 1) > 1 && (x.predictor || 1) < 10) return 'predictor';
  if (!(x.width > 0 && x.height > 0)) return 'no size';
  return '';
}

/**
 * Decide what to do with one image.
 * @param {ImageInfo} x
 * @param {{ w: number, h: number } | undefined} drawn  largest drawn size in points (undefined: not drawn on a page)
 * @param {{ dpi?: number, minBytes?: number }} [opts]
 * @returns {{ action: 'skip', reason: string } | { action: 'resample', width: number, height: number, dpi: number }}
 */
export function planImage(x, drawn, opts = {}) {
  const dpi = opts.dpi || SHRINK_DPI;
  const why = skipReason(x, opts.minBytes ?? SHRINK_MIN_BYTES);
  if (why) return { action: 'skip', reason: why };
  if (!drawn || !(drawn.w > 0.5 && drawn.h > 0.5)) return { action: 'skip', reason: 'not drawn on a page' };
  const eff = Math.round(Math.max(x.width / (drawn.w / 72), x.height / (drawn.h / 72)));
  if (eff > dpi * 1.15) {
    const s = dpi / eff;
    return { action: 'resample', width: Math.max(1, Math.round(x.width * s)), height: Math.max(1, Math.round(x.height * s)), dpi: eff };
  }
  return { action: 'skip', reason: 'already at print size' };
}

/**
 * Undo PNG predictors (DecodeParms /Predictor 10–15) on 8-bit rows: each row is one filter-type byte + the pixels.
 * @param {Uint8Array} data  @param {number} width  @param {number} colors  bytes per pixel
 * @returns {Uint8Array} the bare pixels (width × colors per row)
 */
export function unpredictPng(data, width, colors) {
  const rowLen = width * colors, rows = Math.floor(data.length / (rowLen + 1));
  const out = new Uint8Array(rows * rowLen);
  for (let r = 0; r < rows; r++) {
    const t = data[r * (rowLen + 1)], src = r * (rowLen + 1) + 1, dst = r * rowLen, up = dst - rowLen;
    for (let i = 0; i < rowLen; i++) {
      const raw = data[src + i];
      const a = i >= colors ? out[dst + i - colors] : 0;
      const b = r > 0 ? out[up + i] : 0;
      const c = r > 0 && i >= colors ? out[up + i - colors] : 0;
      let v;
      if (t === 0) v = raw;
      else if (t === 1) v = raw + a;
      else if (t === 2) v = raw + b;
      else if (t === 3) v = raw + ((a + b) >> 1);
      else if (t === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = raw + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      else throw new Error('Unknown PNG row filter ' + t);
      out[dst + i] = v & 255;
    }
  }
  return out;
}

export const mbText = (b) => (b / 1024 / 1024).toFixed(1) + ' MB';

/**
 * One line for the page after a shrink.
 * @param {{ before: number, after: number, changed: unknown[] }} r
 */
export function shrinkSummary(r) {
  const n = r.changed.length;
  if (!n) return 'No oversized photos found to shrink.';
  return `Made smaller: ${mbText(r.before)} → ${mbText(r.after)} (${n} photo${n === 1 ? '' : 's'} resized; text, signatures and form fields unchanged).`;
}
