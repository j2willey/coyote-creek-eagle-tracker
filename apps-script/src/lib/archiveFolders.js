/**
 * ArchiveFolders (Jim W., 2026-11-28): pair the Eagle Archive's rows with the Scout folders in the EBoR year folders
 * (2020, 2021, ...), so the Projects search can link each past Eagle's folder. One-time (re-runnable) cleanup:
 *   report  a side-by-side tab: archive row | folder, grouped Matched / Likely / Ambiguous / archive rows with no
 *           folder / folders with no archive row. Only Matched rows are pre-ticked; a person reviews the rest.
 *   apply   links the ticked rows (archive _folder_id + Scout name link). Never renames or moves a folder.
 * Names are scored as in lib/folderMatch.js (exact / name words / typo); the unit and the EBoR year break ties, so
 * siblings with similar names are told apart, and a pair is accepted only when each is the other's single best.
 * A folder name without a unit: the unit may come from its files' names, or from a proposal / application's text.
 * Pure.
 */
var ArchiveFolders = (function () {
  function str(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }
  function FM() { return typeof FolderMatch !== 'undefined' ? FolderMatch : require('./folderMatch.js'); }

  var GROUPS = ['Matched', 'Likely', 'Ambiguous', 'No folder', 'No archive row'];

  /** 't264' -> 'T264' */
  function label(code) { return str(code).toUpperCase(); }

  /** A unit in a file name: "ESSPP - T264.pdf", "Troop 264 workbook", "crew_917". '' when none (packs don't make Eagles). */
  function unitFromName(name) {
    var s = str(name).toLowerCase().replace(/\.[a-z0-9]{2,5}$/, '');
    var m = /(?:^|[^a-z0-9])(troop|crew|ship)\s*[-#_]?\s*(?:no\.?\s*)?0*(\d{1,5})(?!\d)/.exec(s) ||
            /(?:^|[^a-z0-9])([tcs])\s*[-#_]?\s*0*(\d{2,5})(?!\d)/.exec(s);
    if (!m) return '';
    return label(FM().normUnit(m[1] + m[2]));
  }

  /**
   * The unit named most often in a document's text ("Troop 264", "Unit: Troop  No. 264", "Crew #917"). '' when none.
   * known: unit labels the district has (['T264', 'C917', ...]); when given, anything else is ignored (2026-11-28: the
   * application's "Troop / Crew / Ship" labels sit next to other numbers, which read as units that don't exist).
   */
  function unitFromText(text, known) {
    var ok = null;
    if (known && known.length) { ok = {}; known.forEach(function (k) { ok[label(k)] = true; }); }
    var count = {}, first = [], re = /\b(troop|crew|ship)\s*(?:number|no\.?|#)?\s*:?\s*0*(\d{1,5})\b/gi, m;
    var s = String(text || '');
    while ((m = re.exec(s))) {
      var u = label(FM().normUnit(m[1] + m[2]));
      if (!u || (ok && !ok[u])) continue;
      if (!count[u]) { count[u] = 0; first.push(u); }
      count[u]++;
    }
    return first.sort(function (a, b) { return count[b] - count[a] || first.indexOf(a) - first.indexOf(b); })[0] || '';
  }

  /** Which files to read for a unit, best first: the proposal workbook, then the application. */
  function docRank(name) {
    var n = str(name).toLowerCase();
    if (!/\.pdf$/.test(n)) return -1;
    if (/esspp|proposal|workbook|service project/.test(n)) return 3;
    if (/application|eagle/.test(n)) return 2;
    return 0;
  }

  /** A folder's name -> {name, unit ('T264' or '')} (folderMatch's parser; a trailing "(2)" or "copy" is ignored). */
  function parseFolder(name) {
    var p = FM().parseFolderName(str(name).replace(/\s*\((?:\d+|copy)\)\s*$/i, '').replace(/^copy of\s+/i, ''));
    return { name: str(p.name), unit: p.unit ? label(FM().normUnit(p.unit)) : '' };
  }

  /**
   * One folder vs one archive row -> score (0 = not a candidate).
   * name: exact 3 / name words 2 / typo 1, doubled; unit same +1, different -2; year same +1, a year apart 0, further -1.
   */
  function score(folder, row) {
    var ns = FM().nameScore(folder.name, row.name);
    if (!ns) return 0;
    var s = ns * 2;
    var fu = str(folder.unit).toLowerCase(), ru = FM().normUnit(String(row.unit || '').split(/[\/,;&+]|\s{2,}/)[0]);
    if (fu && ru) s += fu === ru ? 1 : -2;
    var fy = Number(folder.year), ry = Number(row.year);
    if (fy && ry) s += fy === ry ? 1 : Math.abs(fy - ry) === 1 ? 0 : -1;
    return s >= 2 ? s : 0;
  }

  function ranked(list) { return list.sort(function (a, b) { return b.s - a.s; }); }
  function single(list) { return list.length && (list.length === 1 || list[0].s > list[1].s) ? list[0] : null; }

  /**
   * folders: [{id, name, year, unit, unitSource}] (name = the parsed Scout name); rows: [{ref, name, unit, year, ...}].
   * -> [{group, folder (or null), row (or null), candidates: [row refs], kind, note}] in report order:
   * Matched (exact name, same unit and year), Likely (each the other's single best), Ambiguous (a tie), No folder, No
   * archive row; inside each group newest year first, then by name.
   */
  function match(folders, rows) {
    folders = folders || []; rows = rows || [];
    var byFolder = folders.map(function () { return []; }), byRow = rows.map(function () { return []; });
    folders.forEach(function (f, i) {
      rows.forEach(function (r, j) {
        var s = score(f, r);
        if (s) { byFolder[i].push({ j: j, s: s }); byRow[j].push({ i: i, s: s }); }
      });
    });
    byFolder.forEach(ranked); byRow.forEach(ranked);
    var out = [], usedRow = {}, inAmbiguous = {};
    folders.forEach(function (f, i) {
      var best = single(byFolder[i]);
      var back = best ? single(byRow[best.j]) : null;
      if (best && back && back.i === i) {
        var r = rows[best.j], ns = FM().nameScore(f.name, r.name);
        var fu = str(f.unit).toLowerCase(), ru = FM().normUnit(r.unit);
        var exact = ns === 3 && fu && fu === ru && Number(f.year) === Number(r.year);
        var notes = [];
        if (ns === 2) notes.push('name words differ (middle name?)');
        if (ns === 1) notes.push('name spelled differently');
        if (!fu) notes.push('no unit on the folder');
        else if (ru && fu !== ru) notes.push('unit differs');
        if (Number(f.year) && Number(r.year) && Number(f.year) !== Number(r.year)) notes.push('year folder ' + f.year + ', EBoR ' + r.year);
        usedRow[best.j] = true;
        out.push({ group: exact ? 'Matched' : 'Likely', folder: f, row: r, candidates: [], note: notes.join('; ') });
      } else if (byFolder[i].length) {
        var top = byFolder[i][0].s;
        var cands = byFolder[i].filter(function (x) { return x.s >= top - 1; });
        cands.forEach(function (x) { inAmbiguous[x.j] = true; });
        out.push({ group: 'Ambiguous', folder: f, row: null, candidates: cands.map(function (x) { return rows[x.j]; }),
          note: best ? 'its best match fits another folder better' : 'several Eagles match equally' });
      } else {
        out.push({ group: 'No archive row', folder: f, row: null, candidates: [], note: '' });
      }
    });
    rows.forEach(function (r, j) {
      if (!usedRow[j]) out.push({ group: 'No folder', folder: null, row: r, candidates: [],
        note: inAmbiguous[j] ? 'a candidate in Ambiguous' : '' });
    });
    var yearOf = function (x) { return Number((x.row && x.row.year) || (x.folder && x.folder.year)) || 0; };
    var nameOf = function (x) { return str((x.row && x.row.name) || (x.folder && x.folder.name)).toLowerCase(); };
    return out.map(function (x, k) { x.k = k; return x; }).sort(function (a, b) {
      return GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || yearOf(b) - yearOf(a) ||
        (nameOf(a) < nameOf(b) ? -1 : nameOf(a) > nameOf(b) ? 1 : a.k - b.k);
    });
  }

  /**
   * Folder name with the archive's unit (2026-11-28): keeps the folder's own name part, sets " - <unit>" to the
   * archive row's (primary) unit. -> the new name, or '' when nothing changes / nothing to go on.
   * "Theodore Sample" + T999 -> "Theodore Sample - T999"; "Owen Fairbanks - S1" + C998 -> "Owen Fairbanks - C998".
   */
  function fixUnitName(folderName, archiveUnit) {
    var p = parseFolder(folderName);
    var first = String(archiveUnit || '').split(/[\/,;&+]|\s{2,}|\s+(?=[A-Za-z]+\s*-?\s*\d)/)[0];
    var want = label(FM().normUnit(first));
    if (!p.name || !want) return '';
    var name = p.name + ' - ' + want;
    return name === str(folderName) ? '' : name;
  }

  /**
   * Today's folder list against the saved scan (2026-11-28: renamed and deleted folders must show at once).
   * cached: scan rows [id, year, name, unit, unitFrom, scanned]; fresh: [{id, year, name}] -> rows in fresh order. A folder
   * keeps its saved unit only when its name and year folder are unchanged; deleted folders drop out; new / renamed ones
   * are read again.
   */
  function mergeScan(cached, fresh) {
    var old = {};
    (cached || []).forEach(function (r) { old[String(r[0])] = r; });
    return (fresh || []).map(function (f) {
      var o = old[f.id];
      return o && String(o[2]) === f.name && Number(o[1]) === Number(f.year) && o[5] === true
        ? [f.id, Number(f.year), f.name, o[3], o[4], true] : [f.id, Number(f.year), f.name, '', '', false];
    });
  }

  /** Report rows ticked for apply: Matched, and Likely unless the unit differs or the name is spelled differently. */
  function preTick(x) {
    return x.group === 'Matched' || (x.group === 'Likely' && !/unit differs|spelled differently/.test(x.note || ''));
  }

  /**
   * Where a recovered Eagle folder goes (2026-11-28: "Recovered from old drive/Eagles/<year>/<Scout>").
   * f: {name (folder name), year (old year folder)}; m: its match result (match()) or null; fileUnit: unit read from
   * its files ('' = none); targets: {year: [folder names already in that council year folder]}.
   * -> {move: true, year, newName, why} or {move: false, why}. Year = the archive's EBoR year when matched.
   */
  function placeRecovered(f, m, fileUnit, targets) {
    if (/not\s+coyote\s+creek/i.test(f.name)) return { move: false, why: 'marked not Coyote Creek' };
    var row = m && (m.group === 'Matched' || m.group === 'Likely') ? m.row : null;
    var unit = row && row.unit ? row.unit : str(fileUnit) || parseFolder(f.name).unit;
    if (!unit) return { move: false, why: 'no unit found (no archive match, none in its files)' };
    var year = Number(row && row.year) || Number(f.year);
    if (!year) return { move: false, why: 'no year' };
    var name = parseFolder(f.name).name;
    var clash = ((targets || {})[year] || []).filter(function (t) { return FM().nameScore(parseFolder(t).name, name) >= 2; })[0];
    if (clash) return { move: false, why: year + ' already has "' + clash + '": merge by hand' };
    return { move: true, year: year, newName: fixUnitName(f.name, unit) || str(f.name),
      why: row ? 'archive ' + row.ref + (m.note ? ' (' + m.note + ')' : '') : 'unit from its files' };
  }

  /** A typed date ("6/14/2021", "6/14/21", "2021-06-14") -> 'YYYY-MM-DD'; '' when not a date. */
  function textYmd(v) {
    var t = str(v), m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(t);
    var y, mo, d;
    if (m) { y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]); mo = Number(m[1]); d = Number(m[2]); }
    else if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t))) { y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]); }
    else return '';
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    return y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2);
  }
  /** '2021-06-14' -> '6/14/2021' */
  function niceYmd(ymd) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(ymd)); return m ? Number(m[2]) + '/' + Number(m[3]) + '/' + m[1] : ''; }

  /** "Theodore Sample (T999, 2022) [#14]" for the Other candidates column. */
  function candidateText(r) {
    return str(r.name) + ' (' + [str(r.unit), r.year ? String(r.year) : ''].filter(Boolean).join(', ') + ') [' + r.ref + ']';
  }

  return { GROUPS: GROUPS, unitFromName: unitFromName, unitFromText: unitFromText, docRank: docRank, parseFolder: parseFolder,
    score: score, match: match, placeRecovered: placeRecovered, mergeScan: mergeScan, preTick: preTick, fixUnitName: fixUnitName, candidateText: candidateText, textYmd: textYmd, niceYmd: niceYmd };
})();

if (typeof module !== 'undefined') module.exports = ArchiveFolders;
