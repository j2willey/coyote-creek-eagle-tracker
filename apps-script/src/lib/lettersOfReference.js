/**
 * LettersOfReference (Jim W., 2026-11-29): letters of reference are not kept after the Eagle Board of Review. Find the
 * files in the EBoR year folders whose names suggest one, for a person to review and trash (most are; a few are a
 * project's references or other letters). Pure.
 *   match     "LOR" as a word of its own (LOR_..., ..._LOR, "LOR 2.pdf"; not "Taylor"), or recommendation, reference or
 *             letter anywhere in the name (plurals too)
 *   find      from a listing of the shared drive: matching files under the chosen year folders, any depth, and
 *             (2026-11-29) matching subfolders ("Letters of Recommendation", "LORs"), with how many files are left in them
 */
var LettersOfReference = (function () {
  var FOLDER = 'application/vnd.google-apps.folder';
  function str(v) { return v == null ? '' : String(v).trim(); }

  /** File name -> what matched ('LOR', 'recommendation', 'reference', 'letter'; several joined by ', '), or ''. */
  function match(name) {
    var n = str(name).replace(/\.[A-Za-z0-9]{2,5}$/, ''), out = [];
    if (/(^|[^A-Za-z0-9])LOR(s)?([^A-Za-z]|$)/i.test(n)) out.push('LOR');
    ['recommendation', 'reference', 'letter'].forEach(function (w) { if (n.toLowerCase().indexOf(w) >= 0) out.push(w); });
    return out.join(', ');
  }

  /** "2020-2025", "2021, 2023", "2026" -> [2020, ..., 2025]; [] when nothing readable. */
  function years(text) {
    var out = [];
    String(text || '').split(/[,\s]+/).forEach(function (p) {
      var m = /^(20\d\d)(?:-(20\d\d))?$/.exec(p.trim());
      if (!m) return;
      var a = Number(m[1]), b = Number(m[2] || m[1]);
      for (var y = Math.min(a, b); y <= Math.max(a, b); y++) if (out.indexOf(y) < 0) out.push(y);
    });
    return out.sort();
  }

  /**
   * items: every item of the shared drive {id, name, mime, parent, modified}; rootId: the Scouts folder; ys: years.
   * -> [{id, name, kind ('file' | 'folder'), matched, year, scoutId, scoutName, path (subfolders below the Scout folder),
   * modified, filesInside (folders: files still in it, any depth)}], by year, Scout folder, then name. A Scout folder
   * itself is never listed, whatever its name.
   */
  function find(items, rootId, ys) {
    var byId = {};
    (items || []).forEach(function (x) { byId[x.id] = x; });
    var yearFolder = {};
    (items || []).forEach(function (x) {
      if (x.mime === FOLDER && x.parent === rootId && ys.indexOf(Number(str(x.name))) >= 0 && /^20\d\d$/.test(str(x.name))) yearFolder[x.id] = Number(x.name);
    });
    var out = [], inside = {};
    (items || []).forEach(function (x) {                  // files under each folder, any depth
      if (x.mime === FOLDER) return;
      var p = x.parent, seen = {};
      while (p && byId[p] && !seen[p]) { seen[p] = true; inside[p] = (inside[p] || 0) + 1; p = byId[p].parent; }
    });
    (items || []).forEach(function (x) {
      var isFolder = x.mime === FOLDER;
      var why = match(x.name);
      if (!why) return;
      var chain = [], p = x.parent, seen = {};            // folders from x up to the year folder
      while (p && byId[p] && !seen[p] && yearFolder[p] === undefined) { seen[p] = true; chain.unshift(byId[p]); p = byId[p].parent; }
      if (!p || yearFolder[p] === undefined) return;      // not under a chosen year folder
      if (isFolder && !chain.length) return;              // a Scout folder itself
      var scout = chain[0] || null;
      out.push({ id: x.id, name: str(x.name), kind: isFolder ? 'folder' : 'file', filesInside: isFolder ? inside[x.id] || 0 : null, matched: why, year: yearFolder[p], scoutId: scout ? scout.id : '', scoutName: scout ? str(scout.name) : '(in the year folder)',
        path: chain.slice(1).map(function (f) { return str(f.name); }).join(' / '), modified: str(x.modified).slice(0, 10) });
    });
    return out.sort(function (a, b) {
      return a.year - b.year || a.scoutName.toLowerCase().localeCompare(b.scoutName.toLowerCase()) || a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });
  }

  return { FOLDER: FOLDER, match: match, years: years, find: find };
})();

if (typeof module !== 'undefined') module.exports = LettersOfReference;
