/**
 * Submission Check adapter (Jim W., 2026-12-06). Rules in lib/proposalCheck.js; the PDF is read in the Scout's browser
 * (web/js/proposalCheck.js) and the result comes with the ESSPP upload (the `check` field of uploadIntakeFile /
 * uploadUpdateFile, kept in the Uploads Log's Check column until the check has run).
 *
 * After a Proposal is filed on a Candidate Record (first submission, a submission matched to an existing record, a Scout
 * Update with a new ESSPP), runSubmissionCheck_:
 *   1. evaluates it (🟢 Ready / 🟡 Check / 🔴 Missing),
 *   2. writes the flag to the tracking tab's "Submission check" column (machine name submission_check; the dashboard
 *      shows it as a tag next to the Scout's name),
 *   3. puts the whole list in the Scout's Log,
 *   4. when there is something to tell the Scout and the record is still before the Pre-Review Call, drafts the
 *      "Proposal incomplete" email into the Outbox (Pending). It is never sent and the stage never changes here: a
 *      member reads it, then sends it and moves the Scout, or moves the Scout on (human in the loop).
 * The Uploads Log's Check cell is then replaced by the flag: the field values the browser read don't stay there.
 * Every failure is caught and logged: the check must never get in the way of filing a Proposal.
 * Settings → submissionCheck = FALSE turns it all off (Jim W., 2026-12-06); flags already written stay.
 */
var SUBMISSION_CHECK_COLUMN = 'submission_check';
var SUBMISSION_CHECK_LABEL = 'Submission check';
/** Stages where the "Proposal incomplete" draft makes sense (its wording: before the Pre-Review Call). */
var SUBMISSION_CHECK_DRAFT_SECTIONS = ['proposal_received', 'proposal_incomplete'];
var SUBMISSION_CHECK_MAX_JSON = 45000;

/** Settings → submissionCheck (default TRUE). FALSE turns the whole check off: nothing kept, flagged, logged or drafted. */
function submissionCheckOn_() {
  try { return getSettings_().submissionCheck !== false; } catch (e) { return false; }
}

/** The Check cell for one upload: the browser's JSON (ESSPP only), or ''. Called by storeUpload_. */
function submissionCheckCell_(req) {
  if (String(req.tag || '') !== 'ESSPP' || !req.check || !submissionCheckOn_()) return '';
  var json = String(req.check);
  if (json.length > SUBMISSION_CHECK_MAX_JSON) json = JSON.stringify({ v: 1, error: 'check data too large' });
  ensureTabColumn_(UPLOADS_TAB, 'Check');
  return json;
}

/** The tracking column, added after Unit the first time it is needed (Setup / repair adds it too). -> true when present */
function ensureSubmissionCheckColumn_() {
  if (Records.columns().indexOf(SUBMISSION_CHECK_COLUMN) >= 0) return true;
  try { ensureTrackingColumn_(SUBMISSION_CHECK_COLUMN, SUBMISSION_CHECK_LABEL, ['unit', 'scout_name']); }
  catch (e) { console.warn('ensureSubmissionCheckColumn_: ' + e); }
  Records.invalidate();
  return Records.columns().indexOf(SUBMISSION_CHECK_COLUMN) >= 0;
}

/**
 * recordId: the record the files were filed on; uploads: that batch's Uploads Log rows (after attachFiles_).
 * opts.fromScout: the Scout's own upload pages, which always send a check (none = the browser couldn't read it).
 * -> the ProposalCheck result, or null when the batch had no Proposal to check.
 */
function runSubmissionCheck_(recordId, uploads, opts) {
  opts = opts || {};
  if (!submissionCheckOn_()) return null;                        // Settings → submissionCheck = FALSE
  try {
    var proposals = (uploads || []).filter(function (u) { return u['File type'] === 'ESSPP'; });
    if (!proposals.length) return null;
    var u = proposals[proposals.length - 1];
    var raw = String(u['Check'] || '');
    if (!raw && !opts.fromScout) return null;                    // a member's "Add files…": no automatic check
    var rec = Records.get(recordId);
    if (!rec) return null;
    var others = (uploads || []).filter(function (x) { return x !== u; }).map(function (x) { return String(x['File type'] || ''); });
    var r = ProposalCheck.evaluate(ProposalCheck.parse(raw), { unit: rec.fields.unit, otherTags: others });
    var day = Intake.shortDate(new Date());
    if (ensureSubmissionCheckColumn_()) {
      Records.update(recordId, (function () { var o = {}; o[SUBMISSION_CHECK_COLUMN] = ProposalCheck.cellText(r, day); return o; })());
    }
    addRecordNote_(recordId, day + ' ' + ProposalCheck.logText(r, String(u['Stored name'] || '')));
    if (u._row && raw) {
      withLock_(function () { Tabs.update(UPLOADS_TAB, u._row, { 'Check': ProposalCheck.label(r.flag) }); });
    }
    var note = ProposalCheck.emailNote(r);
    if (note && r.flag !== 'green' && SUBMISSION_CHECK_DRAFT_SECTIONS.indexOf(rec.section) >= 0) draftSubmissionCheck_(rec, note);
    return r;
  } catch (e) {
    console.error('Submission check failed for ' + recordId + ': ' + (e && e.stack || e));
    try { addRecordNote_(recordId, Intake.shortDate(new Date()) + ' [Submission check] could not run (' + (e && e.message || e) + '): check the Proposal by hand.'); }
    catch (e2) { /* the log line is a courtesy */ }
    return null;
  }
}

/** "Proposal incomplete" (1.3.b) into the Outbox, Pending, by the tool: To the Scout, Cc the parent and the committee. */
function draftSubmissionCheck_(rec, note) {
  var s = getSettings_();
  var scout = String(rec.fields.scout_name || '');
  var key = 'Proposal incomplete';
  var vars = { scout: scout, firstName: EagleDone.firstName(scout, rec.fields.preferred_name), unit: String(rec.fields.unit || ''),
    pageLink: pageUrl_(), note: note, date: StageActions.nice(todayYmd_()) };
  var plain = reviewBuiltIn_(TemplateCatalog.get(key), vars);
  var fam = familyMsg_(rec.fields, s.committeeGroupEmail);
  mailFromTemplate_(key, vars, { committee: true, outbox: true, by: 'Submission check', recordId: rec.recordId, scout: scout,
    to: fam.to, cc: fam.cc, keepCc: fam.keepCc, subject: plain.subject, body: plain.body });
}
