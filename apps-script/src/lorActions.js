/**
 * Letters of reference (Jim W., 2026-11-29; rules in lib/lettersOfReference.js): they are not kept after the Eagle
 * Board of Review. Eagle Tracker → Admin:
 *   Letters of reference: find (report)      asks which years (default 2020-2025), lists the whole shared drive once
 *                                            (Drive REST, fast), and writes the "Letters of Reference" tab: every
 *                                            matching file under those year folders, Delete? ticked, linked to open.
 *   Letters of reference: move ticked to trash   trashes the ticked rows' files (shared-drive trash keeps them 30
 *                                            days); the Result column says what happened. Nothing else is touched.
 */
var LOR_TAB = 'Letters of Reference';
var LOR_HEADERS = ['Delete?', 'File', 'Matched', 'Scout folder', 'Year', 'Subfolder', 'Modified', 'File ID', 'Result'];

/** The Scouts folder (scoutsFolderId; the folder above it if that points at a year folder or 202x). -> id */
function lorRootId_() {
  var s = getSettings_();
  if (!s.scoutsFolderId) throw new Error('Settings → scoutsFolderId is empty.');
  var root = DriveApp.getFolderById(s.scoutsFolderId);
  if (/^(20\d\d|20\dx)$/i.test(root.getName())) { var up = root.getParents(); if (up.hasNext()) root = up.next(); }
  return root.getId();
}

/** One Drive REST GET. -> parsed JSON */
function lorDrive_(path, query) {
  var q = Object.keys(query).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(query[k]); }).join('&');
  for (var attempt = 0; ; attempt++) {
    var r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/' + path + '?' + q,
      { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    var code = r.getResponseCode();
    if (code < 300) return JSON.parse(r.getContentText() || '{}');
    if ((code === 429 || code >= 500) && attempt < 3) { Utilities.sleep(1000 * Math.pow(2, attempt)); continue; }
    throw new Error('Drive ' + code + ': ' + r.getContentText().slice(0, 200));
  }
}

/** Every item (not trashed) of the shared drive the Scouts folder is in. */
function lorDriveItems_(rootId) {
  var meta = lorDrive_('files/' + rootId, { supportsAllDrives: true, fields: 'id, driveId' });
  if (!meta.driveId) throw new Error('The Scouts folder is not in a shared drive.');
  var items = [], token = '';
  do {
    var q = { corpora: 'drive', driveId: meta.driveId, includeItemsFromAllDrives: true, supportsAllDrives: true, pageSize: 1000,
      q: 'trashed = false', fields: 'nextPageToken, files(id, name, mimeType, parents, modifiedTime)' };
    if (token) q.pageToken = token;
    var r = lorDrive_('files', q);
    (r.files || []).forEach(function (f) { items.push({ id: f.id, name: f.name, mime: f.mimeType, parent: (f.parents || [])[0] || '', modified: f.modifiedTime || '' }); });
    token = r.nextPageToken || '';
  } while (token);
  return items;
}

function menuLettersFind() {
  var ui = SpreadsheetApp.getUi();
  try {
    var resp = ui.prompt('Letters of reference: find', 'Which EBoR year folders? (e.g. 2020-2025, or 2026)', ui.ButtonSet.OK_CANCEL);
    if (resp.getSelectedButton() !== ui.Button.OK) return;
    var ys = LettersOfReference.years(resp.getResponseText() || '2020-2025');
    if (!ys.length) ys = LettersOfReference.years('2020-2025');
    var rootId = lorRootId_();
    var rows = LettersOfReference.find(lorDriveItems_(rootId), rootId, ys);
    var ss = SpreadsheetApp.getActive();
    var sh = ss.getSheetByName(LOR_TAB) || ss.insertSheet(LOR_TAB);
    sh.clear();
    sh.getRange(1, 1, 1, LOR_HEADERS.length).setValues([LOR_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    if (rows.length) {
      sh.getRange(2, 1, rows.length, LOR_HEADERS.length).setValues(rows.map(function (r) {
        return [true, r.name, r.matched, r.scoutName, r.year, r.path, r.modified, r.id, ''];
      }));
      sh.getRange(2, 1, rows.length, 1).insertCheckboxes();
      var link = function (text, url) { var b = SpreadsheetApp.newRichTextValue().setText(text || ''); return text && url ? b.setLinkUrl(url).build() : b.build(); };
      sh.getRange(2, 2, rows.length, 1).setRichTextValues(rows.map(function (r) { return [link(r.name, 'https://drive.google.com/file/d/' + r.id + '/view')]; }));
      sh.getRange(2, 4, rows.length, 1).setRichTextValues(rows.map(function (r) { return [link(r.scoutName, r.scoutId ? 'https://drive.google.com/drive/folders/' + r.scoutId : '')]; }));
    }
    sh.autoResizeColumns(2, 6);
    ui.alert(rows.length + ' file(s) in ' + ys.join(', ') + ' whose names suggest a letter of reference, on the "' + LOR_TAB + '" tab, all ticked.\n\n' +
      'Click a name to open the file. Untick any to keep (a project\'s references, other letters), then run "Letters of reference: move ticked to trash". Nothing was deleted.');
  } catch (e) { ui.alert(e.message); }
}

function menuLettersTrash() {
  if (!councilAccountOk_()) return;
  var ui = SpreadsheetApp.getUi();
  try {
    var sh = SpreadsheetApp.getActive().getSheetByName(LOR_TAB);
    if (!sh || sh.getLastRow() < 2) { ui.alert('Run "Letters of reference: find (report)" first.'); return; }
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (x) { return String(x).trim(); });
    var cTick = head.indexOf('Delete?'), cId = head.indexOf('File ID'), cRes = head.indexOf('Result'), cName = head.indexOf('File');
    if (cTick < 0 || cId < 0 || cRes < 0) throw new Error('The tab is missing its columns. Run the report again.');
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues();
    var todo = [];
    vals.forEach(function (v, i) { if (v[cTick] === true && String(v[cId]).trim() && String(v[cRes]).indexOf('Trashed') !== 0) todo.push(i); });
    if (!todo.length) { ui.alert('No ticked files left to trash.'); return; }
    if (ui.alert('Move ' + todo.length + ' file(s) to the trash?', 'The shared drive\'s trash keeps them for 30 days, so a mistake can be restored from there.',
      ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
    var started = Date.now(), done = 0, failed = 0, left = 0;
    todo.forEach(function (i) {
      if (Date.now() - started > 270000) { left++; return; }
      var res;
      try {
        var f = DriveApp.getFileById(String(vals[i][cId]).trim());
        if (f.isTrashed()) res = 'Trashed (already)';
        else { f.setTrashed(true); res = 'Trashed ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'M/d/yyyy'); }
        done++;
      } catch (e) { res = 'ERROR: ' + (e.message || e); failed++; }
      sh.getRange(i + 2, cRes + 1).setValue(res);
    });
    adminLog_('Letters of reference: ' + done + ' file(s) moved to the trash' + (failed ? ', ' + failed + ' failed' : ''), Session.getEffectiveUser().getEmail());
    ui.alert('Moved ' + done + ' file(s) to the trash.' + (failed ? ' ' + failed + ' failed: see the Result column.' : '') +
      (left ? ' Out of time with ' + left + ' left: run it again.' : ''));
  } catch (e) { ui.alert(e.message); }
}
