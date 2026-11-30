/**
 * Dashboard Projects tab (Jim W., 2026-11-28; rules in lib/projects.js).
 *   projectSearch {session}  committee -> {rows: [Projects.row...] (each with ld: Lien Doan unit), counts: {current, eagle, closed}}
 * Read-only. Eagle Archive rows link their folder through the hidden _folder_id column (set by hand, or carried over
 * from the tracking row by the January archive).
 */

/**
 * The Eagle Archive rows: [{ref, name, unit, project, beneficiary, address, approved, ebor, year, folderId, type, desc, sheetRow}].
 * ref = the Record ID, or "#n" (n-th Eagle on the tab, top to bottom) for rows from before the tool.
 * year = the EBoR date's year, else the "<year> Eagles" section the row sits in.
 */
function eagleArchiveRows_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(eagleArchiveTabName_());
  if (!sh) throw userError_('There is no "' + eagleArchiveTabName_() + '" tab.');
  var h = eagleArchiveHead_(sh);
  if (!h) throw userError_('The "' + sh.getName() + '" tab has no machine header row (_key).');
  var map = h.m.map, s = getSettings_();
  var find = function (want, re) { return map[want] !== undefined ? want : Object.keys(map).filter(function (k) { return re.test(k); })[0] || ''; };
  var col = { name: find('scout_name', /^scout_name$/), unit: find('unit', /^unit$/), project: find('proj_title', /(^|\.)proj_title$/),
    beneficiary: find('beneficiary', /(^|\.)beneficiary$/), address: find('proj_address', /(^|\.)proj_address$/),
    approved: find(String(s.approvedDateColumn || ''), /(^|\.)approved_date$/), ebor: find(String(s.eborDateColumn || 'ebor_date'), /(^|\.)ebor_date$/),
    folderId: find('_folder_id', /^_folder_id$/), type: find('survey_type', /^survey_type$/), desc: find('survey_desc', /^survey_desc$/) };
  if (!col.name) throw userError_('The "' + sh.getName() + '" tab has no scout_name column.');
  var vals = sh.getRange(1, 1, h.lastRow, h.lastCol).getValues();
  var cell = function (r, k) { return col[k] ? vals[r][map[col[k]]] : ''; };
  var ymd = function (v) { return Intake.dateKey(v) || Projects.textYmd(v); };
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
      year: ebor ? Number(ebor.slice(0, 4)) : sectionYear, folderId: String(cell(r, 'folderId') || '').trim(),
      type: String(cell(r, 'type') || '').trim(), desc: String(cell(r, 'desc') || '').trim(), sheetRow: r + 1 });
  }
  return { sheet: sh, head: h, col: col, rows: out };
}

/** The tracking tab's project columns (machine names, any group prefix): {project, beneficiary, address} ('' = none). */
function projectColumns_() {
  var cols = Records.columns();
  var find = function (n) { return cols.indexOf(n) >= 0 ? n : cols.filter(function (c) { return new RegExp('(^|\\.)' + n + '$').test(c); })[0] || ''; };
  return { project: find('proj_title'), beneficiary: find('beneficiary'), address: find('proj_address') };
}

function actionProjectSearch_(req) {
  committeeMe_(req.session);
  var s = getSettings_(), pc = projectColumns_(), aCol = approvedDateColumn_(), eCol = String(s.eborDateColumn || 'ebor_date');
  var inReview = Board.TABS[0].sections;                       // the Proposals tab's stages: not approved yet
  var current = Records.all(['scout_name', 'unit', '_folder_id', aCol, eCol, pc.project, pc.beneficiary, pc.address, 'survey_type', 'survey_desc'].filter(String))
    .filter(function (r) { return r.section && String(r.scout_name || '').trim(); })
    .map(function (r) {
      return { recordId: r.recordId, unit: r.unit, name: r.scout_name, folder: r._folder_id, project: pc.project ? r[pc.project] : '',
        beneficiary: pc.beneficiary ? r[pc.beneficiary] : '', address: pc.address ? r[pc.address] : '',
        approved: aCol ? Intake.dateKey(r[aCol]) || '' : '', ebor: Intake.dateKey(r[eCol]) || '', status: SettingsModel.sectionLabel(s, r.section),
        inReview: inReview.indexOf(r.section) >= 0, source: 'current', type: r.survey_type, desc: r.survey_desc };
    });
  var eagles = [];
  try {
    eagles = eagleArchiveRows_().rows.map(function (r) {
      return { recordId: /^#/.test(r.ref) ? '' : r.ref, unit: r.unit, name: r.name, folder: r.folderId, project: r.project, beneficiary: r.beneficiary,
        address: r.address, approved: r.approved, ebor: r.ebor, status: 'Eagle' + (r.year ? ' ' + r.year : ''), source: 'eagle', type: r.type, desc: r.desc };
    });
  } catch (e) { console.warn('projectSearch archive: ' + e); }
  var closed = [];
  try {
    closed = Tabs.read(Closing.ARCHIVE_TAB).map(function (r) {
      var c = Intake.dateKey(r['Closed']) || Projects.textYmd(r['Closed']);
      return { recordId: r['Record ID'], unit: r['Unit'], name: r['Scout'], folder: r['Folder'], project: r['Project'], beneficiary: r['Beneficiary'],
        address: r['Project location'], approved: Intake.dateKey(r['Proposal approved']) || Projects.textYmd(r['Proposal approved']),
        status: 'Closed' + (c ? ' ' + c.slice(0, 4) : ''), source: 'closed' };
    });
  } catch (e) { /* no Closed Archive tab yet */ }
  var rows = Projects.list(current, eagles, closed);
  var ld = readTabOrEmpty_(UNIT_INFO_TAB).filter(function (u) { return u['Lien Doan'] === true || /^(true|yes|x)$/i.test(String(u['Lien Doan'] || '').trim()); })
    .map(function (u) { return Units.code(u['Unit']); }).filter(String);
  Projects.markLd(rows, ld, Units.codes);
  var n = function (k) { return rows.filter(function (r) { return r.source === k; }).length; };
  return { rows: rows, counts: { current: n('current'), eagle: n('eagle'), closed: n('closed') } };
}
