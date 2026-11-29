/**
 * Workbook survey export (Jim W., 2026-11-29; temporary, read-only; rules in lib/workbookSurvey.js).
 * Eagle Tracker → Admin → Workbook survey: export inventory. Writes two CSV files at the top of the Scouts folder
 * (replaced on each run), for a survey done outside the tool:
 *   Workbook Survey Inventory.csv   every file in the 2020-2026 year folders (path, size, modified, MD5, id)
 *   Workbook Survey Records.csv     each linked folder's record: tracking tab and Eagle Archive (name, unit, project
 *                                   title, Proposal approved, EBoR date, stage)
 * Changes nothing else in Drive or the sheet.
 */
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

function menuWorkbookSurveyExport() {
  var ui = SpreadsheetApp.getUi();
  try {
    var s = getSettings_();
    if (!s.scoutsFolderId) throw new Error('Settings → scoutsFolderId is empty.');
    var root = DriveApp.getFolderById(s.scoutsFolderId);
    if (/^(20\d\d|20\dx)$/i.test(root.getName())) { var up = root.getParents(); if (up.hasNext()) root = up.next(); }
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
    var inv = WorkbookSurvey.inventory(items, root.getId(), SURVEY_YEARS);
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
    ui.alert('Exported ' + inv.length + ' files (years ' + SURVEY_YEARS[0] + '-' + SURVEY_YEARS[SURVEY_YEARS.length - 1] + ') and ' + (recs.length - 1) +
      ' records to "Workbook Survey Inventory.csv" and "Workbook Survey Records.csv" at the top of the Scouts folder. Nothing else changed.');
  } catch (e) { ui.alert(e.message); }
}
