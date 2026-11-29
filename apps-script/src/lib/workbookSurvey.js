/**
 * WorkbookSurvey (Jim W., 2026-11-29): a read-only export for a one-time survey of the Scout folders (which file is
 * each Scout's proposal / workbook, duplicates, project types), done outside the tool. Pure.
 *   inventory   every file under the chosen EBoR year folders: year, Scout folder, subfolder path, name, type, size,
 *               modified, MD5 (exact duplicates), file and folder ids
 *   csv         RFC 4180 text
 *   parseCsv    RFC 4180 text -> rows (the survey's results come back as CSV files)
 *   COLUMNS     the survey columns added to the tracking and Eagle Archive tabs (machine name, header)
 *   renameCheck whether one planned rename may go ahead, given the file as Drive has it now (never away from a
 *               tracker-made name; renaming back to one is allowed)
 */
var WorkbookSurvey = (function () {
  var FOLDER = 'application/vnd.google-apps.folder';
  function str(v) { return v == null ? '' : String(v); }

  /**
   * items: the shared drive {id, name, mime, parent, size, md5, modified}; rootId: Scouts folder; years: [2020, ...].
   * extraFolders: Scout folder ids outside those year folders (in-process Scouts), listed with year 'tracking'.
   */
  function inventory(items, rootId, years, extraFolders) {
    var byId = {}, yearOf = {}, extra = {};
    (items || []).forEach(function (x) { byId[x.id] = x; });
    (items || []).forEach(function (x) {
      if (x.mime === FOLDER && x.parent === rootId && /^20\d\d$/.test(str(x.name).trim()) && years.indexOf(Number(x.name)) >= 0) yearOf[x.id] = Number(x.name);
    });
    (extraFolders || []).forEach(function (id) {
      var f = byId[id];
      if (!f || f.mime !== FOLDER) return;
      for (var p = f.parent, seen = {}; p && byId[p] && !seen[p]; p = byId[p].parent) { seen[p] = true; if (yearOf[p] !== undefined) return; }
      extra[id] = true;
    });
    var out = [];
    (items || []).forEach(function (x) {
      if (x.mime === FOLDER) return;
      var chain = [], p = x.parent, seen = {}, year;
      while (p && byId[p] && !seen[p] && yearOf[p] === undefined) {
        seen[p] = true; chain.unshift(byId[p]);
        if (extra[p]) { year = 'tracking'; break; }
        p = byId[p].parent;
      }
      if (year === undefined) { if (!p || yearOf[p] === undefined) return; year = yearOf[p]; }
      out.push({ year: year, scoutFolder: chain[0] ? chain[0].name : '', scoutFolderId: chain[0] ? chain[0].id : '',
        subfolder: chain.slice(1).map(function (f) { return f.name; }).join(' / '), name: x.name, mime: x.mime,
        size: x.size || '', modified: str(x.modified).slice(0, 10), md5: x.md5 || '', id: x.id });
    });
    return out.sort(function (a, b) {
      return (str(a.year) < str(b.year) ? -1 : str(a.year) > str(b.year) ? 1 : 0) || (a.scoutFolder < b.scoutFolder ? -1 : a.scoutFolder > b.scoutFolder ? 1 : 0) ||
        (a.subfolder < b.subfolder ? -1 : a.subfolder > b.subfolder ? 1 : 0) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    });
  }

  /** [[...], ...] -> CSV text (quotes doubled; fields with , " or newlines quoted). */
  function csv(rows) {
    return rows.map(function (r) {
      return r.map(function (v) { var s = str(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',');
    }).join('\r\n') + '\r\n';
  }

  /** CSV text -> [[...], ...] (quoted fields, doubled quotes, line breaks inside quotes; a trailing newline adds no row). */
  function parseCsv(text) {
    var rows = [], row = [], f = '', q = false, t = str(text);
    for (var i = 0; i < t.length; i++) {
      var c = t[i];
      if (q) {
        if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows;
  }

  /** The survey columns, in order: machine name and visible header. Proposal/workbook cells link to the file. */
  var COLUMNS = [
    { name: 'survey_type', label: 'Project type' },
    { name: 'survey_status', label: 'Workbook status' },
    { name: 'survey_proposal', label: 'Latest proposal' },
    { name: 'survey_workbook', label: 'Latest workbook' },
    { name: 'survey_files', label: 'Files reviewed' },
    { name: 'survey_needs_look', label: 'Needs a look' },
    { name: 'survey_desc', label: 'Project description' }
  ];

  /** Names the tracker itself gives and looks files up by (proposal review, EBoR paperwork, council application). */
  var TRACKER_NAME = /ESSPP-ApprovedAndSignedBy-|-Application_[A-Za-z]|_(Signatures|Slides|Photo|Other)-V\d/i;

  /**
   * plan {from, to}: the rename the survey proposed. file {name, trashed}: the file now. taken: names already in its folder.
   * -> {ok: true} or {ok: false, reason}. Never a rename over a name in use, or of a file renamed since the survey.
   */
  function renameCheck(plan, file, taken) {
    var to = str(plan.to).trim();
    if (!to || /[\/]/.test(to)) return { ok: false, reason: 'no valid new name' };
    if (!file || file.trashed) return { ok: false, reason: 'file is gone or in the trash' };
    if (str(file.name) === to) return { ok: false, reason: 'already named ' + to };
    if (str(file.name) !== str(plan.from)) return { ok: false, reason: 'renamed since the survey (now "' + file.name + '")' };
    if (TRACKER_NAME.test(str(file.name))) return { ok: false, reason: 'tracker-made name (signed copy or application file): left as is' };
    var lower = to.toLowerCase();
    if ((taken || []).some(function (n) { return str(n).toLowerCase() === lower; })) return { ok: false, reason: to + ' already exists in the folder' };
    return { ok: true };
  }

  return { FOLDER: FOLDER, inventory: inventory, csv: csv, parseCsv: parseCsv, COLUMNS: COLUMNS, renameCheck: renameCheck };
})();

if (typeof module !== 'undefined') module.exports = WorkbookSurvey;
