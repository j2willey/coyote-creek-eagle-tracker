import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Projects = require('../apps-script/src/lib/projects.js');

describe('Projects (dashboard Projects tab, 2026-11-28)', () => {
  const cur = (o) => Object.assign({ source: 'current', unit: 'T999', name: 'Scout_1', project: 'Picnic tables', beneficiary: 'Example Park' }, o);
  it('in review first, then newest approval; no date last; rows with nothing to compare are left out', () => {
    const rows = Projects.list(
      [cur({ recordId: 'R1', name: 'A', approved: '2025-03-01' }), cur({ recordId: 'R2', name: 'B', inReview: true }),
        cur({ recordId: 'R3', name: 'C', project: '', beneficiary: '' }), cur({ recordId: 'R4', name: 'D', approved: '2026-01-05' })],
      [{ source: 'eagle', name: 'E', project: 'Benches', approved: '' }, { source: 'eagle', name: 'F', project: 'Kiosk', approved: '2021-06-14' }],
      []);
    expect(rows.map(r => r.name)).toEqual(['B', 'D', 'A', 'F', 'E']);
  });
  it('a record in both places shows once; folder ids become links; junk dates are dropped', () => {
    const rows = Projects.list([cur({ recordId: 'R1', folder: 'abc' })], [{ recordId: 'R1', name: 'Scout_1', project: 'Picnic tables', source: 'eagle' }],
      [{ name: 'G', project: 'Shelves', folder: 'https://drive.google.com/drive/folders/x', approved: 'soon', source: 'closed' }]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ source: 'current', folder: 'https://drive.google.com/drive/folders/abc' });
    expect(rows[1]).toMatchObject({ folder: 'https://drive.google.com/drive/folders/x', approved: '' });
  });
});

describe('Projects.row (2026-11-29)', () => {
  it('carries the project type and description', () => {
    expect(Projects.row({ name: 'Scout_1', project: 'Benches', type: ' Benches ', desc: 'Two  cedar benches' })).toMatchObject({ type: 'Benches', desc: 'Two cedar benches' });
    expect(Projects.row({ name: 'Scout_1' })).toMatchObject({ type: '', desc: '', ebor: '' });
    expect(Projects.row({ name: 'Scout_1', ebor: '2026-05-02' }).ebor).toBe('2026-05-02');
    expect(Projects.row({ name: 'Scout_1', ebor: 'TBD' }).ebor).toBe('');
  });
});

describe('Projects.markLd (2026-11-29)', () => {
  it('marks rows whose unit (any of several) is a Lien Doan unit', () => {
    const codesOf = (u) => String(u).split(/\s+/).filter(Boolean).map(x => x.toLowerCase());
    const rows = Projects.markLd([{ unit: 'T999' }, { unit: 'C998 T997' }, { unit: '' }], ['t997'], codesOf);
    expect(rows.map(r => r.ld)).toEqual([false, true, false]);
  });
});

describe('Projects.textYmd (older archive rows hold typed dates)', () => {
  it('reads M/D/YYYY, M/D/YY and ISO', () => {
    expect(['6/14/2021', '6/14/21', '2021-06-14', '13/1/2021', 'soon'].map(Projects.textYmd)).toEqual(['2021-06-14', '2021-06-14', '2021-06-14', '', '']);
  });
});
