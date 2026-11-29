import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('../apps-script/src/lib/lettersOfReference.js');
const F = L.FOLDER;

describe('LettersOfReference (2026-11-29)', () => {
  it('matches LOR as its own word, and recommendation / reference / letter anywhere', () => {
    expect(L.match('LOR_Pat Sample.pdf')).toBe('LOR');
    expect(L.match('Scout_1_LOR.pdf')).toBe('LOR');
    expect(L.match('Scout_1 LOR 2.pdf')).toBe('LOR');
    expect(L.match('lor-teacher.docx')).toBe('LOR');
    expect(L.match('LORs.pdf')).toBe('LOR');
    expect(L.match('Taylor_proposal.pdf')).toBe('');
    expect(L.match('Floral design.pdf')).toBe('');
    expect(L.match('Letter of Recommendation - coach.pdf')).toBe('recommendation, letter');
    expect(L.match('References.pdf')).toBe('reference');
    expect(L.match('Eagle Project Workbook.pdf')).toBe('');
  });
  it('reads the years asked for', () => {
    expect(L.years('2020-2025')).toEqual([2020, 2021, 2022, 2023, 2024, 2025]);
    expect(L.years('2026')).toEqual([2026]);
    expect(L.years('2021, 2023')).toEqual([2021, 2023]);
    expect(L.years('soon')).toEqual([]);
  });
  it('finds matching files under the chosen year folders only, any depth', () => {
    const items = [
      { id: 'Y21', name: '2021', mime: F, parent: 'ROOT' }, { id: 'Y26', name: '2026', mime: F, parent: 'ROOT' }, { id: 'X', name: '202x', mime: F, parent: 'ROOT' },
      { id: 'S1', name: 'Scout One - T999', mime: F, parent: 'Y21' }, { id: 'S1a', name: 'Letters', mime: F, parent: 'S1' },
      { id: 'f1', name: 'LOR_Teacher.pdf', mime: 'application/pdf', parent: 'S1a', modified: '2021-05-01T10:00:00Z' },
      { id: 'f2', name: 'Workbook.pdf', mime: 'application/pdf', parent: 'S1' },
      { id: 'f3', name: 'Reference letter.pdf', mime: 'application/pdf', parent: 'S1' },
      { id: 'f4', name: 'LOR.pdf', mime: 'application/pdf', parent: 'Y26' },
      { id: 'f5', name: 'LOR.pdf', mime: 'application/pdf', parent: 'X' },
      { id: 'f6', name: 'Letter to EBoR candidates.pdf', mime: 'application/pdf', parent: 'Y21' }
    ];
    const out = L.find(items, 'ROOT', [2021]);
    expect(out.map(x => [x.id, x.scoutName, x.path, x.matched])).toEqual([
      ['f6', '(in the year folder)', '', 'letter'],
      ['S1a', 'Scout One - T999', '', 'letter'],                 // the "Letters" subfolder itself
      ['f1', 'Scout One - T999', 'Letters', 'LOR'],
      ['f3', 'Scout One - T999', '', 'reference, letter']]);
    expect(out[2]).toMatchObject({ year: 2021, scoutId: 'S1', modified: '2021-05-01', kind: 'file' });
  });
});

describe('LettersOfReference: matching folders too (2026-11-29)', () => {
  it('lists a "Letters of Recommendation" subfolder with the files left in it; never the Scout folder', () => {
    const items = [
      { id: 'Y22', name: '2022', mime: F, parent: 'ROOT' },
      { id: 'S2', name: 'Scout Two Letter - T999', mime: F, parent: 'Y22' },
      { id: 'L1', name: 'Letters of Recommendation', mime: F, parent: 'S2' },
      { id: 'L2', name: 'LORs', mime: F, parent: 'S2' },
      { id: 'g1', name: 'teacher.pdf', mime: 'application/pdf', parent: 'L1' }
    ];
    const out = L.find(items, 'ROOT', [2022]);
    expect(out.map(x => [x.id, x.kind, x.filesInside, x.scoutName])).toEqual([
      ['L1', 'folder', 1, 'Scout Two Letter - T999'], ['L2', 'folder', 0, 'Scout Two Letter - T999']]);
  });
});
