import zlib from 'node:zlib';
import { describe, it, expect } from 'vitest';
import * as PDFLib from 'pdf-lib';
import { contentOps, drawnImages, skipReason, planImage, unpredictPng, mul, shrinkSummary } from '../web/js/pdfShrinkPlan.js';
import { shrinkPdf } from '../web/js/pdfShrink.js';

const { PDFDocument, PDFName, StandardFonts, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } = PDFLib;

const photo = { width: 3000, height: 2250, bytes: 12e6, bpc: 8, filters: ['FlateDecode'], colorSpace: 'ICCBased', components: 3 };

describe('contentOps', () => {
  it('reads operators with numbers and names, skipping strings, dicts and inline images', () => {
    const ops = [...contentOps('q 1 0 0 1 5 5 cm (a (nested) \\) string) Tj /P <</MCID 0>> BDC /Im#201 Do BI /W 2 /H 2 ID \x00EI\xff EI Q % note\n/X Do')];
    expect(ops.map(o => o.op)).toEqual(['q', 'cm', 'Tj', 'BDC', 'Do', 'BI', 'Q', 'Do']);
    expect(ops[1].args).toEqual([1, 0, 0, 1, 5, 5]);
    expect(ops[4].args).toEqual(['Im 1']);
    expect(ops[7].args).toEqual(['X']);
  });
});

describe('drawnImages', () => {
  it('follows q/Q, cm and Form XObject matrices, keeping the largest size per image', () => {
    const form = { kind: 'form', key: 'F', content: '/Im1 Do', matrix: [0.5, 0, 0, 0.5, 0, 0], resolve: (n) => (n === 'Im1' ? { kind: 'image', key: 'I' } : null) };
    const resolve = (n) => (n === 'Im1' ? { kind: 'image', key: 'I' } : n === 'Fm' ? form : null);
    const out = drawnImages('q 144 0 0 72 0 0 cm /Im1 Do Q q 400 0 0 400 0 0 cm /Fm Do Q /Nope Do', resolve, 3);
    expect(out.get('I').w).toBeCloseTo(200);
    expect(out.get('I').h).toBeCloseTo(200);
    expect([...out.get('I').pages]).toEqual([3]);
  });
  it('measures rotated placements by their side lengths', () => {
    const out = drawnImages('0 72 -144 0 300 0 cm /A Do', () => ({ kind: 'image', key: 'A' }), 0);
    expect(out.get('A').w).toBeCloseTo(72);
    expect(out.get('A').h).toBeCloseTo(144);
  });
  it('multiplies matrices in PDF order', () => {
    expect(mul([2, 0, 0, 2, 0, 0], [1, 0, 0, 1, 10, 20])).toEqual([2, 0, 0, 2, 10, 20]);
  });
});

describe('skipReason and planImage', () => {
  it('never touches transparency, masks, 1-bit, CMYK, indexed or small images', () => {
    expect(skipReason(photo)).toBe('');
    expect(skipReason({ ...photo, hasSMask: true })).toBe('transparency');
    expect(skipReason({ ...photo, usedAsMask: true })).toBe('mask of another image');
    expect(skipReason({ ...photo, imageMask: true })).toBe('stencil mask');
    expect(skipReason({ ...photo, bpc: 1 })).toBe('not 8-bit');
    expect(skipReason({ ...photo, colorSpace: 'DeviceCMYK', components: 4 })).toBe('colour space');
    expect(skipReason({ ...photo, colorSpace: 'Indexed', components: 0 })).toBe('colour space');
    expect(skipReason({ ...photo, filters: ['JBIG2Decode'] })).toBe('other encoding');
    expect(skipReason({ ...photo, bytes: 1000 })).toBe('small');
    expect(skipReason({ ...photo, predictor: 2 })).toBe('predictor');
    expect(skipReason({ ...photo, predictor: 15 })).toBe('');
  });
  it('resamples to 200 dpi at the drawn size, and leaves print-size or undrawn images', () => {
    expect(planImage(photo, { w: 720, h: 540 })).toEqual({ action: 'resample', width: 2000, height: 1500, dpi: 300 });
    expect(planImage(photo, { w: 1080, h: 810 })).toEqual({ action: 'skip', reason: 'already at print size' });
    expect(planImage(photo, undefined).action).toBe('skip');
    expect(planImage(photo, { w: 360, h: 270 }, { dpi: 150 })).toMatchObject({ action: 'resample', width: 750, height: 563 });
  });
});

describe('unpredictPng', () => {
  it('undoes None, Sub, Up, Average and Paeth rows', () => {
    const want = Uint8Array.from([10, 20, 30, 40, 50, 60, 15, 25, 35, 45, 55, 65, 1, 2, 3, 4, 5, 6, 200, 100, 50, 25, 12, 6, 9, 9, 9, 9, 9, 9]);
    const w = 2, n = 3, row = w * n;
    const enc = [];
    for (let r = 0; r < 5; r++) {
      const t = r; enc.push(t);
      for (let i = 0; i < row; i++) {
        const x = want[r * row + i], a = i >= n ? want[r * row + i - n] : 0, b = r ? want[(r - 1) * row + i] : 0, c = r && i >= n ? want[(r - 1) * row + i - n] : 0;
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][t];
        enc.push((x - pred) & 255);
      }
    }
    expect([...unpredictPng(Uint8Array.from(enc), w, n)]).toEqual([...want]);
  });
});

/** Pseudo-random pixels (do not compress, like a phone photo stored losslessly). */
function noise(len, seed = 7) {
  const b = new Uint8Array(len);
  for (let i = 0, x = seed | 1; i < len; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; b[i] = x >>> 24; }
  return b;
}

async function samplePdf() {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const img = (w, h, extra = {}) => ctx.register(ctx.flateStream(noise(w * h * 3, w + h), { Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, ...extra }));
  const big = img(1200, 900, { Intent: 'Perceptual' });
  const mask = ctx.register(ctx.flateStream(noise(600 * 450, 3), { Type: 'XObject', Subtype: 'Image', Width: 600, Height: 450, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
  const signed = img(600, 450, { SMask: mask });
  const unused = img(1000, 1000);
  const inForm = img(800, 800);
  const form = ctx.register(ctx.stream('/ImF Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1], Matrix: [72, 0, 0, 72, 0, 0], Resources: { XObject: { ImF: inForm } } }));
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Proposal for Scout_1, Troop T999', { x: 50, y: 740, size: 12, font });
  page.node.setXObject(PDFName.of('ImBig'), big);
  page.node.setXObject(PDFName.of('ImSig'), signed);
  page.node.setXObject(PDFName.of('Fm1'), form);
  page.node.setXObject(PDFName.of('ImUnused'), unused);
  page.pushOperators(
    pushGraphicsState(), concatTransformationMatrix(288, 0, 0, 216, 50, 400), drawObject('ImBig'), popGraphicsState(),   // 4 × 3 in → 300 dpi
    pushGraphicsState(), concatTransformationMatrix(72, 0, 0, 54, 50, 300), drawObject('ImSig'), popGraphicsState(),
    pushGraphicsState(), concatTransformationMatrix(2, 0, 0, 2, 300, 100), drawObject('Fm1'), popGraphicsState());      // 2 × 2 in → 400 dpi
  const field = doc.getForm().createTextField('scout.name');
  field.setText('Pat Q');
  field.addToPage(page, { x: 50, y: 700, width: 200, height: 20 });
  return doc.save();
}

describe('shrinkPdf (pdf-lib, fake codec)', () => {
  it('resamples only oversized drawn photos, in place, and keeps text, fields and masked images', async () => {
    const input = await samplePdf();
    const jobs = [];
    const codec = { async encode(j) { jobs.push(j); return { data: Uint8Array.from([0xff, 0xd8, ...new Array(500).fill(1), 0xff, 0xd9]), components: 3 }; } };
    const r = await shrinkPdf(PDFLib, input, codec);

    expect(jobs.map(j => [j.kind, j.width, j.height, j.targetWidth, j.targetHeight])).toEqual(
      expect.arrayContaining([['raw', 1200, 900, 800, 600], ['raw', 800, 800, 400, 400]]));
    expect(jobs).toHaveLength(2);
    expect(jobs[0].data.length).toBe(jobs[0].width * jobs[0].height * 3);
    expect(r.changed).toHaveLength(2);
    expect(r.skipped).toMatchObject({ transparency: 1, 'mask of another image': 1, 'not drawn on a page': 1 });
    expect(r.after).toBeLessThan(r.before / 2);
    expect(shrinkSummary(r)).toMatch(/2 photos resized/);

    const out = await PDFDocument.load(r.bytes);
    const imgs = out.context.enumerateIndirectObjects().map(([, o]) => o).filter(o => o.dict && String(o.dict.get(PDFName.of('Subtype'))) === '/Image');
    const desc = imgs.map(o => [Number(String(o.dict.get(PDFName.of('Width')))), String(o.dict.get(PDFName.of('Filter')))]).sort((a, b) => a[0] - b[0]);
    expect(desc).toEqual([[400, '/DCTDecode'], [600, '/FlateDecode'], [600, '/FlateDecode'], [800, '/DCTDecode'], [1000, '/FlateDecode']]);
    const resampled = imgs.find(o => String(o.dict.get(PDFName.of('Width'))) === '800');
    expect(String(resampled.dict.get(PDFName.of('Intent')))).toBe('/Perceptual');
    expect(String(resampled.dict.get(PDFName.of('ColorSpace')))).toBe('/DeviceRGB');
    expect(out.getForm().getTextField('scout.name').getText()).toBe('Pat Q');
    expect(out.getPageCount()).toBe(1);
  });

  it('returns the original bytes when nothing qualifies or the codec gains nothing', async () => {
    const input = await samplePdf();
    const r = await shrinkPdf(PDFLib, input, { async encode() { return null; } });
    expect(r.changed).toHaveLength(0);
    expect(r.bytes).toBe(input);
    expect(r.skipped['no gain']).toBe(2);
  });

  it('decodes PNG-predicted Flate images before handing raw pixels to the codec', async () => {
    const doc = await PDFDocument.create();
    const ctx = doc.context;
    const w = 700, h = 700, px = noise(w * h * 3, 11);
    const rows = new Uint8Array(h * (w * 3 + 1));
    for (let y = 0; y < h; y++) { rows[y * (w * 3 + 1)] = 0; rows.set(px.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1); }
    const s = PDFLib.PDFRawStream.of(ctx.obj({ Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ColorSpace: 'DeviceRGB', BitsPerComponent: 8,
      Filter: 'FlateDecode', DecodeParms: { Predictor: 15, Colors: 3, Columns: w } }), zlib.deflateSync(rows));
    const ref = ctx.register(s);
    const page = doc.addPage();
    page.node.setXObject(PDFName.of('Im0'), ref);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(72, 0, 0, 72, 0, 0), drawObject('Im0'), popGraphicsState());
    let got;
    await shrinkPdf(PDFLib, await doc.save(), { async encode(j) { got = j; return null; } });
    expect(got.data.length).toBe(w * h * 3);
    expect([...got.data.subarray(0, 9)]).toEqual([...px.subarray(0, 9)]);
    expect([got.targetWidth, got.targetHeight]).toEqual([200, 200]);
  });
});
