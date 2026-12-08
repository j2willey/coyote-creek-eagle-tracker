/**
 * Records adapter (M1): Candidate Records on the tracking tab.
 *
 * Rows are always found by Record ID (hidden _key column), never by row
 * number. All writes run under a script lock. Structure logic lives in
 * lib/sheetModel.js.
 */
var Records = (function () {
  var memo_ = null;

  /** The tracking tab, read ONCE per request (one call); cleared by writes and withLock_. */
  function model_() {
    if (memo_) return memo_;
    var sh = getTrackingSheet_();
    var data = sh.getDataRange().getValues();
    var lastCol = data.length ? data[0].length : 0;
    var m = SheetModel.findMachineRow(data.slice(0, 15));
    if (!m) throw new Error('Tracking tab has no machine header row. Run the migration first.');
    var keyCol = data.map(function (r) { return r[m.keyCol]; });
    var names = m.map.scout_name === undefined ? [] : data.map(function (r) { return r[m.map.scout_name]; });
    // Rows a member inserted by hand (name, no key) get a Record ID so the tools can see them.
    SheetModel.missingRecordKeys(keyCol, names, null, new Date()).forEach(function (x) {
      sh.getRange(x.row + 1, m.keyCol + 1).setValue(x.id);
      keyCol[x.row] = x.id;
      data[x.row][m.keyCol] = x.id;
    });
    memo_ = { sheet: sh, machineRow: m.row, keyColIndex: m.keyCol, headers: m.map, keys: keyCol, lastCol: lastCol, names: names, data: data };
    return memo_;
  }

  function invalidate() { memo_ = null; }

  /** Returns { recordId, row (1-based), section, fields: {name: value} } or null. */
  function get(recordId) {
    var md = model_();
    var r = SheetModel.findRecordRow(md.keys, recordId);
    if (r < 0) return null;
    var vals = md.data[r];
    var fields = {};
    Object.keys(md.headers).forEach(function (name) { fields[name] = vals[md.headers[name]]; });
    return { recordId: recordId, row: r + 1, section: SheetModel.sectionForRow(md.keys, r), fields: fields };
  }

  /** Find Record IDs whose scout_email or parent_email matches (case-insensitive). */
  function findByEmail(email) {
    var md = model_();
    var e = String(email || '').trim().toLowerCase();
    if (!e) return [];
    // Only the Scout's own address signs in; parents are copied on emails (Settings parentsSignIn, Jim W. 2026-10-28).
    var who = ['scout_email'];
    try { if (getSettings_().parentsSignIn === true) who.push('parent_email'); } catch (e) {}
    var cols = who.filter(function (c) { return md.headers[c] !== undefined; });
    var data = md.data;
    var out = [];
    md.keys.forEach(function (k, r) {
      if (!SheetModel.isRecordId(k)) return;
      for (var i = 0; i < cols.length; i++) {
        if (String(data[r][md.headers[cols[i]]]).trim().toLowerCase() === e) { out.push(String(k)); return; }
      }
    });
    return out;
  }

  /** Every Candidate Record with the named fields: [{recordId, <name>: value}]. */
  function all(names) {
    var md = model_();
    var data = md.data;
    var out = [];
    md.keys.forEach(function (k, r) {
      if (!SheetModel.isRecordId(k)) return;
      var o = { recordId: String(k), section: SheetModel.sectionForRow(md.keys, r) };
      names.forEach(function (n) { o[n] = md.headers[n] === undefined ? '' : data[r][md.headers[n]]; });
      out.push(o);
    });
    return out;
  }

  /** Machine column names on the tracking tab. */
  function columns() { return Object.keys(model_().headers); }

  /** Insert a new record at the end of `sectionKey`. fields: {machineName: value}. Returns recordId. */
  function insert(sectionKey, fields) {
    var newId = withLock_(function () {
      var md = model_();
      var at = SheetModel.insertionRow(md.keys, sectionKey);
      if (at < 0) throw sectionMissing_(sectionKey);
      var id = SheetModel.makeRecordId(null, md.keys);
      // Template = an existing record row (for formats + formulas like Age).
      var tpl = -1;
      for (var i = 0; i < md.keys.length; i++) if (SheetModel.isRecordId(md.keys[i])) { tpl = i; break; }
      md.sheet.insertRowAfter(at); // new row is 1-based at+1
      var newRow = at + 1;
      if (tpl >= 0) {
        var tplRow = tpl >= at ? tpl + 2 : tpl + 1; // shifted down if it was below the insert
        var src = md.sheet.getRange(tplRow, 1, 1, md.lastCol);
        var dst = md.sheet.getRange(newRow, 1, 1, md.lastCol);
        src.copyTo(dst, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
        var f = src.getFormulasR1C1()[0];
        f.forEach(function (formula, c) { if (formula) md.sheet.getRange(newRow, c + 1).setFormulaR1C1(formula); });
      }
      clearTailFormat_(md.sheet, newRow, md.lastCol);
      Object.keys(fields || {}).forEach(function (name) {
        if (md.headers[name] === undefined) throw new Error('Unknown column: ' + name);
        if (name === '_key') throw new Error('Refusing to write _key');
        md.sheet.getRange(newRow, md.headers[name] + 1).setValue(fields[name]);
      });
      md.sheet.getRange(newRow, md.keyColIndex + 1).setValue(id);
      return id;
    });
    refreshActionDropdownsQuietly_();
    return newId;
  }

  /** Update named fields on a record. */
  function update(recordId, fields) {
    var out = withLock_(function () {
      var md = model_();
      var r = SheetModel.findRecordRow(md.keys, recordId);
      if (r < 0) throw new Error('Record not found: ' + recordId);
      Object.keys(fields).forEach(function (name) {
        if (md.headers[name] === undefined) throw new Error('Unknown column: ' + name);
        if (name === '_key') throw new Error('Refusing to write _key');
        var cell = md.sheet.getRange(r + 1, md.headers[name] + 1);
        // Name the column in any error (2026-11-17: a data-validation rejection only quoted the rule's help text).
        try { cell.setValue(fields[name]); }
        catch (e) { throw new Error('column ' + name + ' (cell ' + cell.getA1Notation() + '): ' + (e && e.message || e)); }
        readable_(cell, fields[name]);
      });
    });
    // A new EBoR date may mean a new year folder (folderPlace.js).
    var ebor = String(getSettings_().eborDateColumn || 'ebor_date');
    if (Object.prototype.hasOwnProperty.call(fields, ebor)) { placeFolderQuietly_(recordId); sortEborBooked_(); }
    return out;
  }

  /** Move a record to the end of another section (position = status). */
  function move(recordId, sectionKey) {
    var from = '';
    withLock_(function () {
      var md = model_();
      var r = SheetModel.findRecordRow(md.keys, recordId);
      if (r < 0) throw new Error('Record not found: ' + recordId);
      var at = SheetModel.topRow(md.keys, sectionKey);       // moved rows go to the TOP of the section (Jim W., 2026-10-19)
      if (at < 0) throw sectionMissing_(sectionKey);
      from = SheetModel.sectionForRow(md.keys, r);
      if (from === sectionKey) { from = ''; return; }
      md.sheet.moveRows(md.sheet.getRange(r + 1, 1), at + 1);
      // Where it landed (1-based): moving down, the rows above shift up by one.
      clearTailFormat_(md.sheet, r + 1 < at + 1 ? at : at + 1, md.lastCol);
    });
    if (from) logEvent_({ event: 'stage', recordId: recordId, from: from, to: sectionKey });   // _Events tab (statistics)
    refreshActionDropdownsQuietly_();
    placeFolderQuietly_(recordId);                            // 202x / EBoR year / Exceptions (folderPlace.js)
    if (sectionKey === 'ebor_booked') sortEborBooked_();     // EBoR Booked stays in EBoR Date order (sectionSortActions.js)
  }

  /**
   * Cells past the last used column have no formatting of their own, so a row moved or inserted under a section header
   * picks up the header's fill there (2026-11-01: column AM went orange on rows booked online). Clear it.
   */
  function clearTailFormat_(sh, row1, lastCol) {
    try {
      var max = sh.getMaxColumns();
      if (max > lastCol) sh.getRange(row1, lastCol + 1, 1, max - lastCol).setBackground(null);
    } catch (e) { console.warn('clearTailFormat_: ' + e); }
  }

  function sectionMissing_(key) {
    notifyAdmin_('Section not found: ' + key,
      'The tracking tab has no S:' + key + ' in the hidden _key column. Nothing was written.');
    return new Error('Section not found on tracking tab: ' + key);
  }

  /**
   * A value written into a cell formatted with white text and no fill is stored but can't be seen (2026-12-08: verified /
   * emailed / signed-paperwork dates looked blank on two Eagle rows; lib/cellColor.js). Reset the text color so the
   * value shows. Never throws.
   */
  function readable_(cell, value) {
    try {
      if (value == null || String(value).trim() === '') return;
      if (CellColor.hidden(cell.getFontColor(), cell.getBackground())) cell.setFontColor(null);
    } catch (e) { console.warn('readable_: ' + e); }
  }

  /** Record cells whose value can't be seen (white text, no fill): [{row (1-based), column (machine name), recordId, scout, value}]. */
  function hiddenValues() {
    var md = model_();
    if (!md.data.length) return [];
    var rng = md.sheet.getRange(1, 1, md.data.length, md.lastCol);
    var fonts = rng.getFontColors(), bgs = rng.getBackgrounds();
    var rows = [];
    md.keys.forEach(function (k, r) { if (SheetModel.isRecordId(k)) rows.push(r); });
    var nameOf = {};
    Object.keys(md.headers).forEach(function (n) { nameOf[md.headers[n]] = n; });
    var cols = Object.keys(nameOf).map(Number).filter(function (c) { return nameOf[c].charAt(0) !== '_'; });
    return CellColor.scan(md.data, fonts, bgs, rows, cols).map(function (x) {
      return { row: x.r + 1, col: x.c + 1, column: nameOf[x.c], recordId: String(md.keys[x.r]),
        scout: md.names.length ? String(md.names[x.r] || '') : '', value: md.data[x.r][x.c] };
    });
  }

  /** Make every hidden record value visible (text color reset; nothing else changes). -> the cells fixed (hiddenValues' form) */
  function unhideValues() {
    return withLock_(function () {
      var list = hiddenValues();
      var sh = model_().sheet;
      list.forEach(function (x) { sh.getRange(x.row, x.col).setFontColor(null); });
      return list;
    });
  }

  /** Problems with the sheet structure (empty list = OK). */
  function selfCheck() {
    var md = model_();
    var probs = SheetModel.validate(md.keys, md.headers, getSettings_(), ['scout_name', 'unit', 'scout_email']);
    SheetModel.orphanKeys(md.keys, md.names).forEach(function (r) {
      probs.push('Row ' + (r + 1) + ' has Record ID ' + md.keys[r] + ' but no Scout name (cells moved without the hidden key column?)');
    });
    try {
      var hid = hiddenValues();
      if (hid.length) probs.push(hid.length + ' tracking value(s) can\'t be seen (white text, no fill), e.g. row ' + hid[0].row + ' ' + hid[0].column +
        '. Run Eagle Tracker → Admin → "Show hidden tracking values".');
    } catch (e) { probs.push('Hidden-value check: ' + e.message); }
    return probs;
  }

  return { invalidate: invalidate, get: get, all: all, columns: columns, findByEmail: findByEmail, insert: insert, update: update, move: move,
    selfCheck: selfCheck, hiddenValues: hiddenValues, unhideValues: unhideValues };
})();

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Busy: could not get the script lock, try again.');
  clearMemos_();                                    // reads inside the lock see other requests' writes
  try {
    var out = fn();
    SpreadsheetApp.flush();
    return out;
  } finally {
    clearMemos_();                                  // and reads after it see this one's
    lock.releaseLock();
  }
}
