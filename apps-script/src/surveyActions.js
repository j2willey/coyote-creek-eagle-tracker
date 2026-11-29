/**
 * Workbook survey (Jim W., 2026-11-29; temporary; rules in lib/workbookSurvey.js). Three Admin menu items:
 *
 * 1. Export inventory (read-only).
 * Eagle Tracker → Admin → Workbook survey: export inventory. Writes two CSV files at the top of the Scouts folder
 * (replaced on each run), for a survey done outside the tool:
 *   Workbook Survey Inventory.csv   every file in the 2020-2026 year folders (path, size, modified, MD5, id)
 *   Workbook Survey Records.csv     each linked folder's record: tracking tab and Eagle Archive (name, unit, project
 *                                   title, Proposal approved, EBoR date, stage)
 *   In-process Scouts' folders outside the year folders are listed too, with year "tracking".
 *   Changes nothing else in Drive or the sheet.
 *
 * 2. Import results. Reads two CSV files that the survey put at the top of the Scouts folder:
 *   Workbook Survey Results.csv  folder_id + the survey columns (WorkbookSurvey.COLUMNS) and the proposal/workbook file
 *                                ids. Writes those columns on the tracking tab and the Eagle Archive tab for every row
 *                                whose _folder_id matches (columns added at the right end when missing; other rows and
 *                                columns untouched).
 *   Workbook Survey Renames.csv  the proposed renames. Rebuilt as the "Workbook Survey Renames" tab, one checkbox each;
 *                                renames already marked done there are kept.
 *   Changes nothing in Drive.
 *
 * 1b. Pack files for analysis. Reads "Workbook Survey Picks.csv" (file_id, size) from the top of the Scouts folder and
 *   copies those files, a few at a time, into zip files ("survey-pack-001.zip" ...) in a "Workbook Survey Packs"
 *   folder there, so the survey can fetch them in a few large pieces. Runs about 5 minutes, then carries on by
 *   itself (a one-time trigger) until done. Files over 45 MB are listed in "too-big.txt" in that folder instead.
 *   Reads the originals only. "Workbook survey: remove packs" trashes the Packs folder afterwards.
 *
 * 3. Apply checked renames. For each checked row of that tab with no Result yet: renames the file in Drive, keeping
 *   its Modified date, unless it was renamed or trashed since the survey or the new name is taken in its folder.
 *   Writes the outcome in Result. Stops before Apps Script's time limit: run it again for the rest.
 */
var SURVEY_RENAME_TAB = 'Workbook Survey Renames';
var SURVEY_YEARS = [2020, 2021, 2022, 2023, 2024, 2025, 2026];

function surveyDrive_(path, query) {
  var q = Object.keys(query).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(query[k]); }).join('&');
  for (var attempt = 0; ; attempt++) {
    var r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/' + path + '?' + q,
      { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    var code = r.getResponseCode(), body = r.getContentText();
    if (code < 300) return JSON.parse(body || '{}');
    var limited = code === 429 || code >= 500 || (code === 403 && /rate ?limit/i.test(body));
    if (limited && attempt < 5) { Utilities.sleep(Math.min(32000, 2000 * Math.pow(2, attempt)) + Math.floor(Math.random() * 1000)); continue; }
    throw new Error('Drive ' + code + ': ' + body.slice(0, 200));
  }
}

/** The Scouts folder (one level up if Settings points at a year folder). */
function surveyRoot_() {
  var s = getSettings_();
  if (!s.scoutsFolderId) throw new Error('Settings → scoutsFolderId is empty.');
  var root = DriveApp.getFolderById(s.scoutsFolderId);
  if (/^(20\d\d|20\dx)$/i.test(root.getName())) { var up = root.getParents(); if (up.hasNext()) root = up.next(); }
  return root;
}

function surveyCsv_(root, name) {
  var it = root.getFilesByName(name);
  if (!it.hasNext()) throw new Error('"' + name + '" is not at the top of the Scouts folder.');
  return WorkbookSurvey.parseCsv(it.next().getBlob().getDataAsString('UTF-8'));
}

/** CSV rows with a header -> [{header: value}]. */
function surveyObjects_(rows) {
  var head = rows[0] || [];
  return rows.slice(1).filter(function (r) { return r.join('').trim(); })
    .map(function (r) { var o = {}; head.forEach(function (h, i) { o[h] = r[i] === undefined ? '' : r[i]; }); return o; });
}

/** Writes the survey columns on one tab (tracking or Eagle Archive) for rows whose _folder_id is in byFolder. -> rows written */
function surveyWriteTab_(sh, byFolder) {
  var top = sh.getRange(1, 1, Math.min(15, sh.getLastRow()), sh.getLastColumn()).getValues();
  var m = SheetModel.findMachineRow(top);
  if (!m) throw new Error('The "' + sh.getName() + '" tab has no machine header row (_key).');
  if (m.map._folder_id === undefined) throw new Error('The "' + sh.getName() + '" tab has no _folder_id column.');
  var missing = WorkbookSurvey.COLUMNS.filter(function (c) { return m.map[c.name] === undefined; });
  if (missing.length) {
    var last = sh.getLastColumn();
    sh.insertColumnsAfter(last, missing.length);
    sh.getRange(m.row + 1, last + 1, 1, missing.length).setValues([missing.map(function (c) { return c.name; })]);
    sh.getRange(m.row + 2, last + 1, 1, missing.length).setValues([missing.map(function (c) { return c.label; })]).setFontWeight('bold');
    if (m.row > 0) sh.getRange(m.row, last + 1).setValue('Workbook survey');
    sh.showColumns(last + 1, missing.length);
    m = SheetModel.findMachineRow(sh.getRange(1, 1, Math.min(15, sh.getLastRow()), sh.getLastColumn()).getValues());
  }
  var first = m.row + 4, lastRow = sh.getLastRow();          // 1-based: first row below group/machine/header/filter rows
  if (lastRow < first) return 0;
  var n = lastRow - first + 1;
  var folders = sh.getRange(first, m.map._folder_id + 1, n, 1).getValues();
  var written = 0;
  var cols = WorkbookSurvey.COLUMNS.map(function (c) { return { c: c, col: m.map[c.name] + 1 }; });
  var data = cols.map(function (x) {                          // non-text cells (a typed number) read as null: keep them as text
    var rg = sh.getRange(first, x.col, n, 1), rich = rg.getRichTextValues(), shown = rg.getDisplayValues();
    return rich.map(function (row, i) { return [row[0] || SpreadsheetApp.newRichTextValue().setText(shown[i][0]).build()]; });
  });
  for (var i = 0; i < n; i++) {
    var res = byFolder[String(folders[i][0] || '').trim()];
    if (!res) continue;
    written++;
    cols.forEach(function (x, k) {
      var v = String(res[x.c.name] || ''), id = x.c.name === 'survey_proposal' ? res.proposal_id : x.c.name === 'survey_workbook' ? res.workbook_id : '';
      var b = SpreadsheetApp.newRichTextValue().setText(v);
      if (v && id) b = b.setLinkUrl('https://drive.google.com/file/d/' + id + '/view');
      data[k][i][0] = b.build();
    });
  }
  cols.forEach(function (x, k) { sh.getRange(first, x.col, n, 1).setRichTextValues(data[k]); });
  return written;
}

function menuWorkbookSurveyImport() {
  var ui = SpreadsheetApp.getUi();
  try {
    var root = surveyRoot_();
    var results = surveyObjects_(surveyCsv_(root, 'Workbook Survey Results.csv'));
    var renames = surveyObjects_(surveyCsv_(root, 'Workbook Survey Renames.csv'));
    var byFolder = {};
    results.forEach(function (r) { if (r.folder_id) byFolder[r.folder_id] = r; });
    var msg = withLock_(function () {
      var t = surveyWriteTab_(getTrackingSheet_(), byFolder), a = 0;
      var arch = SpreadsheetApp.getActive().getSheetByName(eagleArchiveTabName_());
      if (arch) a = surveyWriteTab_(arch, byFolder);

      // The renames tab: keep the outcome of renames already done; everything else comes fresh from the CSV.
      var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(SURVEY_RENAME_TAB), done = {};
      var head = ['Rename?', 'Scout folder', 'Current name', 'New name', 'Kind', 'Proposal approved', 'Result', 'file_id'];
      if (sh) {
        var old = sh.getDataRange().getValues(), h = old[0];
        // keyed by file and new name: a later plan may rename the same file again (e.g. back to a tracker-made name)
        old.slice(1).forEach(function (r) {
          var res = String(r[h.indexOf('Result')] || '');
          if (/^renamed/.test(res)) done[r[h.indexOf('file_id')] + '|' + r[h.indexOf('New name')]] = r;
        });
        sh.clear();
      } else sh = ss.insertSheet(SURVEY_RENAME_TAB);
      var rows = Object.keys(done).map(function (k) { return [false].concat(done[k].slice(1)); });
      renames.forEach(function (r) {
        if (!done[r.file_id + '|' + r.to]) rows.push([true, r.scout_folder, r.from, r.to, r.kind, r.approved, '', r.file_id]);
      });
      sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#f3f3f3');
      if (rows.length) {
        sh.getRange(2, 1, rows.length, head.length).setValues(rows);
        sh.getRange(2, 1, rows.length, 1).insertCheckboxes();
        sh.getRange(2, 3, rows.length, 1).setRichTextValues(rows.map(function (r) {
          return [SpreadsheetApp.newRichTextValue().setText(String(r[2])).setLinkUrl('https://drive.google.com/file/d/' + r[7] + '/view').build()];
        }));
      }
      sh.setFrozenRows(1);
      sh.hideColumns(head.length);
      sh.autoResizeColumns(2, head.length - 2);
      return 'Survey columns written on ' + t + ' tracking rows and ' + a + ' Eagle Archive rows. ' + rows.length +
        ' rows are on the "' + SURVEY_RENAME_TAB + '" tab (new renames checked; renames already done kept, unchecked). Nothing in Drive changed: untick any you don\'t want, then run "Workbook survey: apply checked renames".';
    });
    ui.alert(msg);
  } catch (e) { ui.alert(e.message); }
}

function menuWorkbookSurveyApplyRenames() {
  var ui = SpreadsheetApp.getUi();
  var sh = SpreadsheetApp.getActive().getSheetByName(SURVEY_RENAME_TAB);
  if (!sh) { ui.alert('Run "Workbook survey: import results" first.'); return; }
  var start = Date.now(), ok = 0, skipped = 0, left = 0;
  try {
    var vals = sh.getDataRange().getValues(), h = vals[0];
    var c = { check: h.indexOf('Rename?'), from: h.indexOf('Current name'), to: h.indexOf('New name'), result: h.indexOf('Result'), id: h.indexOf('file_id') };
    for (var i = 1; i < vals.length; i++) {
      var r = vals[i];
      if (r[c.check] !== true || String(r[c.result] || '').trim() || !r[c.id]) continue;
      if (Date.now() - start > 270000) { left++; continue; }
      var out;
      try {
        var f = surveyDrive_('files/' + r[c.id], { supportsAllDrives: true, fields: 'id, name, parents, modifiedTime, trashed' });
        var parent = (f.parents || [])[0], taken = [];
        if (parent) {
          var sib = surveyDrive_('files', { supportsAllDrives: true, includeItemsFromAllDrives: true, pageSize: 1000, fields: 'files(name)',
            q: "'" + parent + "' in parents and trashed = false" });
          taken = (sib.files || []).filter(function (x) { return x.name !== f.name; }).map(function (x) { return x.name; });
        }
        var chk = WorkbookSurvey.renameCheck({ from: r[c.from], to: r[c.to] }, f, taken);
        if (!chk.ok) { out = 'skipped: ' + chk.reason; skipped++; }
        else {
          surveyDrivePatch_(f.id, { name: String(r[c.to]).trim(), modifiedTime: f.modifiedTime });
          out = 'renamed ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); ok++;
        }
      } catch (e) { out = 'error: ' + String(e.message || e).slice(0, 150); skipped++; }
      sh.getRange(i + 1, c.result + 1).setValue(out);
      if (/^renamed/.test(out)) sh.getRange(i + 1, c.check + 1).setValue(false);
    }
    ui.alert('Renamed ' + ok + ' files (Modified dates kept); ' + skipped + ' skipped (see Result).' +
      (left ? ' ' + left + ' checked rows are left: run "Workbook survey: apply checked renames" again.' : ''));
  } catch (e) { ui.alert(e.message); }
}

/** PATCH a Drive file's metadata (name, modifiedTime), with the same rate-limit retries as surveyDrive_. */
function surveyDrivePatch_(id, body) {
  for (var attempt = 0; ; attempt++) {
    var r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + id + '?supportsAllDrives=true&fields=id,name,modifiedTime', {
      method: 'patch', contentType: 'application/json', payload: JSON.stringify(body),
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    var code = r.getResponseCode(), text = r.getContentText();
    if (code < 300) return JSON.parse(text || '{}');
    var limited = code === 429 || code >= 500 || (code === 403 && /rate ?limit/i.test(text));
    if (limited && attempt < 5) { Utilities.sleep(Math.min(32000, 2000 * Math.pow(2, attempt)) + Math.floor(Math.random() * 1000)); continue; }
    throw new Error('Drive ' + code + ': ' + text.slice(0, 200));
  }
}

var SURVEY_PACK_FOLDER = 'Workbook Survey Packs', SURVEY_PACK_MAX = 45 * 1024 * 1024;

function surveyPackFolder_(root) {
  var it = root.getFoldersByName(SURVEY_PACK_FOLDER);
  return it.hasNext() ? it.next() : root.createFolder(SURVEY_PACK_FOLDER);
}

function menuWorkbookSurveyPack() {
  var ui = SpreadsheetApp.getUi();
  try {
    PropertiesService.getScriptProperties().setProperty('survey:packNext', '0');
    var r = surveyPackRun_();
    ui.alert(r.done ? 'Packed all ' + r.total + ' files into ' + r.packs + ' zip files in "' + SURVEY_PACK_FOLDER + '".'
      : 'Packed ' + r.next + ' of ' + r.total + ' files so far. It carries on by itself in the background; nothing to do but wait (about ' +
        Math.ceil((r.total - r.next) / Math.max(1, r.next) * 6) + ' more minutes).');
  } catch (e) { ui.alert(e.message); }
}

/** The background continuation of menuWorkbookSurveyPack (one-time trigger). */
function surveyPackContinue_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'surveyPackContinue_') ScriptApp.deleteTrigger(t); });
  surveyPackRun_();
}

function surveyPackRun_() {
  var start = Date.now(), props = PropertiesService.getScriptProperties();
  var root = surveyRoot_(), dir = surveyPackFolder_(root);
  var picks = surveyObjects_(surveyCsv_(root, 'Workbook Survey Picks.csv'));
  var next = Number(props.getProperty('survey:packNext') || 0), packs = Number(props.getProperty('survey:packCount') || 0);
  if (next === 0) {                                        // a fresh start: clear our own earlier packs
    var old = dir.getFiles();
    while (old.hasNext()) old.next().setTrashed(true);
    packs = 0;
  }
  var tooBig = [], blobs = [], size = 0;
  var flush = function () {
    if (!blobs.length) return;
    packs++;
    dir.createFile(Utilities.zip(blobs, 'survey-pack-' + ('00' + packs).slice(-3) + '.zip'));
    blobs = []; size = 0;
    props.setProperties({ 'survey:packNext': String(next), 'survey:packCount': String(packs) });
  };
  while (next < picks.length && Date.now() - start < 300000) {
    var p = picks[next], n = Number(p.size || 0);
    if (n > SURVEY_PACK_MAX) tooBig.push(p.file_id);
    else {
      if (size + n > SURVEY_PACK_MAX) flush();
      try { blobs.push(DriveApp.getFileById(p.file_id).getBlob().setName(p.file_id + '.pdf')); size += n; }
      catch (e) { tooBig.push(p.file_id); }
    }
    next++;
  }
  flush();
  props.setProperties({ 'survey:packNext': String(next), 'survey:packCount': String(packs) });
  if (tooBig.length) {
    var it = dir.getFilesByName('too-big.txt'), prev = it.hasNext() ? it.next() : null;
    var text = (prev ? prev.getBlob().getDataAsString() : '') + tooBig.join('\n') + '\n';
    if (prev) prev.setTrashed(true);
    dir.createFile('too-big.txt', text, MimeType.PLAIN_TEXT);
  }
  var done = next >= picks.length;
  if (!done) ScriptApp.newTrigger('surveyPackContinue_').timeBased().after(60 * 1000).create();
  return { done: done, next: next, total: picks.length, packs: packs };
}

function menuWorkbookSurveyRemovePacks() {
  var ui = SpreadsheetApp.getUi();
  try {
    var it = surveyRoot_().getFoldersByName(SURVEY_PACK_FOLDER), n = 0;
    while (it.hasNext()) { it.next().setTrashed(true); n++; }
    ui.alert(n ? 'Moved "' + SURVEY_PACK_FOLDER + '" to the trash.' : 'There is no "' + SURVEY_PACK_FOLDER + '" folder.');
  } catch (e) { ui.alert(e.message); }
}

function menuWorkbookSurveyExport() {
  var ui = SpreadsheetApp.getUi();
  try {
    var root = surveyRoot_();
    var meta = surveyDrive_('files/' + root.getId(), { supportsAllDrives: true, fields: 'id, driveId' });
    if (!meta.driveId) throw new Error('The Scouts folder is not in a shared drive.');
    var items = [], token = '';
    do {
      var q = { corpora: 'drive', driveId: meta.driveId, includeItemsFromAllDrives: true, supportsAllDrives: true, pageSize: 1000,
        q: 'trashed = false', fields: 'nextPageToken, files(id, name, mimeType, parents, size, md5Checksum, modifiedTime)' };
      if (token) q.pageToken = token;
      var r = surveyDrive_('files', q);
      (r.files || []).forEach(function (f) {
        items.push({ id: f.id, name: f.name, mime: f.mimeType, parent: (f.parents || [])[0] || '', size: f.size || '', md5: f.md5Checksum || '', modified: f.modifiedTime || '' });
      });
      token = r.nextPageToken || '';
    } while (token);
    var tracked = Records.all(['_folder_id']).map(function (r) { return String(r._folder_id || '').trim(); }).filter(String);
    var inv = WorkbookSurvey.inventory(items, root.getId(), SURVEY_YEARS, tracked);
    var invCsv = WorkbookSurvey.csv([['year', 'scout_folder', 'scout_folder_id', 'subfolder', 'name', 'mime', 'size', 'modified', 'md5', 'file_id']]
      .concat(inv.map(function (x) { return [x.year, x.scoutFolder, x.scoutFolderId, x.subfolder, x.name, x.mime, x.size, x.modified, x.md5, x.id]; })));

    var sv = getSettings_(), pc = projectColumns_(), aCol = approvedDateColumn_(), eCol = String(sv.eborDateColumn || 'ebor_date');
    var recs = [['source', 'record', 'folder_id', 'name', 'unit', 'project_title', 'approved', 'ebor', 'stage']];
    Records.all(['scout_name', 'unit', '_folder_id', aCol, eCol, pc.project].filter(String)).forEach(function (r) {
      if (!String(r.scout_name || '').trim()) return;
      recs.push(['tracking', r.recordId, r._folder_id || '', r.scout_name, r.unit, pc.project ? r[pc.project] : '', aCol ? Intake.dateKey(r[aCol]) || '' : '',
        Intake.dateKey(r[eCol]) || '', SettingsModel.sectionLabel(sv, r.section)]);
    });
    try {
      eagleArchiveRows_().rows.forEach(function (r) {
        recs.push(['eagle_archive', r.ref, r.folderId, r.name, r.unit, r.project, r.approved, r.ebor, 'Eagle ' + (r.year || '')]);
      });
    } catch (e) { console.warn('survey archive: ' + e); }
    var recCsv = WorkbookSurvey.csv(recs);

    var put = function (name, text) {
      var it = root.getFilesByName(name);
      while (it.hasNext()) it.next().setTrashed(true);         // only our own earlier export of the same name
      root.createFile(name, text, MimeType.CSV);
    };
    put('Workbook Survey Inventory.csv', invCsv);
    put('Workbook Survey Records.csv', recCsv);
    ui.alert('Exported ' + inv.length + ' files (years ' + SURVEY_YEARS[0] + '-' + SURVEY_YEARS[SURVEY_YEARS.length - 1] + ', plus in-process Scouts\' folders) and ' + (recs.length - 1) +
      ' records to "Workbook Survey Inventory.csv" and "Workbook Survey Records.csv" at the top of the Scouts folder. Nothing else changed.');
  } catch (e) { ui.alert(e.message); }
}
