/**
 * WorkbookSurvey (Jim W., 2026-11-29): a read-only export for a one-time survey of the Scout folders (which file is
 * each Scout's proposal / workbook, duplicates, project types), done outside the tool. Pure.
 *   inventory   every file under the chosen EBoR year folders: year, Scout folder, subfolder path, name, type, size,
 *               modified, MD5 (exact duplicates), file and folder ids
 *   csv         RFC 4180 text
 */
var WorkbookSurvey = (function () {
  var FOLDER = 'application/vnd.google-apps.folder';
  function str(v) { return v == null ? '' : String(v); }

  /** items: the shared drive {id, name, mime, parent, size, md5, modified}; rootId: Scouts folder; years: [2020, ...]. */
  function inventory(items, rootId, years) {
    var byId = {}, yearOf = {};
    (items || []).forEach(function (x) { byId[x.id] = x; });
    (items || []).forEach(function (x) {
      if (x.mime === FOLDER && x.parent === rootId && /^20\d\d$/.test(str(x.name).trim()) && years.indexOf(Number(x.name)) >= 0) yearOf[x.id] = Number(x.name);
    });
    var out = [];
    (items || []).forEach(function (x) {
      if (x.mime === FOLDER) return;
      var chain = [], p = x.parent, seen = {};
      while (p && byId[p] && !seen[p] && yearOf[p] === undefined) { seen[p] = true; chain.unshift(byId[p]); p = byId[p].parent; }
      if (!p || yearOf[p] === undefined) return;
      out.push({ year: yearOf[p], scoutFolder: chain[0] ? chain[0].name : '', scoutFolderId: chain[0] ? chain[0].id : '',
        subfolder: chain.slice(1).map(function (f) { return f.name; }).join(' / '), name: x.name, mime: x.mime,
        size: x.size || '', modified: str(x.modified).slice(0, 10), md5: x.md5 || '', id: x.id });
    });
    return out.sort(function (a, b) {
      return a.year - b.year || (a.scoutFolder < b.scoutFolder ? -1 : a.scoutFolder > b.scoutFolder ? 1 : 0) ||
        (a.subfolder < b.subfolder ? -1 : a.subfolder > b.subfolder ? 1 : 0) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    });
  }

  /** [[...], ...] -> CSV text (quotes doubled; fields with , " or newlines quoted). */
  function csv(rows) {
    return rows.map(function (r) {
      return r.map(function (v) { var s = str(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',');
    }).join('\r\n') + '\r\n';
  }

  return { FOLDER: FOLDER, inventory: inventory, csv: csv };
})();

if (typeof module !== 'undefined') module.exports = WorkbookSurvey;
