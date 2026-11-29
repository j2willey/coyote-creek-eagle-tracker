/**
 * Scout folders on staging / dev (production's came from the October cutover's folder report, since removed):
 *   Folders: create for Scouts without an EBoR date   real folders for fake Scouts
 *   Folders: make mock folders like production         unlinked "<Name> - <Unit>" folders, as production had them
 * folderReportParents_ (202x + the tracking tab's year; Settings → folderReportFolders) is also used by Anonymize.
 */

/** Subfolders of the Scouts folder to scan: Settings → folderReportFolders, else 202x + the tracking tab's year. */
function folderReportParents_() {
  var s = getSettings_();
  var names = String(s.folderReportFolders || '').split(',').map(function (x) { return x.trim(); }).filter(String);
  if (!names.length) {
    var year = (/(20\d\d)/.exec(String(s.trackingTab)) || [])[1] || String(new Date().getFullYear());
    names = [s.inProgressFolder || '202x', year];
  }
  return names;
}

/**
 * Staging/dev only (fake data, no real folders): create "<Name> - <Unit>" in 202x for every Scout
 * without an EBoR date, and link it (hidden _folder_id + Scout name link). Existing folders are
 * found by name and linked, not duplicated.
 * Then run "Logs: start a Life to Eagle Log for every Scout".
 */
/**
 * Staging/dev rehearsal of production's folders: one UNLINKED "<Name> - <Unit>" folder per Scout, in 202x
 * (no EBoR date) or the year folder (EBoR date set), as production had them before the cutover. Existing folders with the name are skipped.
 * Batches of ~4 minutes: run again until it says done.
 */
function menuMakeMockFolders() {
  if (!councilAccountOk_()) return;
  var ui = SpreadsheetApp.getUi();
  if (!SheetKind.isNonProduction(SpreadsheetApp.getActive().getName())) { ui.alert('Refusing: production sheet (staging/dev only).'); return; }
  var s = getSettings_();
  if (!s.scoutsFolderId) { ui.alert('Settings → scoutsFolderId is empty.'); return; }
  var parent = DriveApp.getFolderById(s.scoutsFolderId);
  var subs = folderReportParents_();                       // [202x, <year>]
  var sub = function (name) { var it = parent.getFoldersByName(name); return it.hasNext() ? it.next() : parent.createFolder(name); };
  var inProgress = sub(subs[0]), done = sub(subs[1] || subs[0]);
  var eborCol = s.eborDateColumn || 'ebor_date';
  var recs = Records.all(['scout_name', 'unit', eborCol]).filter(function (r) { return String(r.scout_name).trim(); });
  if (ui.alert('Make mock folders?', recs.length + ' Scouts: one unlinked folder each in ' + inProgress.getName() + ' (no EBoR date) or ' +
    done.getName() + ' (EBoR date set). Existing folders with the same name are kept. Then run the folder report and apply it.',
    ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
  var t0 = Date.now(), made = 0, kept = 0, left = 0;
  for (var i = 0; i < recs.length; i++) {
    if (Date.now() - t0 > 4 * 60 * 1000) { left = recs.length - i; break; }
    var r = recs[i];
    var name = Intake.folderName(r.scout_name, r.unit);
    var target = String(r[eborCol] == null ? '' : r[eborCol]).trim() ? done : inProgress;
    if (inProgress.getFoldersByName(name).hasNext() || done.getFoldersByName(name).hasNext()) { kept++; continue; }
    target.createFolder(name);
    made++;
  }
  ui.alert('Mock folders: ' + made + ' created, ' + kept + ' already there.' +
    (left ? '\n\n' + left + ' left: run it again.' : '\n\nNext: Logs: start a Life to Eagle Log for every Scout.'));
}

function menuCreateMissingFolders() {
  if (!councilAccountOk_()) return;
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActive();
  if (!SheetKind.isNonProduction(ss.getName())) {
    ui.alert('Refusing: production sheet (staging/dev only).');
    return;
  }
  var s = getSettings_();
  var eborCol = s.eborDateColumn || 'ebor_date';
  if (Records.columns().indexOf('_folder_id') < 0) { ui.alert('Run Admin → Setup / repair tabs first (adds the hidden _folder_id column).'); return; }
  var recs = Records.all(['scout_name', 'unit', eborCol, '_folder_id']).filter(function (r) {
    return String(r.scout_name).trim() && !String(r[eborCol] == null ? '' : r[eborCol]).trim();
  });
  var todo = recs.filter(function (r) { return !String(r._folder_id || '').trim(); });
  if (ui.alert('Create Scout folders?', todo.length + ' of ' + recs.length + ' Scouts without an EBoR date have no linked folder. ' +
    'Each gets "<Name> - <Unit>" in ' + (s.inProgressFolder || '202x') + ' (an existing folder with that name is linked instead).',
    ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
  var t0 = Date.now(), made = 0, found = 0, failed = [];
  for (var i = 0; i < todo.length; i++) {
    if (Date.now() - t0 > 4 * 60 * 1000) break;
    try {
      var rec = Records.get(todo[i].recordId);
      var existing = findFolderForRecord_(rec, false);
      var f = existing || findFolderForRecord_(rec, true);
      linkFolder_(rec.recordId, f);
      if (existing) found++; else made++;
    } catch (e) { failed.push(todo[i].recordId + ': ' + e.message); }
  }
  var left = todo.length - made - found - failed.length;
  ui.alert('Folders created: ' + made + ', existing linked: ' + found + '.' +
    (failed.length ? '\nProblems (' + failed.length + '):\n' + failed.slice(0, 10).join('\n') : '') +
    (left > 0 ? '\n\n' + left + ' left: run it again.' : '\n\nNext: Logs: start a Life to Eagle Log for every Scout.'));
}
