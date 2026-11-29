/**
 * Dashboard Projects tab (Jim W., 2026-11-28; rules in lib/projects.js).
 *   projectSearch {session}  committee -> {rows: [Projects.row...], counts: {current, eagle, closed}}
 * Read-only. The Eagle Archive's folder links come from Admin → Archive folders (archiveFolderActions.js).
 */

/** The tracking tab's project columns (machine names, any group prefix): {project, beneficiary, address} ('' = none). */
function projectColumns_() {
  var cols = Records.columns();
  var find = function (n) { return cols.indexOf(n) >= 0 ? n : cols.filter(function (c) { return new RegExp('(^|\\.)' + n + '$').test(c); })[0] || ''; };
  return { project: find('proj_title'), beneficiary: find('beneficiary'), address: find('proj_address') };
}

function actionProjectSearch_(req) {
  committeeMe_(req.session);
  var s = getSettings_(), pc = projectColumns_(), aCol = approvedDateColumn_();
  var inReview = Board.TABS[0].sections;                       // the Proposals tab's stages: not approved yet
  var current = Records.all(['scout_name', 'unit', '_folder_id', aCol, pc.project, pc.beneficiary, pc.address].filter(String))
    .filter(function (r) { return r.section && String(r.scout_name || '').trim(); })
    .map(function (r) {
      return { recordId: r.recordId, unit: r.unit, name: r.scout_name, folder: r._folder_id, project: pc.project ? r[pc.project] : '',
        beneficiary: pc.beneficiary ? r[pc.beneficiary] : '', address: pc.address ? r[pc.address] : '',
        approved: aCol ? Intake.dateKey(r[aCol]) || '' : '', status: SettingsModel.sectionLabel(s, r.section),
        inReview: inReview.indexOf(r.section) >= 0, source: 'current' };
    });
  var eagles = [];
  try {
    eagles = afArchiveRows_().rows.map(function (r) {
      return { recordId: /^#/.test(r.ref) ? '' : r.ref, unit: r.unit, name: r.name, folder: r.folderId, project: r.project, beneficiary: r.beneficiary,
        address: r.address, approved: r.approved, status: 'Eagle' + (r.year ? ' ' + r.year : ''), source: 'eagle' };
    });
  } catch (e) { console.warn('projectSearch archive: ' + e); }
  var closed = [];
  try {
    closed = Tabs.read(Closing.ARCHIVE_TAB).map(function (r) {
      var c = Intake.dateKey(r['Closed']) || ArchiveFolders.textYmd(r['Closed']);
      return { recordId: r['Record ID'], unit: r['Unit'], name: r['Scout'], folder: r['Folder'], project: r['Project'], beneficiary: r['Beneficiary'],
        address: r['Project location'], approved: Intake.dateKey(r['Proposal approved']) || ArchiveFolders.textYmd(r['Proposal approved']),
        status: 'Closed' + (c ? ' ' + c.slice(0, 4) : ''), source: 'closed' };
    });
  } catch (e) { /* no Closed Archive tab yet */ }
  var rows = Projects.list(current, eagles, closed);
  var n = function (k) { return rows.filter(function (r) { return r.source === k; }).length; };
  return { rows: rows, counts: { current: n('current'), eagle: n('eagle'), closed: n('closed') } };
}
