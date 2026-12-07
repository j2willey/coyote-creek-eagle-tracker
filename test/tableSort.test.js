import { describe, it, expect } from 'vitest';
import { sortTable, filterRows, filterColumns, cellKey, unitCode, tableView, checkCell } from '../web/js/tableSort.js';

const col = (rows, i = 0) => rows.map(r => r[i]);

describe('tableSort (Units page sheet tables, 2026-11-28)', () => {
  it('dates in date order, with times; empty last both ways', () => {
    const rows = [['11/23/2026 14:05:00'], [''], ['1/4/2027'], ['11/23/2026 9:30:00'], ['2026-10-01']];
    expect(col(sortTable(rows, 0, 1))).toEqual(['2026-10-01', '11/23/2026 9:30:00', '11/23/2026 14:05:00', '1/4/2027', '']);
    expect(col(sortTable(rows, 0, -1))).toEqual(['1/4/2027', '11/23/2026 14:05:00', '11/23/2026 9:30:00', '2026-10-01', '']);
  });
  it('times of day, weekdays and numbers in their own order', () => {
    expect(col(sortTable([['7:30 PM'], ['10:00 AM'], ['7:00 PM'], ['19:15']], 0))).toEqual(['10:00 AM', '7:00 PM', '19:15', '7:30 PM']);
    expect(col(sortTable([['Sunday'], ['Monday'], ['Thursday'], ['Tuesdays']], 0))).toEqual(['Monday', 'Tuesdays', 'Thursday', 'Sunday']);
    expect(col(sortTable([['110'], ['9'], ['1,200']], 0))).toEqual(['9', '110', '1,200']);
  });
  it('units: T41 before T964; text ignores case; ties keep sheet order', () => {
    expect(col(sortTable([['T964'], ['T41'], ['C917'], ['T41']], 0, 1, true))).toEqual(['C917', 'T41', 'T41', 'T964']);
    const rows = [['b', 1], ['A', 2], ['a', 3]];
    expect(sortTable(rows, 0).map(r => r[1])).toEqual([2, 3, 1]);
    expect(cellKey('  ')).toBeNull();
  });
  it('filter: every word, any cell, case ignored', () => {
    const rows = [['T999', 'Tuesday', 'Fellowship Hall'], ['C917', 'Tuesday', 'Library']];
    expect(filterRows(rows, 'tuesday hall')).toEqual([rows[0]]);
    expect(filterRows(rows, ' ')).toEqual(rows);
  });
  it('unit codes match the server (Units.code)', () => {
    expect(['Troop 0999', 'T999', 'c 917', 'Crew 917', 'Pack 1', 'x'].map(unitCode)).toEqual(['t999', 't999', 'c917', 'c917', 'p1', '']);
  });
});

describe('filterColumns (Projects tab, 2026-11-28)', () => {
  const rows = [['T999', 'Scout_1', 'Picnic tables'], ['T998', 'Scout_2', 'Picnic shelter'], ['T999', 'Scout_3', 'Book shelves']];
  it('each column narrows by its own words', () => {
    expect(filterColumns(rows, ['t999', '', 'picnic'])).toEqual([rows[0]]);
    expect(filterColumns(rows, ['', '', 'shel'])).toEqual([rows[1], rows[2]]);
    expect(filterColumns(rows, ['', '', ''])).toBe(rows);
  });
});

describe('tableView / checkCell (Unit Info display, 2026-12-06)', () => {
  it('Unit Info: hides Unit Code and Unit Name, marks Under Review and Lien Doan as checks', () => {
    const h = ['Unit', 'Unit Name', 'Unit Code', 'Unit Type', 'Unit Number', 'Under Review', 'Lien Doan', 'Unit Notes'];
    const v = tableView('info', h);
    expect(v.cols.map(i => h[i])).toEqual(['Unit', 'Unit Type', 'Unit Number', 'Under Review', 'Lien Doan', 'Unit Notes']);
    expect([...v.checks].map(i => h[i])).toEqual(['Under Review', 'Lien Doan']);
    expect(v.wrap).toBe(true);
  });
  it('other tables show every column', () => {
    expect(tableView('key3', ['Unit', 'Unit Name'])).toEqual({ cols: [0, 1], checks: new Set(), wrap: false });
  });
  it('TRUE is a check, FALSE and empty are blank', () => {
    expect([checkCell('TRUE'), checkCell('true'), checkCell('FALSE'), checkCell(''), checkCell(null), checkCell('maybe')])
      .toEqual(['✓', '✓', '', '', '', 'maybe']);
  });
});
