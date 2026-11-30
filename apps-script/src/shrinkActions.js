/**
 * Shrink PDFs in a Scout's folder (Jim W., 2026-11-30): Dashboard → Scout detail → "Shrink PDFs…". Lists the PDFs at
 * the top level and in Archive, including Drive shortcuts to PDFs (a committee member often drops a shortcut to the
 * Scout's own copy). The committee member's browser downloads the file in chunks, makes the smaller copy
 * (web/js/pdfShrink.js) and sends it back; it is filed next to the original as "<name>-compressed.pdf" (replacing an
 * older smaller copy of the same name) and logged. The original is not changed. Rules: lib/shrinkFiles.js.
 *
 * Router actions (committee members only):
 *   shrinkList  {session, recordId}                                    -> {files, folderUrl, chunk}
 *   shrinkChunk {session, recordId, fileId, offset}                    -> {data (base64), size}
 *   shrinkSave  {session, recordId, fileId, data, photos}              -> {name, message}
 */
var SHRINK_CACHE_SECONDS = 6 * 60 * 60;

function shrinkRecord_(req) {
  var c = committeeMe_(req.session);
  var rec = Records.get(String(req.recordId || ''));
  if (!rec) throw userError_('That Scout is no longer on the tracking tab. Reload the page.');
  return { c: c, rec: rec };
}

function shrinkArchive_(folder) {
  var it = folder.getFoldersByName(ScoutFiles.ARCHIVE);
  return it.hasNext() ? it.next() : null;
}

/** Files at the top level and in Archive, with shortcut targets resolved where this account can read them. */
function shrinkEntries_(folder) {
  var out = [];
  var places = [[folder, 'top']];
  var archive = shrinkArchive_(folder);
  if (archive) places.push([archive, 'Archive']);
  places.forEach(function (p) {
    var it = p[0].getFiles();
    while (it.hasNext()) {
      var f = it.next();
      var e = { id: f.getId(), name: f.getName(), mime: String(f.getMimeType() || ''), bytes: Number(f.getSize()) || 0, where: p[1] };
      if (e.mime === ShrinkFiles.SHORTCUT) {
        e.shortcut = { targetId: String(f.getTargetId() || ''), targetMime: String(f.getTargetMimeType() || ''), readable: false, bytes: 0 };
        if (e.shortcut.targetMime === ShrinkFiles.PDF) {
          try { e.shortcut.bytes = Number(DriveApp.getFileById(e.shortcut.targetId).getSize()) || 0; e.shortcut.readable = true; }
          catch (err) { /* the target is in someone's own Drive and not shared with this account */ }
        }
      }
      out.push(e);
    }
  });
  return out;
}

function shrinkCacheKey_(email, recordId) { return 'shr:' + recordId + ':' + email; }

/** List and remember which file ids this member may read for this Scout: {id: {name, bytes, where}}. */
function shrinkRows_(c, rec) {
  var folder = folderForRecord_(rec, false);
  if (!folder) throw userError_('No folder found for ' + rec.fields.scout_name + '.');
  var rows = ShrinkFiles.candidates(shrinkEntries_(folder));
  var allowed = {};
  rows.forEach(function (r) { if (r.readable) allowed[r.id] = { name: r.name, bytes: r.bytes, where: r.where }; });
  CacheService.getScriptCache().put(shrinkCacheKey_(c.email, rec.recordId), JSON.stringify(allowed), SHRINK_CACHE_SECONDS);
  return { folder: folder, rows: rows, allowed: allowed };
}

function shrinkAllowed_(c, rec, fileId) {
  var raw = CacheService.getScriptCache().get(shrinkCacheKey_(c.email, rec.recordId));
  var allowed = raw ? JSON.parse(raw) : shrinkRows_(c, rec).allowed;
  var hit = allowed[String(fileId || '')];
  if (!hit) throw userError_('That file is not in ' + rec.fields.scout_name + '\'s folder any more. Reload the list.');
  return hit;
}

function actionShrinkList_(req) {
  var x = shrinkRecord_(req);
  var r = shrinkRows_(x.c, x.rec);
  return { folderUrl: 'https://drive.google.com/drive/folders/' + r.folder.getId(), files: r.rows, chunk: ShrinkFiles.CHUNK };
}

function actionShrinkChunk_(req) {
  var x = shrinkRecord_(req);
  var hit = shrinkAllowed_(x.c, x.rec, req.fileId);
  var offset = Number(req.offset);
  var problem = ShrinkFiles.chunkProblem(offset, hit.bytes);
  if (problem) throw userError_(problem);
  var res = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(String(req.fileId)) +
      '?alt=media&supportsAllDrives=true', {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), Range: ShrinkFiles.range(offset, hit.bytes) },
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  if (code !== 206 && !(code === 200 && hit.bytes <= ShrinkFiles.CHUNK)) {
    console.error('shrinkChunk ' + code + ': ' + res.getContentText().slice(0, 300));
    throw userError_('Drive would not hand over ' + hit.name + ' (' + code + '). Try again in a minute.');
  }
  return { data: Utilities.base64Encode(res.getContent()), size: hit.bytes };
}

function actionShrinkSave_(req) {
  var x = shrinkRecord_(req);
  var hit = shrinkAllowed_(x.c, x.rec, req.fileId);
  var bytes = Utilities.base64Decode(String(req.data || ''));
  var problem = ShrinkFiles.saveProblem(bytes, hit.bytes);
  if (problem) throw userError_(problem);
  var folder = folderForRecord_(x.rec, false);
  if (!folder) throw userError_('No folder found for ' + x.rec.fields.scout_name + '.');
  var place = hit.where === 'Archive' ? (shrinkArchive_(folder) || folder) : folder;
  var name = ShrinkFiles.compressedName(hit.name);
  var old = place.getFilesByName(name);
  while (old.hasNext()) old.next().setTrashed(true);           // an earlier smaller copy of the same file
  place.createFile(Utilities.newBlob(bytes, ShrinkFiles.PDF, name));
  var by = x.c.me.initials || x.c.email;
  addRecordNote_(x.rec.recordId, Intake.shortDate(new Date()) + ' [' + by + '] ' +
    ShrinkFiles.noteLine(hit.name, name, hit.bytes, bytes.length, req.photos));
  CacheService.getScriptCache().remove(shrinkCacheKey_(x.c.email, x.rec.recordId));
  return { name: name, message: 'Saved ' + name + ' (' + ShrinkFiles.mb(bytes.length) + ') next to ' + hit.name +
    ' (' + ShrinkFiles.mb(hit.bytes) + ')' + (hit.where === 'Archive' ? ' in Archive' : '') + '. The original is unchanged.' };
}
