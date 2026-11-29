/**
 * Old drive → council drive (Jim W., 2026-11-28; rules in lib/oldDrive.js). Eagle Tracker → Admin:
 *   Old drive: compare (report)          reads Settings → oldDriveFolderUrl (the previous chair's folder, shared by link)
 *                                        and its oldDriveFolders subfolders (resumable: run again until it says done),
 *                                        lists the whole council shared drive, and writes "Old Drive Compare": one row
 *                                        per Scout folder, Not there / Partly there / All there / Empty.
 *   Old drive: copy missing (ticked rows) copies each ticked row's missing files: into its paired council folder (a
 *                                        missing subfolder is created there), or, with no pair, into
 *                                        "Recovered from old drive/<old path>" at the top of the Scouts folder.
 *                                        Resumable; never overwrites, renames, moves or deletes anything.
 *   Old drive: rescan                    forgets the scan of the old folder.
 * Uses the Drive REST API (UrlFetchApp) because link-shared items need their resource key on every request.
 */
var OD_SCAN_TAB = '_Old Drive Scan';
var OD_SCAN_HEADERS = ['ID', 'Resource key', 'Name', 'Type', 'MD5', 'Parent', 'Can copy', 'Listed'];
var OD_REPORT_TAB = 'Old Drive Compare';
var OD_REPORT_HEADERS = ['Apply?', 'Status', 'Old folder', 'Old path', 'Files', 'There', 'Missing', 'Can\'t copy', 'Council folder',
  'Missing files', 'Can\'t copy (why)', 'Copies go to', 'Old folder ID', 'Result'];
var OD_STAGING = 'Recovered from old drive';
var OD_BUDGET_MS = 270000;

/** One Drive REST call. keys: [{id, resourceKey}] sent in X-Goog-Drive-Resource-Keys. -> parsed JSON */
function odFetch_(method, path, query, body, keys) {
  var q = Object.keys(query || {}).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(query[k]); }).join('&');
  var headers = { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() };
  var kh = OldDrive.keyHeader(keys);
  if (kh) headers['X-Goog-Drive-Resource-Keys'] = kh;
  var opt = { method: method, headers: headers, muteHttpExceptions: true };
  if (body) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(body); }
  for (var attempt = 0; ; attempt++) {
    var r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/' + path + (q ? '?' + q : ''), opt);
    var code = r.getResponseCode();
    if (code < 300) return JSON.parse(r.getContentText() || '{}');
    if ((code === 429 || code >= 500) && attempt < 3) { Utilities.sleep(1000 * Math.pow(2, attempt)); continue; }
    var msg = ''; try { msg = JSON.parse(r.getContentText()).error.message; } catch (e) { msg = r.getContentText().slice(0, 200); }
    throw new Error('Drive ' + code + ': ' + msg);
  }
}

/** Every child of a folder (paged). */
function odChildren_(folder) {
  var out = [], token = '';
  do {
    var q = { q: "'" + folder.id + "' in parents and trashed = false", pageSize: 1000, supportsAllDrives: true, includeItemsFromAllDrives: true,
      fields: 'nextPageToken, files(id, name, mimeType, md5Checksum, resourceKey, capabilities(canCopy))' };
    if (token) q.pageToken = token;
    var r = odFetch_('get', 'files', q, null, [folder]);
    (r.files || []).forEach(function (f) { out.push(f); });
    token = r.nextPageToken || '';
  } while (token);
  return out;
}

function odScanSheet_() {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(OD_SCAN_TAB);
  if (!sh) {
    sh = ss.insertSheet(OD_SCAN_TAB);
    sh.getRange(1, 1, 1, OD_SCAN_HEADERS.length).setValues([OD_SCAN_HEADERS]).setFontWeight('bold');
    sh.hideSheet();
  }
  return sh;
}

/** One pass of the old-folder scan. -> {done, items, folders, listed} */
function odScan_() {
  var started = Date.now(), s = getSettings_();
  var link = OldDrive.parseFolderUrl(s.oldDriveFolderUrl);
  if (!link) throw new Error('Settings → oldDriveFolderUrl: paste the old folder\'s link (Share → Copy link).');
  var sh = odScanSheet_();
  var rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, OD_SCAN_HEADERS.length).getValues() : [];
  if (!rows.length) {                                       // the chosen subfolders are the roots (parent '')
    var want = String(s.oldDriveFolders || '').split(',').map(function (x) { return x.trim().toLowerCase(); }).filter(String);
    var kids = odChildren_(link).filter(function (f) { return f.mimeType === OldDrive.FOLDER; });
    var roots = kids.filter(function (f) { return !want.length || want.indexOf(String(f.name).trim().toLowerCase()) >= 0; });
    if (!roots.length) throw new Error('None of "' + s.oldDriveFolders + '" is in the old folder (it has: ' + kids.map(function (f) { return f.name; }).join(', ') + ').');
    rows = roots.map(function (f) { return [f.id, f.resourceKey || '', f.name, f.mimeType, '', '', true, false]; });
  }
  for (var i = 0; i < rows.length && Date.now() - started < OD_BUDGET_MS; i++) {
    if (rows[i][3] !== OldDrive.FOLDER || rows[i][7] === true) continue;
    odChildren_({ id: String(rows[i][0]), resourceKey: String(rows[i][1]) }).forEach(function (f) {
      rows.push([f.id, f.resourceKey || '', f.name, f.mimeType, f.md5Checksum || '', String(rows[i][0]),
        !(f.capabilities && f.capabilities.canCopy === false), f.mimeType !== OldDrive.FOLDER]);
    });
    rows[i][7] = true;
  }
  sh.getRange(2, 1, rows.length, OD_SCAN_HEADERS.length).setValues(rows);
  var folders = rows.filter(function (r) { return r[3] === OldDrive.FOLDER; });
  var listed = folders.filter(function (r) { return r[7] === true; }).length;
  return { done: listed === folders.length, items: rows.map(function (r) {
    return { id: String(r[0]), resourceKey: String(r[1]), name: String(r[2]), mime: String(r[3]), md5: String(r[4]), parent: String(r[5]), canCopy: r[6] !== false };
  }), folders: folders.length, listed: listed };
}

/** Every item of the council shared drive the Scouts folder is in. -> {items, root (Scouts folder id), path(id)} */
function odCouncil_() {
  var root = afRoot_().getId();
  var meta = odFetch_('get', 'files/' + root, { supportsAllDrives: true, fields: 'id, driveId' });
  if (!meta.driveId) throw new Error('The Scouts folder is not in a shared drive.');
  var items = [], token = '';
  do {
    var q = { corpora: 'drive', driveId: meta.driveId, includeItemsFromAllDrives: true, supportsAllDrives: true, pageSize: 1000,
      q: 'trashed = false', fields: 'nextPageToken, files(id, name, mimeType, md5Checksum, parents)' };
    if (token) q.pageToken = token;
    var r = odFetch_('get', 'files', q);
    (r.files || []).forEach(function (f) { items.push({ id: f.id, name: f.name, mime: f.mimeType, md5: f.md5Checksum || '', parent: (f.parents || [])[0] || '' }); });
    token = r.nextPageToken || '';
  } while (token);
  var byId = {};
  items.forEach(function (x) { byId[x.id] = x; });
  var path = function (id) {
    var out = [], seen = {};
    while (byId[id] && !seen[id]) { seen[id] = true; out.unshift(byId[id].name); id = byId[id].parent; }
    return out.join(' / ');
  };
  return { items: items, root: root, path: path, byId: byId };
}

var odLink_ = function (id) { return 'https://drive.google.com/drive/folders/' + id; };
function odRich_(text, url) {
  var b = SpreadsheetApp.newRichTextValue().setText(text || '');
  return text && url ? b.setLinkUrl(url).build() : b.build();
}

function menuOldDriveReport() {
  var ui = SpreadsheetApp.getUi();
  try {
    var scan = odScan_();
    if (!scan.done) {
      ui.alert('Reading the old folder: ' + scan.listed + ' of ' + scan.folders + ' folders so far.\n\nRun "Old drive: compare (report)" again to carry on. Nothing has been copied.');
      return;
    }
    var c = odCouncil_();
    var p = OldDrive.plan(scan.items, c.items, { councilPath: c.path });
    var oldKey = {};
    scan.items.forEach(function (x) { oldKey[x.id] = x.resourceKey; });
    var list = function (xs, n) { return xs.slice(0, n).join('\n') + (xs.length > n ? '\n… ' + (xs.length - n) + ' more' : ''); };
    var data = p.units.map(function (u) {
      return [u.missing.length > 0, u.status, u.name, u.path, u.total, u.there, u.missing.length, u.blocked.length, u.pairPath,
        list(u.missing.map(function (m) { return m.name; }), 15), list(u.blocked.map(function (b) { return b.name + ': ' + b.reason; }), 10),
        OldDrive.destination(u, OD_STAGING), u.id, ''];
    });
    var ss = SpreadsheetApp.getActive();
    var sh = ss.getSheetByName(OD_REPORT_TAB) || ss.insertSheet(OD_REPORT_TAB);
    sh.clear();
    sh.getRange(1, 1, 1, OD_REPORT_HEADERS.length).setValues([OD_REPORT_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    if (data.length) {
      sh.getRange(2, 1, data.length, OD_REPORT_HEADERS.length).setValues(data);
      sh.getRange(2, 1, data.length, 1).insertCheckboxes();
      sh.getRange(2, 3, data.length, 1).setRichTextValues(p.units.map(function (u) {
        var k = oldKey[u.id];
        return [odRich_(u.name, odLink_(u.id) + (k ? '?resourcekey=' + k : ''))];
      }));
      sh.getRange(2, 9, data.length, 1).setRichTextValues(p.units.map(function (u) { return [odRich_(u.pairPath, u.pair ? odLink_(u.pair) : '')]; }));
      var COLOR = { 'Not there': '#f4cccc', 'Partly there': '#fff2cc', 'All there': '#d9ead3', 'Empty': '#eeeeee' };
      sh.getRange(2, 2, data.length, 1).setBackgrounds(p.units.map(function (u) { return [COLOR[u.status]]; }));
      sh.getRange(2, 1, data.length, OD_REPORT_HEADERS.length).setVerticalAlignment('top');
    }
    sh.autoResizeColumns(2, 8);
    var n = function (st) { return p.units.filter(function (u) { return u.status === st; }).length; };
    var files = function (k) { return p.units.reduce(function (t, u) { return t + (k === 'blocked' ? u.blocked.length : u.missing.length); }, 0); };
    ui.alert('"' + OD_REPORT_TAB + '" written: ' + p.units.length + ' folders from the old drive.\n\n' +
      'Not there: ' + n('Not there') + '\nPartly there: ' + n('Partly there') + '\nAll there: ' + n('All there') + '\nEmpty: ' + n('Empty') +
      '\n\nFiles to copy: ' + files('missing') + '\nFiles that can\'t be copied: ' + files('blocked') +
      '\n\nRows with something to copy are ticked. Untick any you don\'t want, then run "Old drive: copy missing (ticked rows)". Nothing was copied yet.');
  } catch (e) { ui.alert(e.message); }
}

/** A council folder under parentId named name (existing one reused). made: cache {parent/name: id}. */
function odFolderIn_(parentId, name, c, made) {
  var k = parentId + '/' + name;
  if (made[k]) return made[k];
  var hit = c.items.filter(function (x) { return x.parent === parentId && x.mime === OldDrive.FOLDER && x.name === name; })[0];
  var id = hit ? hit.id : odFetch_('post', 'files', { supportsAllDrives: true, fields: 'id' }, { name: name, mimeType: OldDrive.FOLDER, parents: [parentId] }).id;
  return (made[k] = id);
}

function menuOldDriveCopy() {
  if (!councilAccountOk_()) return;
  var ui = SpreadsheetApp.getUi();
  try {
    var rep = SpreadsheetApp.getActive().getSheetByName(OD_REPORT_TAB);
    if (!rep || rep.getLastRow() < 2) { ui.alert('Run "Old drive: compare (report)" first.'); return; }
    var head = rep.getRange(1, 1, 1, rep.getLastColumn()).getValues()[0].map(function (x) { return String(x).trim(); });
    var ci = function (h) { var i = head.indexOf(h); if (i < 0) throw new Error('The report has no "' + h + '" column. Run it again.'); return i; };
    var cApply = ci('Apply?'), cId = ci('Old folder ID'), cRes = ci('Result');
    var vals = rep.getRange(2, 1, rep.getLastRow() - 1, head.length).getValues();
    var ticked = [];
    vals.forEach(function (v, i) { if (v[cApply] === true && String(v[cRes]).indexOf('Done') !== 0) ticked.push(i); });
    if (!ticked.length) { ui.alert('No ticked rows left to copy.'); return; }
    if (ui.alert('Copy the missing files of ' + ticked.length + ' ticked row(s)?', 'Files go into each row\'s paired council folder, or into "' + OD_STAGING +
      '" when it has none. Nothing is overwritten, renamed, moved or deleted. Long jobs stop after ~4.5 minutes: run it again to carry on.',
      ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
    var started = Date.now();
    var scan = odScan_();
    if (!scan.done) throw new Error('The old-folder scan is not finished. Run "Old drive: compare (report)" first.');
    var c = odCouncil_();                                    // fresh: files copied by an earlier run count as there now
    var p = OldDrive.plan(scan.items, c.items, { councilPath: c.path });
    var byUnit = {};
    p.units.forEach(function (u) { byUnit[u.id] = u; });
    var made = {}, staging = null, outOfTime = false, total = 0;
    ticked.forEach(function (i) {
      var u = byUnit[String(vals[i][cId])];
      if (!u) { rep.getRange(i + 2, cRes + 1).setValue('Not in the old folder any more (run the report again)'); return; }
      if (outOfTime) return;
      var copied = 0, errors = [];
      u.missing.forEach(function (m) {
        if (outOfTime || Date.now() - started > OD_BUDGET_MS) { outOfTime = true; return; }
        try {
          var target;
          if (m.to.staging) {
            staging = staging || odFolderIn_(c.root, OD_STAGING, c, made);
            target = staging;
          } else target = m.to.folderId;
          m.to.create.forEach(function (name) { target = odFolderIn_(target, name, c, made); });
          odFetch_('post', 'files/' + m.id + '/copy', { supportsAllDrives: true, fields: 'id' }, { name: m.name, parents: [target] },
            [{ id: m.id, resourceKey: m.resourceKey }]);
          copied++; total++;
        } catch (e) { errors.push(m.name + ': ' + (e.message || e)); }
      });
      var left = u.missing.length - copied - errors.length;
      rep.getRange(i + 2, cRes + 1).setValue((left > 0 ? 'Copied ' + copied + '; ' + left + ' left: run again' : (errors.length ? 'Copied ' + copied : 'Done: copied ' + copied)) +
        (errors.length ? '; ' + errors.length + ' failed: ' + errors.slice(0, 3).join(' | ') : '') + (u.blocked.length ? '; ' + u.blocked.length + ' can\'t be copied' : ''));
    });
    ui.alert('Copied ' + total + ' file(s).' + (outOfTime ? '\n\nOut of time: run "Old drive: copy missing (ticked rows)" again to carry on.' :
      '\n\nRun "Old drive: compare (report)" again to check: copied folders should now say All there.'));
  } catch (e) { ui.alert(e.message); }
}

function menuOldDriveRescan() {
  var ui = SpreadsheetApp.getUi();
  var sh = SpreadsheetApp.getActive().getSheetByName(OD_SCAN_TAB);
  if (!sh) { ui.alert('There is no old-drive scan yet.'); return; }
  if (ui.alert('Forget the old-drive scan?', 'The next "Old drive: compare (report)" reads the old folder again.', ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
  SpreadsheetApp.getActive().deleteSheet(sh);
  ui.alert('Done. Run "Old drive: compare (report)".');
}
