/**
 * CellColor (2026-12-08): a value the tool writes into a tracking cell must be readable. Some tracking cells carry
 * white text with no fill (old hand formatting), so a date written there by setValue (which keeps the cell's format)
 * was stored but invisible: the sheet looked blank while the Scout's log said the step was done. Pure.
 *
 * Colors are what Apps Script returns: '#rrggbb' hex (any case), '#rgb', a few names, or ''/null for "none".
 * A cell with no fill shows white, so a missing background counts as white.
 */
var CellColor = (function () {
  var NAMES = { white: '#ffffff', black: '#000000' };

  /** '#FFF', 'white', '#ffffffff' (argb) -> '#ffffff'; '' / null -> ''. */
  function norm(c) {
    var s = c == null ? '' : String(c).trim().toLowerCase();
    if (!s) return '';
    if (NAMES[s]) return NAMES[s];
    if (s.charAt(0) !== '#') s = '#' + s;
    if (/^#[0-9a-f]{3}$/.test(s)) s = '#' + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2) + s.charAt(3) + s.charAt(3);
    if (/^#[0-9a-f]{8}$/.test(s)) s = '#' + s.slice(3);       // aarrggbb
    return /^#[0-9a-f]{6}$/.test(s) ? s : '';
  }

  /** True when text in fontColor can't be seen on background (same color; no fill = white). Unknown colors: false. */
  function hidden(fontColor, background) {
    var f = norm(fontColor);
    if (!f) return false;
    var b = norm(background) || '#ffffff';
    return f === b;
  }

  function filled(v) {
    if (v instanceof Date) return !isNaN(v.getTime());
    return v != null && String(v).trim() !== '';
  }

  /**
   * Cells whose value can't be seen. values / fontColors / backgrounds: same-shape 2-D arrays (Range.getValues() etc.);
   * rows: optional list of 0-based row indexes to look at (default all); cols: optional list of 0-based column indexes.
   * -> [{r, c}] (0-based, in the arrays)
   */
  function scan(values, fontColors, backgrounds, rows, cols) {
    var out = [];
    var rr = rows || (values || []).map(function (_, i) { return i; });
    rr.forEach(function (r) {
      var row = (values || [])[r] || [];
      var cc = cols || row.map(function (_, i) { return i; });
      cc.forEach(function (c) {
        if (!filled(row[c])) return;
        if (hidden(((fontColors || [])[r] || [])[c], ((backgrounds || [])[r] || [])[c])) out.push({ r: r, c: c });
      });
    });
    return out;
  }

  return { norm: norm, hidden: hidden, scan: scan };
})();

if (typeof module !== 'undefined') module.exports = CellColor;
