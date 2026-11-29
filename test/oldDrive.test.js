import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const OD = require('../apps-script/src/lib/oldDrive.js');
const F = OD.FOLDER;
const fold = (id, name, parent) => ({ id, name, mime: F, parent });
const file = (id, name, parent, md5, extra) => Object.assign({ id, name, mime: 'application/pdf', parent, md5 }, extra);

describe('OldDrive: links and blocks', () => {
  it('reads the folder link and its resource key', () => {
    expect(OD.parseFolderUrl('https://drive.google.com/drive/folders/0B1abcdefghijKLMN?resourcekey=0-XyZ_1&usp=sharing'))
      .toEqual({ id: '0B1abcdefghijKLMN', resourceKey: '0-XyZ_1' });
    expect(OD.parseFolderUrl('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUv')).toEqual({ id: '1AbCdEfGhIjKlMnOpQrStUv', resourceKey: '' });
    expect(OD.parseFolderUrl('not a link')).toBeNull();
    expect(OD.keyHeader([{ id: 'a', resourceKey: 'k' }, { id: 'b' }])).toBe('a/k');
  });
  it('why a file can\'t be copied', () => {
    expect(OD.blockReason({ mime: 'application/pdf', canCopy: false })).toMatch(/turned off copying/);
    expect(OD.blockReason({ mime: 'application/vnd.google-apps.shortcut' })).toMatch(/shortcut/);
    expect(OD.blockReason({ mime: 'application/vnd.google-apps.form' })).toMatch(/form/);
    expect(OD.blockReason({ mime: 'application/pdf', canCopy: true })).toBe('');
  });
});

describe('OldDrive: plan', () => {
  // Old: Eagle Candidates/{Scout_1 (all copied, renamed on the council side), Scout_2 (one file + a subfolder missing),
  //      Scout_3 (never copied)}; Eagles/2020/Scout_4 (copied); a loose file in Eagle Candidates.
  const old = [
    fold('EC', 'Eagle Candidates', ''), fold('EG', 'Eagles', ''), fold('Y20', '2020', 'EG'),
    fold('S1', 'Scout One', 'EC'), file('a', 'proposal.pdf', 'S1', 'm-a'), file('b', 'photo.png', 'S1', 'm-b'),
    fold('S2', 'Scout Two', 'EC'), file('c', 'proposal.pdf', 'S2', 'm-c'), file('d', 'approval.png', 'S2', 'm-d'),
    { id: 'g', name: 'Notes', mime: 'application/vnd.google-apps.document', parent: 'S2' },
    fold('S2x', 'archived files', 'S2'), file('e', 'old draft.pdf', 'S2x', 'm-e'),
    file('nc', 'locked.pdf', 'S2', 'm-nc', { canCopy: false }),
    fold('S3', 'Scout Three', 'EC'), file('f', 'proposal.pdf', 'S3', 'm-f'), file('ypt', 'YPT form.pdf', 'S3', 'm-ypt'),
    fold('S4', 'Scout Four', 'Y20'), file('h', 'application.pdf', 'S4', 'm-h'),
    file('l', 'list.xlsx', 'EC', 'm-l')
  ];
  const council = [
    fold('C21', '2021', 'ROOT'), fold('C22', '2022', 'ROOT'),
    fold('K1', 'Scout 1 Misspeled - T999', 'C21'), file('ka', 'x.pdf', 'K1', 'm-a'), file('kb', 'y.png', 'K1', 'm-b'),
    fold('K2', 'Scout Two - T998', 'C22'), file('kc', 'proposal.pdf', 'K2', 'm-c'),
    { id: 'kg', name: 'Notes', mime: 'application/vnd.google-apps.document', parent: 'K2' },
    fold('K4', 'Scout Four', 'C21'), file('kh', 'app.pdf', 'K4', 'm-h'),
    fold('K9', 'Someone Else', 'C21'), file('kypt', 'YPT form.pdf', 'K9', 'm-ypt')   // a common form elsewhere
  ];
  const p = OD.plan(old, council, { councilPath: id => ({ K1: '2021/Scout 1 Misspeled - T999', K2: '2022/Scout Two - T998' })[id] || id });
  const u = (name) => p.units.find(x => x.name === name);
  it('a renamed council folder is still found by content', () => {
    expect(u('Scout One')).toMatchObject({ status: 'All there', total: 2, there: 2, pair: 'K1', pairPath: '2021/Scout 1 Misspeled - T999' });
  });
  it('partly there: missing files go to the pair, a missing subfolder is created inside it, uncopyable files are listed', () => {
    const s2 = u('Scout Two');
    expect(s2).toMatchObject({ status: 'Partly there', total: 5, there: 2, pair: 'K2' });   // proposal (md5) + Notes (name)
    expect(s2.missing.map(m => [m.name, m.to])).toEqual([
      ['approval.png', { folderId: 'K2', create: [] }], ['old draft.pdf', { folderId: 'K2', create: ['archived files'] }]]);
    expect(s2.blocked).toEqual([{ name: 'locked.pdf', reason: expect.stringMatching(/turned off copying/) }]);
  });
  it('a folder never copied goes to staging, even if a common form in it exists elsewhere', () => {
    const s3 = u('Scout Three');
    expect(s3).toMatchObject({ status: 'Not there', pair: '', there: 0 });
    expect(s3.missing.map(m => m.to)).toEqual([{ staging: true, create: ['Eagle Candidates', 'Scout Three'] }, { staging: true, create: ['Eagle Candidates', 'Scout Three'] }]);
  });
  it('year folders are walked through; loose files get their own row; problems sort first', () => {
    expect(u('Scout Four')).toMatchObject({ status: 'All there', path: 'Eagles / 2020 / Scout Four' });
    expect(u('(files directly in Eagle Candidates)')).toMatchObject({ status: 'Not there', loose: true });
    expect(p.units.map(x => x.status)).toEqual(['Not there', 'Not there', 'Partly there', 'All there', 'All there']);
    expect(OD.destination(u('Scout Two'), 'Recovered')).toBe('paired folder; paired folder / archived files');
  });
});
