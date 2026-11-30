import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ShrinkFiles = require('../apps-script/src/lib/shrinkFiles.js');

const MB = 1024 * 1024;

describe('ShrinkFiles', () => {
  it('names the smaller copy after the original', () => {
    expect(ShrinkFiles.compressedName('Scout_1-T999_ESSPP-V2.pdf')).toBe('Scout_1-T999_ESSPP-V2-compressed.pdf');
    expect(ShrinkFiles.compressedName('Workbook.PDF')).toBe('Workbook-compressed.pdf');
    expect(ShrinkFiles.compressedName('Workbook-compressed.pdf')).toBe('Workbook-compressed.pdf');
    expect(ShrinkFiles.compressedName('Pat Q workbook.pdf-09_19 (1).pdf')).toBe('Pat Q workbook.pdf-09_19 (1)-compressed.pdf');
    expect(ShrinkFiles.compressedName('no extension')).toBe('no extension-compressed.pdf');
  });

  it('lists PDFs and shortcuts to PDFs, largest first, with any existing smaller copy', () => {
    const rows = ShrinkFiles.candidates([
      { id: 'a', name: 'Scout_1-T999_ESSPP-V1.pdf', mime: 'application/pdf', bytes: 2 * MB, where: 'top' },
      { id: 'b', name: 'Big workbook.pdf', mime: 'application/pdf', bytes: 90 * MB, where: 'top' },
      { id: 'b2', name: 'Big workbook-compressed.pdf', mime: 'application/pdf', bytes: 4 * MB, where: 'top' },
      { id: 's', name: 'Shared workbook.pdf', mime: ShrinkFiles.SHORTCUT, bytes: 0, where: 'top',
        shortcut: { targetId: 't', targetMime: 'application/pdf', readable: true, bytes: 40 * MB } },
      { id: 'u', name: 'Private.pdf', mime: ShrinkFiles.SHORTCUT, bytes: 0, where: 'top',
        shortcut: { targetId: 'tu', targetMime: 'application/pdf', readable: false, bytes: 0 } },
      { id: 'd', name: 'Slides', mime: ShrinkFiles.SHORTCUT, where: 'top', shortcut: { targetId: 'x', targetMime: 'application/vnd.google-apps.presentation' } },
      { id: 'o', name: 'Old.pdf', mime: 'application/pdf', bytes: 25 * MB, where: 'Archive' },
      { id: 'p', name: 'photo.jpg', mime: 'image/jpeg', bytes: 9 * MB, where: 'top' }
    ]);
    expect(rows.map(r => [r.id, r.large, r.shortcut, r.where])).toEqual([
      ['b', true, false, 'top'], ['t', true, true, 'top'], ['o', true, false, 'Archive'],
      ['a', false, false, 'top'], ['tu', false, true, 'top']]);
    expect(rows[0].copy).toBe('Big workbook-compressed.pdf');
    expect(rows[1].copy).toBe('');
    expect(rows[4].readable).toBe(false);
  });

  it('checks chunk offsets and builds the Range header', () => {
    const C = ShrinkFiles.CHUNK;
    expect(ShrinkFiles.chunkProblem(0, 90 * MB)).toBe('');
    expect(ShrinkFiles.chunkProblem(C, 90 * MB)).toBe('');
    expect(ShrinkFiles.chunkProblem(5, 90 * MB)).toMatch(/Bad offset/);
    expect(ShrinkFiles.chunkProblem(-C, 90 * MB)).toMatch(/Bad offset/);
    expect(ShrinkFiles.chunkProblem(16 * C, 90 * MB)).toMatch(/past the end/);
    expect(ShrinkFiles.range(0, 100)).toBe('bytes=0-99');
    expect(ShrinkFiles.range(C, C + 10)).toBe('bytes=' + C + '-' + (C + 9));
  });

  it('accepts only a smaller PDF of a sane size', () => {
    const pdf = (n) => { const b = new Uint8Array(n); b.set([37, 80, 68, 70]); return b; };
    expect(ShrinkFiles.saveProblem(pdf(1000), 5000)).toBe('');
    expect(ShrinkFiles.saveProblem(new Uint8Array(1000), 5000)).toMatch(/not a PDF/);
    expect(ShrinkFiles.saveProblem(pdf(6000), 5000)).toMatch(/not smaller/);
    expect(ShrinkFiles.saveProblem(pdf(31 * MB), 90 * MB)).toMatch(/too big/);
    expect(ShrinkFiles.saveProblem(new Uint8Array(0), 5000)).toMatch(/Nothing/);
  });

  it('writes the log line', () => {
    expect(ShrinkFiles.noteLine('Big workbook.pdf', 'Big workbook-compressed.pdf', 90 * MB, 4.4 * MB, 7))
      .toBe('Smaller copy of Big workbook.pdf (90.0 MB → 4.4 MB, 7 photos resized): Big workbook-compressed.pdf');
  });
});
