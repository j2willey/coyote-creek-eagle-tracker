import { describe, it, expect } from 'vitest';
import { readRows, filledRows, noAutofill, NO_AUTOFILL } from '../web/js/formRows.js';

// A tiny stand-in for the DOM: elements with children; inputs carry a value.
const input = (value) => ({ tag: 'input', value, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } });
const div = (...children) => ({
  tag: 'div', children,
  querySelectorAll() {          // depth-first, like the real one, inputs only
    const found = [];
    const walk = (n) => (n.children || []).forEach((c) => { if (c.tag === 'input') found.push(c); walk(c); });
    walk(this);
    return found;
  }
});
const KEYS = ['name', 'email', 'phone'];

describe('readRows', () => {
  it('reads plain rows in order', () => {
    const list = div(div(input('Pat Q'), input('pat@example.org'), input('555-0100')), div(input('Teddy Sample'), input(''), input('')));
    expect(readRows(list, KEYS)).toEqual([
      { name: 'Pat Q', email: 'pat@example.org', phone: '555-0100' },
      { name: 'Teddy Sample', email: '', phone: '' }
    ]);
  });

  it('ignores an element a password manager puts next to the email field', () => {
    const icon = div();                     // e.g. LastPass's icon root: no inputs of its own
    const list = div(div(input('Pat Q'), input('pat@example.org'), icon, input('555-0100')));
    expect(readRows(list, KEYS)).toEqual([{ name: 'Pat Q', email: 'pat@example.org', phone: '555-0100' }]);
  });

  it('skips list children that are not rows (no inputs)', () => {
    const list = div(div(), div(input('Pat Q'), input('pat@example.org'), input('')), div());
    expect(readRows(list, KEYS)).toEqual([{ name: 'Pat Q', email: 'pat@example.org', phone: '' }]);
  });

  it('reads a missing input as empty, never undefined', () => {
    const list = div(div(input('Pat Q')));
    expect(readRows(list, KEYS)).toEqual([{ name: 'Pat Q', email: '', phone: '' }]);
  });

  it('copes with no container', () => {
    expect(readRows(null, KEYS)).toEqual([]);
  });
});

describe('filledRows', () => {
  it('drops rows with nothing but spaces', () => {
    expect(filledRows([{ name: ' ', email: '', phone: '' }, { name: '', email: 'pat@example.org', phone: '' }]))
      .toEqual([{ name: '', email: 'pat@example.org', phone: '' }]);
  });
});

describe('noAutofill', () => {
  it('marks each input for password managers to skip', () => {
    const a = input(''), b = input('');
    noAutofill([a, b]);
    expect(a.attrs).toEqual(NO_AUTOFILL);
    expect(b.attrs['data-lpignore']).toBe('true');
  });
});
