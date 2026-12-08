import { describe, it, expect } from 'vitest';
import C from '../apps-script/src/lib/cellColor.js';

describe('CellColor (tracking values must be readable)', () => {
  it('normalizes the forms Apps Script returns', () => {
    expect(C.norm('#FFFFFF')).toBe('#ffffff');
    expect(C.norm('#fff')).toBe('#ffffff');
    expect(C.norm('white')).toBe('#ffffff');
    expect(C.norm('FFFFFFFF')).toBe('#ffffff');
    expect(C.norm('')).toBe('');
    expect(C.norm(null)).toBe('');
    expect(C.norm('theme')).toBe('');
  });
  it('white text with no fill, or on a white fill, is hidden', () => {
    expect(C.hidden('#ffffff', '')).toBe(true);
    expect(C.hidden('#ffffff', null)).toBe(true);
    expect(C.hidden('#FFFFFF', '#ffffff')).toBe(true);
    expect(C.hidden('#ffffff', '#93c47d')).toBe(false);   // white on the green "done" fill is readable
    expect(C.hidden('#000000', '')).toBe(false);
    expect(C.hidden('', '')).toBe(false);                 // unknown: leave it alone
    expect(C.hidden('#93c47d', '#93c47d')).toBe(true);
  });
  it('scan finds filled cells that cannot be seen, optionally limited to rows and columns', () => {
    const d = new Date(2026, 10, 13);
    const values = [['Scout_1', d, '', '*'], ['Scout_2', d, d, '']];
    const fonts = [['#000000', '#ffffff', '#ffffff', '#ffffff'], ['#000000', '#000000', '#ffffff', '#ffffff']];
    const bgs = [['#ffffff', '#ffffff', '#ffffff', '#93c47d'], ['', '', '', '']];
    expect(C.scan(values, fonts, bgs)).toEqual([{ r: 0, c: 1 }, { r: 1, c: 2 }]);
    expect(C.scan(values, fonts, bgs, [1])).toEqual([{ r: 1, c: 2 }]);
    expect(C.scan(values, fonts, bgs, null, [1])).toEqual([{ r: 0, c: 1 }]);
  });
});
