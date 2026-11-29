import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ArchiveFolders = require('../apps-script/src/lib/archiveFolders.js');
const AF = require('../apps-script/src/lib/archiveFolders.js');

describe('ArchiveFolders: units from names and text', () => {
  it('file and folder names', () => {
    expect(AF.unitFromName('ESSPP - T264.pdf')).toBe('T264');
    expect(AF.unitFromName('Troop 0910 workbook.pdf')).toBe('T910');
    expect(AF.unitFromName('crew_917 application.pdf')).toBe('C917');
    expect(AF.unitFromName('Eagle application 2021.pdf')).toBe('');      // a year is not a unit
    expect(AF.unitFromName('Page 2.pdf')).toBe('');
    expect(AF.parseFolder('Theodore Sample - T999')).toEqual({ name: 'Theodore Sample', unit: 'T999' });
    expect(AF.parseFolder('Owen Fairbanks (2)')).toEqual({ name: 'Owen Fairbanks', unit: '' });
  });
  it('document text: the unit named most often', () => {
    expect(AF.unitFromText('Unit: Troop  No. 264 ... Troop 264 ... Crew 917')).toBe('T264');
    expect(AF.unitFromText('Venturing Crew #917')).toBe('C917');
    expect(AF.unitFromText('no unit here')).toBe('');
  });
  it('which documents to read first', () => {
    expect(AF.docRank('Sample ESSPP.pdf')).toBe(3);
    expect(AF.docRank('Eagle Scout Rank Application.pdf')).toBe(2);
    expect(AF.docRank('photo.jpg')).toBe(-1);
  });
});

describe('ArchiveFolders: pairing', () => {
  const row = (ref, name, unit, year) => ({ ref, name, unit, year });
  const folder = (id, name, unit, year) => ({ id, name, unit, year });
  it('exact name + unit + year = Matched; a missing unit = Likely; no candidate either side is listed', () => {
    const out = AF.match(
      [folder('F1', 'Theodore Sample', 'T999', 2022), folder('F2', 'Owen Fairbanks', '', 2021), folder('F3', 'Pat Q', 'T1', 2020)],
      [row('#1', 'Theodore Sample', 'T999', 2022), row('#2', 'Owen Patrick Fairbanks', 'T998', 2021), row('#3', 'Scout Three', 'T5', 2020)]);
    expect(out.map(x => [x.group, x.folder && x.folder.id, x.row && x.row.ref])).toEqual([
      ['Matched', 'F1', '#1'], ['Likely', 'F2', '#2'], ['No folder', null, '#3'], ['No archive row', 'F3', null]]);
    expect(out[1].note).toMatch(/name words/);
    expect(out[1].note).toMatch(/no unit on the folder/);
  });
  it('siblings with similar names each find their own folder (name, then year)', () => {
    const out = AF.match(
      [folder('FE', 'Ethan Sample', 'T999', 2021), folder('FV', 'Evan Sample', 'T999', 2023)],
      [row('#1', 'Evan Sample', 'T999', 2023), row('#2', 'Ethan Sample', 'T999', 2021)]);
    expect(out.map(x => [x.group, x.folder.id, x.row.ref])).toEqual([['Matched', 'FV', '#1'], ['Matched', 'FE', '#2']]);
  });
  it('a tie is Ambiguous with every candidate, and those rows also show under No folder', () => {
    const out = AF.match([folder('F1', 'Sam Sample', '', 2022)],
      [row('#1', 'Sam Sample', 'T999', 2022), row('#2', 'Sam Sample', 'T998', 2022)]);
    expect(out[0]).toMatchObject({ group: 'Ambiguous', row: null });
    expect(out[0].candidates.map(r => r.ref)).toEqual(['#1', '#2']);
    expect(out.slice(1).map(x => [x.group, x.row.ref, x.note])).toEqual([['No folder', '#1', 'a candidate in Ambiguous'], ['No folder', '#2', 'a candidate in Ambiguous']]);
    expect(AF.candidateText(out[0].candidates[0])).toBe('Sam Sample (T999, 2022) [#1]');
  });
  it('a different unit and a far year are not a match on a typo alone', () => {
    expect(AF.score(folder('F', 'Jonathan Sample', 'T1', 2020), row('#1', 'Johnathan Sample', 'T2', 2024))).toBe(0);
    expect(AF.score(folder('F', 'Jonathan Sample', 'T1', 2024), row('#1', 'Johnathan Sample', 'T1', 2024))).toBe(4);
  });
});

describe('ArchiveFolders: typed dates', () => {
  it('reads M/D/YYYY, M/D/YY and ISO', () => {
    expect(['6/14/2021', '6/14/21', '2021-06-14', '13/1/2021', 'soon'].map(AF.textYmd)).toEqual(['2021-06-14', '2021-06-14', '2021-06-14', '', '']);
    expect(AF.niceYmd('2021-06-04')).toBe('6/4/2021');
  });
});

describe('ArchiveFolders: units fixed from the archive (2026-11-28)', () => {
  it('a document unit counts only when the district has it', () => {
    const form = 'Troop Crew Ship 408 ... Troop 264 ... Crew 1';
    expect(AF.unitFromText(form)).toBe('S408');
    expect(AF.unitFromText(form, ['T264', 'C917'])).toBe('T264');
    expect(AF.unitFromText('Ship 1', ['T264'])).toBe('');
  });
  it('folder name keeps its name part and takes the archive\'s unit', () => {
    expect(AF.fixUnitName('Theodore Sample', 'T999')).toBe('Theodore Sample - T999');
    expect(AF.fixUnitName('Owen Fairbanks - S1', 'C998')).toBe('Owen Fairbanks - C998');
    expect(AF.fixUnitName('(Teddy) Theodore Sample - T999', 'T999')).toBe('');
    expect(AF.fixUnitName('Scout One - T0999', 'Troop 999')).toBe('Scout One - T999');
    expect(AF.fixUnitName('Scout One', 'C997 T996')).toBe('Scout One - C997');     // primary unit
    expect(AF.fixUnitName('Scout One', '')).toBe('');
  });
});

describe('ArchiveFolders: fresh folder list each run (2026-11-28)', () => {
  it('keeps the saved unit only for unchanged folders; deleted ones drop out; renamed ones are read again', () => {
    const cached = [['A', 2022, 'Scout One', 'T999', 'document: x.pdf', true], ['B', 2022, 'Scout Two', '', '', true], ['C', 2021, 'Gone', 'T1', 'folder name', true]];
    expect(ArchiveFolders.mergeScan(cached, [{ id: 'A', year: 2022, name: 'Scout One' }, { id: 'B', year: 2022, name: 'Scout Two - T998' }, { id: 'D', year: 2023, name: 'New' }]))
      .toEqual([['A', 2022, 'Scout One', 'T999', 'document: x.pdf', true], ['B', 2022, 'Scout Two - T998', '', '', false], ['D', 2023, 'New', '', '', false]]);
  });
  it('Likely rows are ticked unless the unit or spelling differs', () => {
    expect(ArchiveFolders.preTick({ group: 'Likely', note: 'no unit on the folder' })).toBe(true);
    expect(ArchiveFolders.preTick({ group: 'Likely', note: 'unit differs' })).toBe(false);
    expect(ArchiveFolders.preTick({ group: 'Likely', note: 'name spelled differently' })).toBe(false);
    expect(ArchiveFolders.preTick({ group: 'Ambiguous', note: '' })).toBe(false);
  });
});

describe('ArchiveFolders: placing recovered Eagle folders (2026-11-28)', () => {
  const row = { ref: '#5', name: 'Theodore Sample', unit: 'T999', year: 2021 };
  it('matched: the archive\'s unit and EBoR year', () => {
    expect(AF.placeRecovered({ name: 'Theodore Sample', year: 2020 }, { group: 'Likely', row, note: 'no unit on the folder' }, '', { 2021: ['Someone Else - T1'] }))
      .toEqual({ move: true, year: 2021, newName: 'Theodore Sample - T999', why: 'archive #5 (no unit on the folder)' });
  });
  it('no archive match: the unit from its files, the old year folder', () => {
    expect(AF.placeRecovered({ name: 'Owen Fairbanks', year: 2020 }, null, 'C998', {})).toMatchObject({ move: true, year: 2020, newName: 'Owen Fairbanks - C998' });
  });
  it('left alone: not Coyote Creek, no unit, or already a folder for that Scout', () => {
    expect(AF.placeRecovered({ name: 'Scout One (not Coyote Creek)', year: 2021 }, null, 'T999', {}).move).toBe(false);
    expect(AF.placeRecovered({ name: 'Scout One', year: 2021 }, null, '', {})).toMatchObject({ move: false, why: expect.stringMatching(/no unit/) });
    expect(AF.placeRecovered({ name: 'Theodore Sample', year: 2021 }, { group: 'Matched', row, note: '' }, '', { 2021: ['Theodore Sample - T999'] }))
      .toMatchObject({ move: false, why: expect.stringMatching(/merge by hand/) });
  });
});
