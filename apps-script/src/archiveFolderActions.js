/**
 * Eagle Archive ↔ Scout folders (Jim W., 2026-11-28; rules in lib/archiveFolders.js). Eagle Tracker → Admin:
 *   Archive folders: match (report)   scans the EBoR year folders (resumable: run again until it says done), then
 *                                     writes the "Archive Folder Match" tab, side by side, grouped Matched / Likely /
 *                                     Ambiguous / No folder / No archive row. Only Matched rows are ticked.
 *   Archive folders: apply (link)     links each ticked row: the archive's hidden _folder_id + a link on the Scout's
 *                                     name. Never renames or moves a folder. Rows already "Linked" are skipped.
 *   Archive folders: rescan folders   forgets the scan (after folders were renamed or added in Drive).
 * The scan is kept on a hidden "_Archive Folder Scan" tab: one row per folder, with the unit found and where from
 * (folder name / file name / document). A folder name without a unit: its files' names, then the text of its
 * proposal or application PDF (2 MB or less; the Drive text reader).
 */
var AF_SCAN_TAB = '_Archive Folder Scan';
var AF_SCAN_HEADERS = ['Folder ID', 'Year', 'Folder', 'Unit', 'Unit from', 'Scanned'];
var AF_REPORT_TAB = 'Archive Folder Match';
var AF_REPORT_HEADERS = ['Apply?', 'Match', 'Archive ref', 'Eagle (archive)', 'Unit', 'Project', 'Beneficiary', 'Approved', 'EBoR',
  '‖', 'Folder', 'Name from folder', 'Unit from folder', 'Unit from', 'Year folder', 'Other candidates', 'Note', 'Folder ID', 'Result'];
var AF_BUDGET_MS = 270000;                       // ~4.5 minutes, under the 6-minute limit

/** The Scouts folder (fixing the common slip of pointing scoutsFolderId at a year folder or 202x). */
function afRoot_() {
  var s = getSettings_();
  if (!s.scoutsFolderId) throw new Error('Settings → scoutsFolderId is empty.');
  var root = DriveApp.getFolderById(s.scoutsFolderId);
  if (/^(20\d\d|20\dx)$/i.test(root.getName())) { var up = root.getParents(); if (up.hasNext()) root = up.next(); }
  return root;
}

/**
 * The Eagle Archive rows: [{ref, name, unit, project, beneficiary, address, approved, ebor, year, folderId, sheetRow}].
 * ref = the Record ID, or "#n" (n-th Eagle on the tab, top to bottom) for rows from before the tool.
 * year = the EBoR date's year, else the "<year> Eagles" section the row sits in.
 */
function afArchiveRows_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(eagleArchiveTabName_());
  if (!sh) throw new Error('There is no "' + eagleArchiveTabName_() + '" tab.');
  var h = eagleArchiveHead_(sh);
  if (!h) throw new Error('The "' + sh.getName() + '" tab has no machine header row (_key).');
  var map = h.m.map, s = getSettings_();
  var find = function (want, re) { return map[want] !== undefined ? want : Object.keys(map).filter(function (k) { return re.test(k); })[0] || ''; };
  var col = { name: find('scout_name', /^scout_name$/), unit: find('unit', /^unit$/), project: find('proj_title', /(^|\.)proj_title$/),
    beneficiary: find('beneficiary', /(^|\.)beneficiary$/), address: find('proj_address', /(^|\.)proj_address$/),
    approved: find(String(s.approvedDateColumn || ''), /(^|\.)approved_date$/), ebor: find(String(s.eborDateColumn || 'ebor_date'), /(^|\.)ebor_date$/),
    folderId: find('_folder_id', /^_folder_id$/) };
  if (!col.name) throw new Error('The "' + sh.getName() + '" tab has no scout_name column.');
  var vals = sh.getRange(1, 1, h.lastRow, h.lastCol).getValues();
  var cell = function (r, k) { return col[k] ? vals[r][map[col[k]]] : ''; };
  var ymd = function (v) { return Intake.dateKey(v) || ArchiveFolders.textYmd(v); };
  var out = [], n = 0, sectionYear = 0;
  for (var r = h.m.row + 3; r < vals.length; r++) {
    var key = String(vals[r][h.m.keyCol] || '').trim();
    if (key.indexOf('S:') === 0) { var y = /(20\d\d)/.exec(key) || /(20\d\d)/.exec(vals[r].join(' ')); sectionYear = y ? Number(y[1]) : 0; continue; }
    var name = String(cell(r, 'name') || '').trim();
    if (!name) continue;
    var hd = /^(20\d\d)(\s+eagles?)?$/i.exec(name);       // a hand-typed section heading ("2022 Eagles") from before the tool
    if (hd && !SheetModel.isRecordId(key)) { sectionYear = Number(hd[1]); continue; }
    n++;
    var ebor = ymd(cell(r, 'ebor'));
    out.push({ ref: SheetModel.isRecordId(key) ? key : '#' + n, name: name, unit: String(cell(r, 'unit') || '').trim(),
      project: String(cell(r, 'project') || '').trim(), beneficiary: String(cell(r, 'beneficiary') || '').trim(),
      address: String(cell(r, 'address') || '').trim(), approved: ymd(cell(r, 'approved')), ebor: ebor,
      year: ebor ? Number(ebor.slice(0, 4)) : sectionYear, folderId: String(cell(r, 'folderId') || '').trim(), sheetRow: r + 1 });
  }
  return { sheet: sh, head: h, col: col, rows: out };
}

function afScanSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(AF_SCAN_TAB);
  if (!sh) {
    sh = ss.insertSheet(AF_SCAN_TAB);
    sh.getRange(1, 1, 1, AF_SCAN_HEADERS.length).setValues([AF_SCAN_HEADERS]).setFontWeight('bold');
    sh.hideSheet();
  }
  return sh;
}

/** One pass of the scan. known: unit labels the district has (a document's unit must be one). -> {done, folders, scanned, years} */
function afScan_(maxYear, known) {
  var started = Date.now();
  var sh = afScanSheet_();
  var cached = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, AF_SCAN_HEADERS.length).getValues() : [];
  // Every run lists the year folders' Scout folders again (fast): renamed and deleted folders show at once; only the
  // slow unit reading is reused, for folders whose name is unchanged (ArchiveFolders.mergeScan).
  var fresh = [], it = afRoot_().getFolders();
  while (it.hasNext()) {
    var yf = it.next(), yn = yf.getName().trim();
    if (!/^20\d\d$/.test(yn) || (maxYear && Number(yn) > maxYear)) continue;
    var sub = yf.getFolders();
    while (sub.hasNext()) { var f = sub.next(); fresh.push({ id: f.getId(), year: Number(yn), name: f.getName() }); }
  }
  if (!fresh.length) throw new Error('No Scout folders found in year folders (2020, 2021, …) of the Scouts folder.');
  var rows = ArchiveFolders.mergeScan(cached, fresh);
  if (cached.length) sh.getRange(2, 1, cached.length, AF_SCAN_HEADERS.length).clearContent();
  sh.getRange(2, 1, rows.length, AF_SCAN_HEADERS.length).setValues(rows);
  var changed = true;
  for (var i = 0; i < rows.length && Date.now() - started < AF_BUDGET_MS; i++) {
    if (rows[i][5] === true) continue;
    var unit = ArchiveFolders.parseFolder(rows[i][2]).unit, from = unit ? 'folder name' : '';
    if (!unit) {
      try {
        var files = [], fit = DriveApp.getFolderById(String(rows[i][0])).getFiles();
        while (fit.hasNext() && files.length < 200) files.push(fit.next());
        for (var k = 0; k < files.length && !unit; k++) unit = ArchiveFolders.unitFromName(files[k].getName());
        if (unit) from = 'file name';
        else {
          var docs = files.filter(function (x) { return ArchiveFolders.docRank(x.getName()) >= 2 && x.getSize() <= 2 * 1048576; })
            .sort(function (a, b) { return ArchiveFolders.docRank(b.getName()) - ArchiveFolders.docRank(a.getName()); });
          for (var d = 0; d < Math.min(2, docs.length) && !unit && Date.now() - started < AF_BUDGET_MS; d++) {
            unit = ArchiveFolders.unitFromText(ocrText_(docs[d].getBlob()), known);
            if (unit) from = 'document: ' + docs[d].getName();
          }
        }
      } catch (e) { from = 'could not read the folder: ' + (e.message || e); }
    }
    rows[i][3] = unit; rows[i][4] = from; rows[i][5] = true; changed = true;
  }
  if (changed) sh.getRange(2, 1, rows.length, AF_SCAN_HEADERS.length).setValues(rows);
  var scanned = rows.filter(function (r) { return r[5] === true; }).length;
  return { done: scanned === rows.length, folders: rows.length, scanned: scanned, rows: rows };
}

function menuArchiveFolderReport() {
  var ui = SpreadsheetApp.getUi();
  try {
    var a = afArchiveRows_();
    var maxYear = a.rows.reduce(function (m, r) { return Math.max(m, r.year || 0); }, 0) || (new Date().getFullYear() - 1);
    var known = {};
    try { units_().forEach(function (u) { known[Units.label(u.code)] = true; }); } catch (e) {}
    a.rows.forEach(function (r) { var c = FolderMatch.normUnit(String(r.unit).split(/[\/,;&+]/)[0]); if (c) known[c.toUpperCase()] = true; });
    var scan = afScan_(maxYear, Object.keys(known));
    if (!scan.done) {
      ui.alert('Scanning the year folders: ' + scan.scanned + ' of ' + scan.folders + ' folders read so far (reading documents for a unit takes time).\n\n' +
        'Run "Archive folders: match (report)" again to carry on. Nothing has been linked.');
      return;
    }
    var folders = scan.rows.map(function (r) {
      var p = ArchiveFolders.parseFolder(r[2]);
      return { id: String(r[0]), year: Number(r[1]), folderName: String(r[2]), name: p.name, unit: String(r[3] || ''), unitSource: String(r[4] || '') };
    });
    var res = ArchiveFolders.match(folders, a.rows);
    var nice = ArchiveFolders.niceYmd;
    var data = res.map(function (x) {
      var r = x.row, f = x.folder;
      var linked = r && f && r.folderId === f.id;
      return [ArchiveFolders.preTick(x) && !linked, x.group + (linked ? ' (already linked)' : ''), r ? r.ref : '', r ? r.name : '', r ? r.unit : '',
        r ? r.project : '', r ? r.beneficiary : '', r ? nice(r.approved) : '', r ? nice(r.ebor) : (r && r.year ? String(r.year) : ''), '',
        f ? f.folderName : '', f ? f.name : '', f ? f.unit : '', f ? f.unitSource : '', f ? f.year : '',
        x.candidates.map(ArchiveFolders.candidateText).join('\n'), x.note, f ? f.id : '', linked ? 'Linked' : ''];
    });
    var ss = SpreadsheetApp.getActive();
    var sh = ss.getSheetByName(AF_REPORT_TAB) || ss.insertSheet(AF_REPORT_TAB);
    sh.clear();
    sh.getRange(1, 1, 1, AF_REPORT_HEADERS.length).setValues([AF_REPORT_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    if (data.length) {
      sh.getRange(2, 1, data.length, AF_REPORT_HEADERS.length).setValues(data);
      sh.getRange(2, 1, data.length, 1).insertCheckboxes();
      var fc = AF_REPORT_HEADERS.indexOf('Folder') + 1;
      sh.getRange(2, fc, data.length, 1).setRichTextValues(res.map(function (x) {
        var t = x.folder ? x.folder.folderName : '';
        var b = SpreadsheetApp.newRichTextValue().setText(t);
        return [t ? b.setLinkUrl('https://drive.google.com/drive/folders/' + x.folder.id).build() : b.build()];
      }));
      var COLOR = { 'Matched': '#d9ead3', 'Likely': '#fff2cc', 'Ambiguous': '#fce5cd', 'No folder': '#eeeeee', 'No archive row': '#eeeeee' };
      sh.getRange(2, 2, data.length, 1).setBackgrounds(res.map(function (x) { return [COLOR[x.group]]; }));
      sh.getRange(2, AF_REPORT_HEADERS.indexOf('‖') + 1, data.length, 1).setBackground('#999999');
    }
    sh.setColumnWidth(AF_REPORT_HEADERS.indexOf('‖') + 1, 8);
    sh.autoResizeColumns(2, 8);
    var count = function (g) { return res.filter(function (x) { return x.group === g; }).length; };
    ui.alert('"' + AF_REPORT_TAB + '" written: ' + a.rows.length + ' archived Eagles, ' + folders.length + ' folders.\n\n' +
      'Matched (ticked): ' + count('Matched') + '\nLikely (ticked unless the unit or spelling differs): ' + count('Likely') + '\nAmbiguous: ' + count('Ambiguous') +
      '\nEagles with no folder: ' + count('No folder') + '\nFolders with no archive row: ' + count('No archive row') +
      '\n\nReview it: tick or untick rows; for an Ambiguous or unmatched folder, type the Eagle\'s Archive ref (e.g. #14) and tick it. ' +
      'Then run "Archive folders: apply (link)". Nothing was linked, renamed or moved.');
  } catch (e) { ui.alert(e.message); }
}

function menuArchiveFolderApply() {
  if (!councilAccountOk_()) return;
  var ui = SpreadsheetApp.getUi();
  try {
    var rep = SpreadsheetApp.getActive().getSheetByName(AF_REPORT_TAB);
    if (!rep || rep.getLastRow() < 2) { ui.alert('Run "Archive folders: match (report)" first.'); return; }
    var head = rep.getRange(1, 1, 1, rep.getLastColumn()).getValues()[0].map(function (x) { return String(x).trim(); });
    var c = {};
    ['Apply?', 'Archive ref', 'Eagle (archive)', 'Folder ID', 'Result'].forEach(function (k) {
      c[k] = head.indexOf(k);
      if (c[k] < 0) throw new Error('The report has no "' + k + '" column. Run the report again.');
    });
    var vals = rep.getRange(2, 1, rep.getLastRow() - 1, head.length).getValues();
    var todo = [];
    vals.forEach(function (v, i) {
      if (v[c['Apply?']] === true && String(v[c['Result']]).indexOf('Linked') !== 0) todo.push(i);
    });
    if (!todo.length) { ui.alert('No ticked rows left to link.'); return; }
    if (ui.alert('Link ' + todo.length + ' ticked row(s)?', 'Each archived Eagle gets its folder: a link on the name on the "' + eagleArchiveTabName_() +
      '" tab. No folder is renamed or moved.', ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
    var results = {}, done = 0, problems = 0;
    withLock_(function () {
      var a = afArchiveRows_(), sh = a.sheet, m = a.head.m;
      if (!a.col.folderId) {                                   // add the hidden _folder_id column at the right end
        var at = sh.getLastColumn() + 1;
        sh.getRange(m.row + 1, at).setValue('_folder_id');
        sh.getRange(m.row + 2, at).setValue('_folder_id');
        a = afArchiveRows_();
      }
      var byRef = {};
      a.rows.forEach(function (r) { byRef[r.ref] = r; });
      var nameCol = a.head.m.map[a.col.name] + 1, idCol = a.head.m.map[a.col.folderId] + 1;
      todo.forEach(function (i) {
        var v = vals[i], ref = String(v[c['Archive ref']]).trim(), fid = String(v[c['Folder ID']]).trim();
        try {
          if (!ref) throw new Error('no Archive ref');
          if (!fid) throw new Error('no Folder ID');
          var r = byRef[ref];
          if (!r) throw new Error('Archive ref ' + ref + ' not found (run the report again)');
          var shown = String(v[c['Eagle (archive)']]).trim();
          if (shown && shown !== r.name) throw new Error('the archive changed (' + ref + ' is now ' + r.name + '); run the report again');
          var url = DriveApp.getFolderById(fid).getUrl();
          sh.getRange(r.sheetRow, idCol).setValue(fid);
          sh.getRange(r.sheetRow, nameCol).setRichTextValue(SpreadsheetApp.newRichTextValue().setText(r.name).setLinkUrl(url).build());
          results[i] = 'Linked'; done++;
        } catch (e) { results[i] = 'ERROR: ' + (e.message || e); problems++; }
      });
    });
    todo.forEach(function (i) { rep.getRange(i + 2, c['Result'] + 1).setValue(results[i] || ''); });
    ui.alert('Linked ' + done + (problems ? '; ' + problems + ' problem(s): see the Result column' : '') + '.');
  } catch (e) { ui.alert(e.message); }
}

/**
 * Archive folders: fix units in folder names (2026-11-28). Every folder linked from the Eagle Archive: keep the folder's
 * own name part, set " - <unit>" to the archive row's unit (ArchiveFolders.fixUnitName). Asks first; each rename is logged
 * on the "Archive Folder Renames" tab (old name kept, so any can be undone by hand). Resumable: re-run skips fixed ones.
 */
var AF_RENAMES_TAB = 'Archive Folder Renames';
function menuArchiveFolderUnits() {
  if (!councilAccountOk_()) return;
  var ui = SpreadsheetApp.getUi();
  try {
    var started = Date.now();
    var a = afArchiveRows_();
    var linked = a.rows.filter(function (r) { return r.folderId && r.unit; });
    if (!linked.length) { ui.alert('No Eagle Archive rows are linked to a folder yet. Run "Archive folders: apply" first.'); return; }
    var todo = [], gone = 0;
    linked.forEach(function (r) {
      if (Date.now() - started > 120000) return;
      try {
        var f = DriveApp.getFolderById(r.folderId), cur = f.getName(), to = ArchiveFolders.fixUnitName(cur, r.unit);
        if (to) todo.push({ f: f, id: r.folderId, from: cur, to: to });
      } catch (e) { gone++; }
    });
    if (!todo.length) { ui.alert('Every linked folder already ends with the archive\'s unit.' + (gone ? ' (' + gone + ' linked folder(s) could not be opened.)' : '')); return; }
    if (ui.alert('Rename ' + todo.length + ' folder(s)?', todo.slice(0, 12).map(function (x) { return x.from + '  →  ' + x.to; }).join('\n') +
      (todo.length > 12 ? '\n… ' + (todo.length - 12) + ' more' : '') + '\n\nThe old names are kept on the "' + AF_RENAMES_TAB + '" tab.',
      ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
    var ss = SpreadsheetApp.getActive(), log = ss.getSheetByName(AF_RENAMES_TAB);
    if (!log) { log = ss.insertSheet(AF_RENAMES_TAB); log.getRange(1, 1, 1, 4).setValues([['When', 'Folder ID', 'Old name', 'New name']]).setFontWeight('bold'); }
    var done = [], failed = 0;
    todo.forEach(function (x) {
      if (Date.now() - started > AF_BUDGET_MS) return;
      try { x.f.setName(x.to); done.push([new Date(), x.id, x.from, x.to]); } catch (e) { failed++; }
    });
    if (done.length) log.getRange(log.getLastRow() + 1, 1, done.length, 4).setValues(done);
    ui.alert('Renamed ' + done.length + ' folder(s)' + (failed ? '; ' + failed + ' failed' : '') + (done.length + failed < todo.length ? '. Out of time: run it again to carry on' : '') +
      '.\n\nRun "Archive folders: rescan folders" before the next match report, so it sees the new names.');
  } catch (e) { ui.alert(e.message); }
}

function menuArchiveFolderRescan() {
  var ui = SpreadsheetApp.getUi();
  var sh = SpreadsheetApp.getActive().getSheetByName(AF_SCAN_TAB);
  if (!sh) { ui.alert('There is no folder scan yet.'); return; }
  if (ui.alert('Forget the folder scan?', 'The next "Archive folders: match (report)" reads the year folders again (documents too, which takes a few runs).',
    ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
  SpreadsheetApp.getActive().deleteSheet(sh);
  ui.alert('Done. Run "Archive folders: match (report)".');
}

/**
 * Old drive: place recovered Eagle folders (2026-11-28). The Scout folders the old-drive copy put in
 * "Recovered from old drive/Eagles/<year>/" move into the council year folder (created when missing; the archive's
 * EBoR year when matched), renamed "<name> - <unit>" with the unit from the Eagle Archive (else from their files).
 * Skipped: names with "not Coyote Creek", no unit found, or the year folder already has a folder for that Scout.
 * Asks first with a preview; each move is logged on the "Archive Folder Renames" tab. Then run Archive folders: match.
 */
function menuPlaceRecoveredEagles() {
  if (!councilAccountOk_()) return;
  var ui = SpreadsheetApp.getUi();
  try {
    var started = Date.now(), root = afRoot_();
    var it = root.getFoldersByName(OD_STAGING);
    if (!it.hasNext()) { ui.alert('There is no "' + OD_STAGING + '" folder.'); return; }
    var eit = it.next().getFoldersByName('Eagles');
    if (!eit.hasNext()) { ui.alert('There is no "' + OD_STAGING + '/Eagles" folder.'); return; }
    var folders = [], yit = eit.next().getFolders();
    while (yit.hasNext()) {
      var yf = yit.next(), y = /(20\d\d)/.exec(yf.getName());
      if (!y) continue;
      var sit = yf.getFolders();
      while (sit.hasNext()) { var f = sit.next(); folders.push({ f: f, id: f.getId(), name: f.getName(), year: Number(y[1]) }); }
    }
    if (!folders.length) { ui.alert('No Scout folders in "' + OD_STAGING + '/Eagles/<year>".'); return; }
    var a = afArchiveRows_();
    var known = {};
    try { units_().forEach(function (u) { known[Units.label(u.code)] = true; }); } catch (e) {}
    a.rows.forEach(function (r) { var c = FolderMatch.normUnit(String(r.unit).split(/[\/,;&+]/)[0]); if (c) known[c.toUpperCase()] = true; });
    var res = ArchiveFolders.match(folders.map(function (x) { var p = ArchiveFolders.parseFolder(x.name); return { id: x.id, name: p.name, unit: p.unit, year: x.year }; }), a.rows);
    var byId = {};
    res.forEach(function (x) { if (x.folder) byId[x.folder.id] = x; });
    var yearFolder = {}, targets = {};
    var yearOf = function (year) {                            // the council year folder (null when missing)
      if (yearFolder[year] !== undefined) return yearFolder[year];
      var yi = root.getFoldersByName(String(year)), yf2 = yi.hasNext() ? yi.next() : null;
      targets[year] = [];
      if (yf2) { var ci = yf2.getFolders(); while (ci.hasNext()) targets[year].push(ci.next().getName()); }
      return (yearFolder[year] = yf2);
    };
    var plan = folders.map(function (x) {
      var m = byId[x.id] || null, fileUnit = '';
      if (!(m && m.row && m.row.unit) && !ArchiveFolders.parseFolder(x.name).unit) {
        try {
          var fi = x.f.getFiles(), files = [];
          while (fi.hasNext() && files.length < 200) files.push(fi.next());
          for (var k = 0; k < files.length && !fileUnit; k++) fileUnit = ArchiveFolders.unitFromName(files[k].getName());
          var docs = files.filter(function (d) { return ArchiveFolders.docRank(d.getName()) >= 2 && d.getSize() <= 2 * 1048576; });
          for (var d = 0; d < Math.min(2, docs.length) && !fileUnit && Date.now() - started < 150000; d++) fileUnit = ArchiveFolders.unitFromText(ocrText_(docs[d].getBlob()), Object.keys(known));
        } catch (e) {}
      }
      var guessYear = Number(m && m.row && m.row.year) || x.year;
      yearOf(guessYear);
      return { x: x, p: ArchiveFolders.placeRecovered(x, m, fileUnit, targets) };
    });
    var moves = plan.filter(function (q) { return q.p.move; }), stays = plan.filter(function (q) { return !q.p.move; });
    if (!moves.length) { ui.alert('Nothing to move.\n\n' + stays.map(function (q) { return q.x.name + ': ' + q.p.why; }).join('\n')); return; }
    var lines = moves.slice(0, 15).map(function (q) { return q.x.name + '  →  ' + q.p.year + ' / ' + q.p.newName + '   [' + q.p.why + ']'; });
    if (ui.alert('Move ' + moves.length + ' folder(s)?', lines.join('\n') + (moves.length > 15 ? '\n… ' + (moves.length - 15) + ' more' : '') +
      (stays.length ? '\n\nLeft where they are (' + stays.length + '):\n' + stays.slice(0, 10).map(function (q) { return q.x.name + ': ' + q.p.why; }).join('\n') : '') +
      '\n\nEach move is logged on the "' + AF_RENAMES_TAB + '" tab.', ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
    var ss = SpreadsheetApp.getActive(), log = ss.getSheetByName(AF_RENAMES_TAB);
    if (!log) { log = ss.insertSheet(AF_RENAMES_TAB); log.getRange(1, 1, 1, 4).setValues([['When', 'Folder ID', 'Old name', 'New name']]).setFontWeight('bold'); }
    var done = [], failed = [];
    moves.forEach(function (q) {
      if (Date.now() - started > AF_BUDGET_MS) return;
      try {
        var target = yearOf(q.p.year) || (yearFolder[q.p.year] = root.createFolder(String(q.p.year)));
        if (q.p.newName !== q.x.name) q.x.f.setName(q.p.newName);
        q.x.f.moveTo(target);
        done.push([new Date(), q.x.id, OD_STAGING + '/Eagles/' + q.x.year + '/' + q.x.name, q.p.year + '/' + q.p.newName]);
      } catch (e) { failed.push(q.x.name + ': ' + (e.message || e)); }
    });
    if (done.length) log.getRange(log.getLastRow() + 1, 1, done.length, 4).setValues(done);
    ui.alert('Moved ' + done.length + ' folder(s).' + (failed.length ? '\nFailed: ' + failed.join('; ') : '') +
      (done.length + failed.length < moves.length ? '\nOut of time: run it again to carry on.' : '') +
      '\n\nNext: Archive folders: match (report), then apply, to link them to the Eagle Archive.');
  } catch (e) { ui.alert(e.message); }
}
