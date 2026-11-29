/**
 * OldDrive (Jim W., 2026-11-28): find what never made it from the previous chair's Drive (shared by link) into the
 * council shared drive, and plan copying it. Folders there were renamed, misspelled or reorganized, so files are matched
 * by CONTENT (Drive's MD5 fingerprint), not by name; Google Docs / Sheets (no fingerprint) by name + type.
 *   units      the report's rows: each Scout folder (folders named for a year, e.g. "2020", are walked through), plus a
 *              "(files directly in …)" row for loose files
 *   pairing    each old folder's council counterpart = the folder holding most of its files (votes; a file found in many
 *              places, like a blank form, counts for less); a folder with no files of its own takes its subfolders' pair's
 *              parent
 *   there      a file is there when its fingerprint is inside the pair of its folder (or of the nearest paired folder in
 *              the same Scout folder); found only somewhere else does not count
 *   copies     into the pair; a missing subfolder is created inside the paired parent; a Scout folder with no pair at all
 *              goes to the staging folder, mirroring the old path. Files the owner made uncopyable are listed, not copied.
 * Items: {id, name, mime, md5, parent, resourceKey?, canCopy?, canDownload?}. Pure.
 */
var OldDrive = (function () {
  var FOLDER = 'application/vnd.google-apps.folder';
  var STATUS = ['Not there', 'Partly there', 'All there', 'Empty'];
  function str(v) { return v == null ? '' : String(v).trim(); }
  function isFolder(x) { return x && x.mime === FOLDER; }
  function FM() { return typeof FolderMatch !== 'undefined' ? FolderMatch : require('./folderMatch.js'); }

  /** "https://drive.google.com/drive/folders/ID?resourcekey=KEY&usp=..." -> {id, resourceKey}; null when not a folder link. */
  function parseFolderUrl(url) {
    var u = str(url), m = /\/folders\/([A-Za-z0-9_-]{10,})/.exec(u) || /[?&]id=([A-Za-z0-9_-]{10,})/.exec(u) || /^([A-Za-z0-9_-]{20,})$/.exec(u);
    if (!m) return null;
    var k = /[?&]resourcekey=([A-Za-z0-9_-]+)/i.exec(u);
    return { id: m[1], resourceKey: k ? k[1] : '' };
  }

  /** X-Goog-Drive-Resource-Keys header value for items that have a key ('' when none). */
  function keyHeader(items) {
    return (items || []).filter(function (x) { return x && x.id && x.resourceKey; }).map(function (x) { return x.id + '/' + x.resourceKey; }).join(',');
  }

  /** Why a file can't be copied ('' = it can). */
  function blockReason(x) {
    if (/shortcut$/.test(x.mime)) return 'a shortcut (copy what it points to by hand)';
    if (/vnd\.google-apps\.(form|site|map|fusiontable|jam)$/.test(x.mime)) return 'a Google ' + x.mime.split('.').pop() + ' (Drive can\'t copy it)';
    if (x.canCopy === false) return 'its owner turned off copying (ask the owner, or download and upload by hand)';
    return '';
  }

  function isYearName(n) { return /^(eagles?\s*)?20\d\d$/i.test(str(n)); }

  function index(items) {
    var byId = {}, kids = {};
    (items || []).forEach(function (x) { byId[x.id] = x; (kids[x.parent] = kids[x.parent] || []).push(x); });
    return { byId: byId, kids: function (id) { return kids[id] || []; } };
  }

  /**
   * old: the scanned items (roots have parent ''), council: every item of the shared drive.
   * opts: {councilPath(id) -> 'a/b' (optional)}
   * -> {units: [{id, name, path, loose, status, total, there, missing: [{id, name, resourceKey, to: {folderId|staging, create: [names]}}],
   *      blocked: [{name, reason}], pair: council folder id or ''}]}  (Not there first, then Partly there, All there, Empty)
   */
  function plan(old, council, opts) {
    opts = opts || {};
    var O = index(old), C = index(council);
    var byMd5 = {};
    (council || []).forEach(function (x) { if (x.md5) (byMd5[x.md5] = byMd5[x.md5] || []).push(x); });
    var anc = {};
    function ancestors(id) {                                  // council folder ids above an item (its parent first)
      if (anc[id]) return anc[id];
      var out = [], seen = {}, p = C.byId[id] ? C.byId[id].parent : '';
      while (p && !seen[p]) { seen[p] = true; out.push(p); p = C.byId[p] ? C.byId[p].parent : ''; }
      return (anc[id] = out);
    }
    // ---- pairing (post-order) ----
    var pair = {}, score = {};
    function pairOf(f) {
      if (pair[f.id] !== undefined) return pair[f.id];
      var votes = {}, fp = 0;
      O.kids(f.id).forEach(function (x) {
        if (!isFolder(x) && x.md5) fp++;
        if (isFolder(x)) {
          var cp = pairOf(x), up = cp && C.byId[cp] ? C.byId[cp].parent : '';
          if (up) votes[up] = (votes[up] || 0) + score[x.id];
        } else if (x.md5 && byMd5[x.md5]) {
          var w = 1 / byMd5[x.md5].length;
          byMd5[x.md5].forEach(function (c) { if (c.parent) votes[c.parent] = (votes[c.parent] || 0) + w; });
        }
      });
      var best = '', bs = 0;
      Object.keys(votes).forEach(function (k) { if (votes[k] > bs) { bs = votes[k]; best = k; } });
      // A shared file alone (a blank form copied once) is not enough: the names must be alike, or more than half of
      // the folder's fingerprinted files must be there.
      var share = fp ? votes[best] / fp : 1;
      var c = C.byId[best], alike = c && FM().nameScore(FM().parseFolderName(f.name).name, FM().parseFolderName(c.name).name) >= 1;
      if (!(bs >= 0.5 && (alike || share > 0.5))) best = '';
      pair[f.id] = best;
      score[f.id] = pair[f.id] ? bs : 0;
      return pair[f.id];
    }
    function pathNames(f) {                                     // old names from the root down to f
      var out = [], seen = {};
      while (f && !seen[f.id]) { seen[f.id] = true; out.unshift(f.name); f = O.byId[f.parent]; }
      return out;
    }
    // ---- units ----
    var units = [];
    function walk(f, isRoot) {
      var files = O.kids(f.id).filter(function (x) { return !isFolder(x); });
      if (isRoot || isYearName(f.name)) {
        if (files.length) units.push({ folder: f, loose: true });
        O.kids(f.id).filter(isFolder).forEach(function (c) { walk(c, false); });
      } else units.push({ folder: f, loose: false });
    }
    (old || []).filter(function (x) { return !x.parent && isFolder(x); }).forEach(function (r) { walk(r, true); });

    var nameCache = {};
    function namesUnder(cid) {                                  // "name|mime" of council items inside a folder (any depth)
      if (nameCache[cid]) return nameCache[cid];
      var set = {};
      (council || []).forEach(function (x) { if (!isFolder(x) && ancestors(x.id).indexOf(cid) >= 0) set[x.name + '|' + x.mime] = true; });
      return (nameCache[cid] = set);
    }
    var out = units.map(function (u) {
      var f = u.folder, missing = [], blocked = [], total = 0, there = 0;
      var unitPair = u.loose ? '' : pairOf(f);
      function visit(folder, rel) {                             // rel: names below the unit folder
        O.kids(folder.id).forEach(function (x) {
          if (isFolder(x)) { if (!u.loose) visit(x, rel.concat([x.name])); return; }
          total++;
          // the nearest paired folder from x's folder up to the unit
          var a = folder, depth = rel.length, cp = '';
          if (!u.loose) {
            for (;;) {
              cp = pairOf(a);
              if (cp || a.id === f.id) break;
              a = O.byId[a.parent]; depth--;
            }
          }
          var found;
          if (u.loose) found = !!(x.md5 && byMd5[x.md5]);
          else if (!cp) found = false;
          else if (x.md5) found = (byMd5[x.md5] || []).some(function (c) { return c.parent === cp || ancestors(c.id).indexOf(cp) >= 0; });
          else found = !!namesUnder(cp)[x.name + '|' + x.mime];
          if (found) { there++; return; }
          var why = blockReason(x);
          if (why) { blocked.push({ name: x.name, reason: why }); return; }
          var to = cp ? { folderId: cp, create: rel.slice(depth) } : { staging: true, create: pathNames(folder) };
          missing.push({ id: x.id, name: x.name, resourceKey: x.resourceKey || '', to: to });
        });
      }
      visit(f, []);
      var status = !total ? 'Empty' : !missing.length && !blocked.length ? 'All there' : !there ? 'Not there' : 'Partly there';
      return { id: f.id, name: u.loose ? '(files directly in ' + f.name + ')' : f.name, path: pathNames(f).join(' / '), loose: u.loose,
        status: status, total: total, there: there, missing: missing, blocked: blocked, pair: unitPair,
        pairPath: unitPair && opts.councilPath ? opts.councilPath(unitPair) : '' };
    });
    return { units: out.map(function (x, i) { x.i = i; return x; }).sort(function (a, b) {
      return STATUS.indexOf(a.status) - STATUS.indexOf(b.status) || (a.path < b.path ? -1 : a.path > b.path ? 1 : a.i - b.i);
    }) };
  }

  /** Where a unit's missing files go, in words. */
  function destination(u, stagingName) {
    var kinds = {};
    u.missing.forEach(function (m) {
      kinds[m.to.staging ? stagingName + ' / ' + m.to.create.join(' / ') : m.to.create.length ? 'paired folder / ' + m.to.create.join(' / ') : 'paired folder'] = true;
    });
    return Object.keys(kinds).join('; ');
  }

  return { FOLDER: FOLDER, STATUS: STATUS, parseFolderUrl: parseFolderUrl, keyHeader: keyHeader, blockReason: blockReason,
    isYearName: isYearName, plan: plan, destination: destination };
})();

if (typeof module !== 'undefined') module.exports = OldDrive;
