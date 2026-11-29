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
});
