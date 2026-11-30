// @ts-check
/**
 * Shrink an oversized PDF in the browser (Jim W., 2026-11-30): pdf-lib finds the photos (pdfShrinkPlan.js decides which
 * and to what size), a codec re-encodes each one as JPEG, and the new image replaces the old in the same object, so
 * pages, text, form fields and signatures are untouched. The official BSA workbooks (AESV3-encrypted) are decrypted
 * first, as in the Sign & Flatten Workshop (pdfEngine.js).
 *
 * Callers: files.js (a Scout's upload over the size limit) and the dashboard's "Shrink large PDFs…" (committee.html).
 * The codec is passed in so Node tests can run the pdf-lib part without a canvas; browserCodec() is the real one.
 */
import { loadPdfWithDecrypt } from './pdfEngine.js';
import { CDN_SCRIPTS } from './cdnIntegrity.js';
import { drawnImages, planImage, unpredictPng, SHRINK_DPI, SHRINK_QUALITY, SHRINK_MIN_BYTES, SHRINK_KEEP_RATIO } from './pdfShrinkPlan.js';

/**
 * @typedef {Object} CodecJob
 * @property {'jpeg' | 'raw'} kind   jpeg: `data` is the stored JPEG; raw: `data` is width × height × components bytes
 * @property {Uint8Array} data
 * @property {number} width
 * @property {number} height
 * @property {number} components     1 (gray) or 3 (RGB)
 * @property {number} targetWidth
 * @property {number} targetHeight
 * @property {number} quality        0–1
 */
/** @typedef {{ encode: (job: CodecJob) => Promise<{ data: Uint8Array, components: number } | null> }} Codec */

/**
 * @param {any} PDFLib
 * @param {Uint8Array | ArrayBuffer} input
 * @param {Codec} codec
 * @param {{ dpi?: number, quality?: number, minBytes?: number, onProgress?: (done: number, total: number) => void }} [opts]
 * @returns {Promise<{ bytes: Uint8Array, before: number, after: number,
 *   changed: { key: string, pages: number[], width: number, height: number, newWidth: number, newHeight: number, oldBytes: number, newBytes: number }[],
 *   skipped: Record<string, number> }>}
 */
export async function shrinkPdf(PDFLib, input, codec, opts = {}) {
  const { PDFName, PDFRawStream, PDFDict, PDFArray, PDFRef, PDFNumber, decodePDFRawStream } = PDFLib;
  const src = input instanceof Uint8Array ? input : new Uint8Array(input);
  const doc = await loadPdfWithDecrypt(PDFLib, src);
  const ctx = doc.context;
  const N = (/** @type {string} */ k) => PDFName.of(k);
  const nameOf = (v) => (v instanceof PDFName ? v.asString().replace(/^\//, '') : '');
  const num = (v) => (v instanceof PDFNumber ? v.asNumber() : 0);
  /** Decoded bytes of a stream (content streams, forms). */
  const decoded = (s) => {
    if (s instanceof PDFRawStream) return decodePDFRawStream(s).decode();
    if (s && typeof s.getUnencodedContents === 'function') return s.getUnencodedContents();
    return new Uint8Array(0);
  };
  const isImage = (s) => s instanceof PDFRawStream && nameOf(s.dict.get(N('Subtype'))) === 'Image';

  // 1. Every image, and which ones are other images' masks.
  /** @type {Map<string, { ref: any, stream: any }>} */
  const images = new Map();
  const maskKeys = new Set();
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!isImage(obj)) continue;
    images.set(ref.toString(), { ref, stream: obj });
    for (const k of ['SMask', 'Mask']) { const v = obj.dict.get(N(k)); if (v instanceof PDFRef) maskKeys.add(v.toString()); }
  }

  // 2. Where each image is drawn, and how big.
  const resolverFor = (resources) => (/** @type {string} */ name) => {
    const xo = resources ? ctx.lookupMaybe(resources.get(N('XObject')), PDFDict) : undefined;
    const ref = xo ? xo.get(N(name)) : undefined;
    if (!(ref instanceof PDFRef)) return null;
    const s = ctx.lookup(ref);
    if (!s || !s.dict) return null;
    const sub = nameOf(s.dict.get(N('Subtype')));
    if (sub === 'Image') return { kind: 'image', key: ref.toString() };
    if (sub !== 'Form') return null;
    const mat = ctx.lookupMaybe(s.dict.get(N('Matrix')), PDFArray);
    const own = ctx.lookupMaybe(s.dict.get(N('Resources')), PDFDict);
    return { kind: 'form', key: ref.toString(), content: decoded(s), matrix: mat ? mat.asArray().map(num) : undefined, resolve: resolverFor(own || resources) };
  };
  /** @type {Map<string, any>} */
  const drawn = new Map();
  doc.getPages().forEach((page, i) => {
    const node = page.node;
    const c = node.Contents();
    const parts = c instanceof PDFArray ? c.asArray().map(r => ctx.lookup(r)) : c ? [c] : [];
    const bytes = parts.map(decoded);
    const all = new Uint8Array(bytes.reduce((a, b) => a + b.length + 1, 0));
    let o = 0;
    for (const b of bytes) { all.set(b, o); o += b.length; all[o++] = 10; }
    drawnImages(all, /** @type {any} */ (resolverFor(node.Resources())), i, drawn);
  });

  // 3. Plan and re-encode.
  const dpi = opts.dpi || SHRINK_DPI, quality = opts.quality || SHRINK_QUALITY;
  /** @type {Record<string, number>} */
  const skipped = {};
  const changed = [];
  const keys = [...images.keys()];
  let done = 0;
  for (const key of keys) {
    const { ref, stream } = images.get(key);
    const d = stream.dict;
    const filt = d.get(N('Filter'));
    const filters = filt instanceof PDFArray ? filt.asArray().map(nameOf) : filt ? [nameOf(filt)] : [];
    let cs = ctx.lookup(d.get(N('ColorSpace')));
    let colorSpace = '', components = 0;
    if (cs instanceof PDFName) colorSpace = nameOf(cs);
    else if (cs instanceof PDFArray) {
      colorSpace = nameOf(cs.get(0));
      if (colorSpace === 'ICCBased') { const icc = ctx.lookup(cs.get(1)); components = icc && icc.dict ? num(icc.dict.get(N('N'))) : 0; }
      else if (colorSpace === 'CalRGB') components = 3;
      else if (colorSpace === 'CalGray') components = 1;
    }
    if (!components) components = { DeviceRGB: 3, DeviceGray: 1, DeviceCMYK: 4 }[colorSpace] || 0;
    const parms = ctx.lookupMaybe(filt instanceof PDFArray ? undefined : d.get(N('DecodeParms')), PDFDict);
    const info = {
      width: num(ctx.lookup(d.get(N('Width')))), height: num(ctx.lookup(d.get(N('Height')))), bytes: stream.contents.length,
      bpc: num(ctx.lookup(d.get(N('BitsPerComponent')))), filters, colorSpace, components,
      imageMask: String(d.get(N('ImageMask'))) === 'true', hasSMask: !!d.get(N('SMask')), hasMask: !!d.get(N('Mask')),
      usedAsMask: maskKeys.has(key), hasDecode: !!d.get(N('Decode')),
      predictor: parms ? num(parms.get(N('Predictor'))) || 1 : 1, colors: parms ? num(parms.get(N('Colors'))) || 1 : 1
    };
    const plan = planImage(info, drawn.get(key), { dpi, minBytes: opts.minBytes ?? SHRINK_MIN_BYTES });
    opts.onProgress?.(++done, keys.length);
    if (plan.action === 'skip') { skipped[plan.reason] = (skipped[plan.reason] || 0) + 1; continue; }
    const kind = /** @type {'jpeg' | 'raw'} */ (filters[0] === 'DCTDecode' ? 'jpeg' : 'raw');
    /** @type {Uint8Array} */
    let data;
    if (kind === 'jpeg') data = stream.contents;
    else {
      try { data = decodePDFRawStream(stream).decode(); } catch { skipped['could not read'] = (skipped['could not read'] || 0) + 1; continue; }
      if (info.predictor >= 10) data = unpredictPng(data, info.width, info.colors || components);
      if (data.length < info.width * info.height * components) { skipped['could not read'] = (skipped['could not read'] || 0) + 1; continue; }
    }
    let res = null;
    try {
      res = await codec.encode({ kind, data, width: info.width, height: info.height, components, targetWidth: plan.width, targetHeight: plan.height, quality });
    } catch { res = null; }
    if (!res || res.data.length > info.bytes * SHRINK_KEEP_RATIO) { skipped['no gain'] = (skipped['no gain'] || 0) + 1; continue; }
    // Same object, new image: keep every other key (Intent, Name, Metadata, …).
    const nd = ctx.obj({});
    for (const [k, v] of d.entries()) {
      if (!['Filter', 'DecodeParms', 'Length', 'Width', 'Height', 'ColorSpace', 'BitsPerComponent', 'Interpolate', 'Decode', 'SMaskInData'].includes(nameOf(k))) nd.set(k, v);
    }
    nd.set(N('Width'), PDFNumber.of(plan.width));
    nd.set(N('Height'), PDFNumber.of(plan.height));
    nd.set(N('BitsPerComponent'), PDFNumber.of(8));
    nd.set(N('ColorSpace'), N(res.components === 1 ? 'DeviceGray' : 'DeviceRGB'));
    nd.set(N('Filter'), N('DCTDecode'));
    ctx.assign(ref, PDFRawStream.of(nd, res.data));
    const dr = drawn.get(key);
    changed.push({ key, pages: [...dr.pages].map(p => p + 1), width: info.width, height: info.height,
      newWidth: plan.width, newHeight: plan.height, oldBytes: info.bytes, newBytes: res.data.length });
  }
  if (!changed.length) return { bytes: src, before: src.length, after: src.length, changed, skipped };
  const bytes = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
  return { bytes, before: src.length, after: bytes.length, changed, skipped };
}

// ---------------------------------------------------------------------------------------------------------------------
// Browser codec: canvas resampling (halving steps, then a final high-quality draw) and JPEG encoding.

/** @param {number} w @param {number} h */
function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  return Object.assign(document.createElement('canvas'), { width: w, height: h });
}
/** @param {any} c @param {number} q @returns {Promise<Blob>} */
function toJpeg(c, q) {
  if (typeof c.convertToBlob === 'function') return c.convertToBlob({ type: 'image/jpeg', quality: q });
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('JPEG encoding failed'))), 'image/jpeg', q));
}

/** @returns {Codec} */
export function browserCodec() {
  return {
    async encode(job) {
      /** @type {any} */
      let cur;
      if (job.kind === 'jpeg') {
        // The PDF ignores a JPEG's EXIF rotation, so the decoder must too; CMYK or rotated surprises show up as a size mismatch.
        cur = await createImageBitmap(new Blob([job.data], { type: 'image/jpeg' }), { imageOrientation: 'none' });
        if (cur.width !== job.width || cur.height !== job.height) { cur.close?.(); return null; }
      } else {
        const { width: w, height: h, components: n, data } = job;
        const rgba = new Uint8ClampedArray(w * h * 4);
        for (let i = 0, j = 0, o = 0; i < w * h; i++, j += n, o += 4) {
          rgba[o] = data[j]; rgba[o + 1] = data[n === 1 ? j : j + 1]; rgba[o + 2] = data[n === 1 ? j : j + 2]; rgba[o + 3] = 255;
        }
        cur = makeCanvas(w, h);
        cur.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
      }
      let cw = job.width, ch = job.height;
      const draw = (/** @type {number} */ w, /** @type {number} */ h) => {
        const c = makeCanvas(w, h), g = /** @type {any} */ (c.getContext('2d'));
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
        g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
        g.drawImage(cur, 0, 0, w, h);
        cur.close?.(); cur = c; cw = w; ch = h;
      };
      while (cw / 2 >= job.targetWidth && ch / 2 >= job.targetHeight) draw(Math.round(cw / 2), Math.round(ch / 2));
      if (cw !== job.targetWidth || ch !== job.targetHeight) draw(job.targetWidth, job.targetHeight);
      const blob = await toJpeg(cur, job.quality);
      return { data: new Uint8Array(await blob.arrayBuffer()), components: 3 };
    }
  };
}

let pdfLibLoading = null;
/** pdf-lib from jsDelivr with its integrity hash (cdnIntegrity.js), loaded once. */
export function loadPdfLib() {
  const g = /** @type {any} */ (globalThis);
  if (g.PDFLib) return Promise.resolve(g.PDFLib);
  if (!pdfLibLoading) pdfLibLoading = new Promise((resolve, reject) => {
    const s = Object.assign(document.createElement('script'), { src: CDN_SCRIPTS.pdfLib.url, integrity: CDN_SCRIPTS.pdfLib.integrity, crossOrigin: 'anonymous', async: true });
    s.onload = () => (g.PDFLib ? resolve(g.PDFLib) : reject(new Error('pdf-lib did not load')));
    s.onerror = () => { pdfLibLoading = null; reject(new Error('The PDF tool could not be loaded. Check the connection and try again.')); };
    document.head.append(s);
  });
  return pdfLibLoading;
}

/**
 * Shrink a picked PDF File in the browser. -> {file, summary, result}; `file` is the original when nothing was gained.
 * @param {File} file
 * @param {{ onProgress?: (done: number, total: number) => void }} [opts]
 */
export async function shrinkPdfFile(file, opts = {}) {
  const PDFLib = await loadPdfLib();
  const result = await shrinkPdf(PDFLib, new Uint8Array(await file.arrayBuffer()), browserCodec(), opts);
  const smaller = result.changed.length && result.after < result.before * 0.9;
  return { file: smaller ? new File([result.bytes], file.name, { type: 'application/pdf', lastModified: file.lastModified }) : file, result, smaller };
}
