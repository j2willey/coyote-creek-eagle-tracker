/**
 * Projects (Jim W., 2026-11-28): the dashboard's Projects tab, to spot a Scout redoing a project his unit already did,
 * or borrowing another Scout's. Every project the tool knows: current records (any stage, proposals in review included),
 * the Eagle Archive (past years' Eagles, back to 2020) and the Closed Archive. Pure: rows in, rows out.
 *   row: {unit, name, folder (Drive URL or ''), project, beneficiary, address, approved ('YYYY-MM-DD' or ''), ebor (same), status,
 *         inReview (proposal not approved yet), source: 'current' | 'eagle' | 'closed',
 *         type, desc: the generic project type and the proposal's description (columns survey_type, survey_desc; '' when none),
 *         ld: true when any of the row's units is a Lien Doan unit (Unit Info's "Lien Doan" check box; see markLd)}
 * Default order: proposals still in review first (they are the ones to check), then by Proposal approved, newest
 * first; no approval date last.
 */
var Projects = (function () {
  function str(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }
  function folderUrl(id) { var x = str(id); return !x ? '' : /^https?:/.test(x) ? x : 'https://drive.google.com/drive/folders/' + x; }

  function row(o) {
    return { unit: str(o.unit), name: str(o.name), folder: folderUrl(o.folder), project: str(o.project), beneficiary: str(o.beneficiary),
      address: str(o.address), approved: /^\d{4}-\d{2}-\d{2}$/.test(str(o.approved)) ? str(o.approved) : '',
      ebor: /^\d{4}-\d{2}-\d{2}$/.test(str(o.ebor)) ? str(o.ebor) : '', status: str(o.status),
      inReview: !!o.inReview, source: o.source || 'current', recordId: str(o.recordId), type: str(o.type), desc: str(o.desc) };
  }

  /** Lists from the three places -> one list, in the default order. A record found twice (current + archive) shows once. */
  function list(current, archive, closed) {
    var seen = {}, out = [];
    [].concat(current || [], archive || [], closed || []).map(row).forEach(function (r) {
      if (!r.name || !(r.project || r.beneficiary)) return;          // nothing to compare
      if (r.recordId) { if (seen[r.recordId]) return; seen[r.recordId] = true; }
      out.push(r);
    });
    return order(out);
  }

  function order(rows) {
    return rows.map(function (r, i) { r._i = i; return r; }).sort(function (a, b) {
      if (a.inReview !== b.inReview) return a.inReview ? -1 : 1;
      if (!a.approved !== !b.approved) return a.approved ? -1 : 1;
      if (a.approved !== b.approved) return a.approved < b.approved ? 1 : -1;
      return a._i - b._i;
    }).map(function (r) { delete r._i; return r; });
  }

  /** A typed date ("6/14/2021", "6/14/21", "2021-06-14") -> 'YYYY-MM-DD'; '' when not a date (older archive rows). */
  function textYmd(v) {
    var x = str(v), m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(x);
    var y, mo, d;
    if (m) { y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]); mo = Number(m[1]); d = Number(m[2]); }
    else if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(x))) { y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]); }
    else return '';
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    return y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2);
  }

  /**
   * Marks rows whose unit cell names a Lien Doan unit. ldCodes: unit codes ('t230', 'c817'); codesOf: the unit cell ->
   * its unit codes (Units.codes). A Scout in two units counts when either one is.
   */
  function markLd(rows, ldCodes, codesOf) {
    var set = {};
    (ldCodes || []).forEach(function (c) { if (c) set[c] = true; });
    (rows || []).forEach(function (r) { r.ld = (codesOf(r.unit) || []).some(function (c) { return !!set[c]; }); });
    return rows;
  }

  return { row: row, list: list, order: order, folderUrl: folderUrl, textYmd: textYmd, markLd: markLd };
})();

if (typeof module !== 'undefined') module.exports = Projects;
