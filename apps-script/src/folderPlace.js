/**
 * Where a Scout's folder lives (Jim W., 2026-10-23). Rules in lib/eagleDone.js (placeFor):
 * 202x while active; the EBoR year folder once an EBoR date is set (moved again if the board moves to another year);
 * Exceptions for Eagle Not Awarded / Proposal Not Approved; EBoR Paused stays put until booked again; Closed in
 * Archive/Closed (2026-12-21), and back out on Reopen.
 *
 * Event-driven: Records.move and Records.update (when the EBoR Date changes) call placeFolderQuietly_. Only folders
 * linked to the record (hidden _folder_id) are moved. Admin → "Folders: place by stage…" checks every Scout
 * (report first, then apply).
 */
/** The folder's path under the Scouts folder ('2026', 'Archive/Closed'); '' when it is not under it (or too deep). */
function folderPathUnder_(folder, rootId) {
  var names = [], cur = folder;
  for (var i = 0; i < 4; i++) {
    var up = cur.getParents();
    if (!up.hasNext()) return '';
    cur = up.next();
    if (cur.getId() === rootId) return names.join('/');
    names.unshift(cur.getName());
  }
  return '';
}

/** -> {folder, from, to} when the record's folder is not where it belongs; null otherwise. */
function folderMovePlan_(rec) {
  var folder = linkedFolder_(rec);
  if (!folder) return null;
  var s = getSettings_();
  var eborCol = stageColumns_().ebor;
  var rootId = String(s.scoutsFolderId || '');
  var here = folderPathUnder_(folder, rootId);
  var to = EagleDone.placeTarget(rec.section, eborCol ? Intake.dateKey(rec.fields[eborCol]) || '' : '', s, here);
  if (!to || to === here) return null;
  var p = folder.getParents();
  return { folder: folder, from: here || (p.hasNext() ? p.next().getName() : '(none)'), to: to };
}

function placeFolder_(recordId) {
  var rec = Records.get(recordId);
  if (!rec) return null;
  var p = folderMovePlan_(rec);
  if (!p) return null;
  var s = getSettings_();
  if (!s.scoutsFolderId) return null;
  var target = DriveApp.getFolderById(s.scoutsFolderId);
  p.to.split('/').forEach(function (seg) { target = childFolder_(target, seg); });   // Archive/Closed: two levels
  p.folder.moveTo(target);
  addRecordNote_(recordId, Intake.shortDate(new Date()) + ' [tool] Folder moved from ' + p.from + '/ to ' + p.to + '/');
  return p;
}

/** Never throws: filing the folder must not break the action that triggered it. */
function placeFolderQuietly_(recordId) {
  try { return placeFolder_(recordId); } catch (e) { console.warn('placeFolder_ ' + recordId + ': ' + e); return null; }
}

/** Admin → Folders: place by stage (202x / EBoR year / Exceptions): report, then apply on OK. */
function menuPlaceFolders() {
  if (!councilAccountOk_()) return;
  var ui = SpreadsheetApp.getUi();
  var plans = [];
  Records.all(['scout_name']).forEach(function (r) {
    try {
      var rec = Records.get(r.recordId);
      var p = rec && folderMovePlan_(rec);
      if (p) plans.push({ id: r.recordId, name: rec.fields.scout_name, p: p });
    } catch (e) { /* no access: skip */ }
  });
  if (!plans.length) { ui.alert('Every linked folder is already where it belongs.'); return; }
  var lines = plans.slice(0, 40).map(function (x) { return x.name + ': ' + x.p.from + '/ → ' + x.p.to + '/'; });
  var ok = ui.alert('Folders: ' + plans.length + ' to move', lines.join('\n') + (plans.length > 40 ? '\n… and ' + (plans.length - 40) + ' more' : '') +
    '\n\nMove them now? (Each move is logged.)', ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return;
  var done = 0;
  plans.forEach(function (x) { if (placeFolderQuietly_(x.id)) done++; });
  ui.alert('Moved ' + done + ' of ' + plans.length + ' folders.');
}
