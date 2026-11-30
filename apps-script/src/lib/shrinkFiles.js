/**
 * ShrinkFiles: pure rules for the dashboard's "Shrink PDFs…" (Jim W., 2026-11-30).
 *
 * The common case: a Scout's upload failed for size, the Scout sent a Drive link, and a committee member put the
 * full-size PDF (or a Drive shortcut to it) in the Scout's folder. The committee member's browser makes the smaller
 * copy (web/js/pdfShrink.js); the script only lists, hands the file over in chunks (Apps Script moves at most ~50 MB
 * per request) and files the copy next to the original as "<name>-compressed.pdf". The original is left alone.
 */
var ShrinkFiles = (function () {
  var CHUNK = 8 * 1024 * 1024;           // per shrinkChunk response (base64 ≈ 11 MB)
  var LARGE = 5 * 1024 * 1024;           // listed as worth shrinking
  var SAVE_MAX = 30 * 1024 * 1024;       // a smaller copy bigger than this is refused (request size)
  var PDF = 'application/pdf';
  var SHORTCUT = 'application/vnd.google-apps.shortcut';

  function str(v) { return v == null ? '' : String(v).trim(); }
  function isPdf(mime, name) { return mime === PDF || /\.pdf$/i.test(str(name)); }
  function isCompressed(name) { return /-compressed\.pdf$/i.test(str(name)); }

  /** "Proposal.pdf" -> "Proposal-compressed.pdf"; already compressed or no extension handled too. */
  function compressedName(name) {
    var base = str(name).replace(/\.pdf$/i, '').replace(/-compressed$/i, '');
    return (base || 'file') + '-compressed.pdf';
  }

  /**
   * entries: [{id, name, mime, bytes, where: 'top'|'Archive', shortcut?: {targetId, targetMime, readable, bytes}}]
   * -> rows for the page, largest first: {id (the file to read: the shortcut's target), name, bytes, where,
   *    shortcut, readable, large, copy (name of an existing smaller copy in the same place, else '')}.
   * Smaller copies themselves are not listed.
   */
  function candidates(entries, minBytes) {
    var min = minBytes == null ? LARGE : minBytes;
    var list = entries || [];
    var copies = {};
    list.forEach(function (e) { if (isCompressed(e.name)) copies[e.where + '|' + str(e.name).toLowerCase()] = e.name; });
    return list.filter(function (e) {
      if (isCompressed(e.name)) return false;
      if (e.mime === SHORTCUT) return !!e.shortcut && e.shortcut.targetMime === PDF;
      return isPdf(e.mime, e.name);
    }).map(function (e) {
      var sc = e.mime === SHORTCUT;
      var bytes = sc ? Number(e.shortcut.bytes) || 0 : Number(e.bytes) || 0;
      var readable = sc ? !!e.shortcut.readable : true;
      return {
        id: sc ? e.shortcut.targetId : e.id, name: str(e.name), bytes: bytes, where: e.where, shortcut: sc,
        readable: readable, large: readable && bytes >= min,
        copy: copies[e.where + '|' + compressedName(e.name).toLowerCase()] || ''
      };
    }).sort(function (a, b) { return (b.large - a.large) || (b.bytes - a.bytes); });
  }

  /** '' if [offset, offset+CHUNK) is a valid chunk of a `size`-byte file, else why not. */
  function chunkProblem(offset, size) {
    var o = Number(offset);
    if (!(o >= 0) || Math.floor(o) !== o || o % CHUNK) return 'Bad offset.';
    if (o >= size) return 'Offset past the end of the file.';
    return '';
  }
  /** Byte range header value for the chunk at `offset`. */
  function range(offset, size) { return 'bytes=' + offset + '-' + (Math.min(offset + CHUNK, size) - 1); }

  /** '' if `bytes` (decoded upload) can be filed as the smaller copy of a `before`-byte original. */
  function saveProblem(bytes, before) {
    if (!bytes || bytes.length < 5) return 'Nothing was sent.';
    if (String.fromCharCode(bytes[0] & 255, bytes[1] & 255, bytes[2] & 255, bytes[3] & 255) !== '%PDF') return 'That is not a PDF.';
    if (bytes.length > SAVE_MAX) return 'The smaller copy is still ' + mb(bytes.length) + ', too big to save from here.';
    if (before && bytes.length >= before) return 'The copy is not smaller than the original.';
    return '';
  }

  function mb(b) { return (Math.round(Number(b) / 104857.6) / 10).toFixed(1) + ' MB'; }

  /** Log line: "Smaller copy of <name> (96.2 MB → 4.6 MB, 7 photos resized): <copy>". */
  function noteLine(source, copyName, before, after, photos) {
    var n = Number(photos) || 0;
    return 'Smaller copy of ' + source + ' (' + mb(before) + ' → ' + mb(after) +
      (n ? ', ' + n + ' photo' + (n === 1 ? '' : 's') + ' resized' : '') + '): ' + copyName;
  }

  return {
    CHUNK: CHUNK, LARGE: LARGE, SAVE_MAX: SAVE_MAX, PDF: PDF, SHORTCUT: SHORTCUT,
    isCompressed: isCompressed, compressedName: compressedName, candidates: candidates,
    chunkProblem: chunkProblem, range: range, saveProblem: saveProblem, mb: mb, noteLine: noteLine
  };
})();

if (typeof module !== 'undefined') module.exports = ShrinkFiles;
