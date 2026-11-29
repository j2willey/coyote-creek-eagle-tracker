import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const W = require('../apps-script/src/lib/workbookSurvey.js');
const F = W.FOLDER;

describe('WorkbookSurvey (2026-11-29)', () => {
  it('lists files under the chosen year folders with their Scout folder and subfolder', () => {
    const items = [
      { id: 'Y', name: '2021', mime: F, parent: 'ROOT' }, { id: 'X', name: '202x', mime: F, parent: 'ROOT' },
      { id: 'S', name: 'Scout One - T999', mime: F, parent: 'Y' }, { id: 'A', name: 'Archive', mime: F, parent: 'S' },
      { id: 'f1', name: 'workbook.pdf', mime: 'application/pdf', parent: 'S', size: '100', md5: 'm1', modified: '2021-03-01T00:00:00Z' },
      { id: 'f2', name: 'old.pdf', mime: 'application/pdf', parent: 'A', size: '90', md5: 'm2' },
      { id: 'f3', name: 'other.pdf', mime: 'application/pdf', parent: 'X' }
    ];
    expect(W.inventory(items, 'ROOT', [2021]).map(x => [x.scoutFolder, x.subfolder, x.name, x.md5, x.modified]))
      .toEqual([['Scout One - T999', '', 'workbook.pdf', 'm1', '2021-03-01'], ['Scout One - T999', 'Archive', 'old.pdf', 'm2', '']]);
  });
  it('writes CSV', () => {
    expect(W.csv([['a', 'b,c'], ['say "hi"', '']])).toBe('a,"b,c"\r\n"say ""hi""",\r\n');
  });
  it('lists files of in-process Scout folders outside the year folders as year "tracking"', () => {
    const items = [
      { id: 'Y', name: '2021', mime: F, parent: 'ROOT' }, { id: 'C', name: 'Candidates', mime: F, parent: 'ROOT' },
      { id: 'S', name: 'Scout_1 - T999', mime: F, parent: 'C' }, { id: 'D', name: 'Drafts', mime: F, parent: 'S' },
      { id: 'E', name: 'Pat Q - T999', mime: F, parent: 'Y' },
      { id: 'f1', name: 'proposal.pdf', mime: 'application/pdf', parent: 'S' },
      { id: 'f2', name: 'draft.pdf', mime: 'application/pdf', parent: 'D' },
      { id: 'f3', name: 'workbook.pdf', mime: 'application/pdf', parent: 'E' }
    ];
    expect(W.inventory(items, 'ROOT', [2021], ['S', 'E', 'nope']).map(x => [x.year, x.scoutFolder, x.subfolder, x.name]))
      .toEqual([[2021, 'Pat Q - T999', '', 'workbook.pdf'], ['tracking', 'Scout_1 - T999', '', 'proposal.pdf'], ['tracking', 'Scout_1 - T999', 'Drafts', 'draft.pdf']]);
  });
  it('reads CSV back, quotes and line breaks included', () => {
    expect(W.parseCsv(W.csv([['a', 'b,c'], ['say "hi"', 'two\nlines']]))).toEqual([['a', 'b,c'], ['say "hi"', 'two\nlines']]);
    expect(W.parseCsv('x,y\n1,')).toEqual([['x', 'y'], ['1', '']]);
  });
  it('lets a rename go ahead only for the unchanged file and a free name', () => {
    const plan = { from: 'Project Workbook.pdf', to: 'ESSPP-V1.pdf' };
    expect(W.renameCheck(plan, { name: 'Project Workbook.pdf' }, ['Workbook-V1.pdf'])).toEqual({ ok: true });
    expect(W.renameCheck(plan, { name: 'Project Workbook.pdf' }, ['esspp-v1.PDF']).ok).toBe(false);
    expect(W.renameCheck(plan, { name: 'ESSPP-V1.pdf' }, []).reason).toMatch(/already named/);
    expect(W.renameCheck(plan, { name: 'Other.pdf' }, []).reason).toMatch(/renamed since/);
    expect(W.renameCheck(plan, { name: 'Project Workbook.pdf', trashed: true }, []).ok).toBe(false);
    expect(W.renameCheck({ from: 'a', to: 'x/y.pdf' }, { name: 'a' }, []).ok).toBe(false);
    const signed = 'Pat_Q-T999_ESSPP-ApprovedAndSignedBy-AB&CD.pdf', app = 'Pat_Q-T999-Application_Workbook.pdf';
    expect(W.renameCheck({ from: signed, to: 'Pat_Q-T999_ESSPP-V2.pdf' }, { name: signed }, []).reason).toMatch(/tracker-made/);
    expect(W.renameCheck({ from: app, to: 'Pat_Q-T999_Workbook-V1.pdf' }, { name: app }, []).ok).toBe(false);
    expect(W.renameCheck({ from: 'Pat_Q-T999_ESSPP-V4.pdf', to: signed }, { name: 'Pat_Q-T999_ESSPP-V4.pdf' }, [])).toEqual({ ok: true });
  });
});
