/**
 * Replacement copy of a signed Eagle application (Jim W., 2026-12-20). Rules in lib/eborPaperwork.js (replace*) and
 * lib/signatures.js (RR- series, signatures received outside the app).
 *
 * The signed application already went to Council but is hard to read (printed, signed on paper, rescanned). The EBoR
 * paperwork page in replacement mode (/committee/ebor-paperwork?replace=1; Dev page for now) re-signs the ORIGINAL Verified
 * Application, in one sitting (Save) or separately (Save partial: an RR- series on _Signatures; the other signer signs on
 * /sign, or signs the emailed copy in their own PDF app and a member uploads it). When every box is signed the copy is
 * filed under the standard -Signed name, the earlier copy goes to Archive as -Signed-replaced-YYYYMMDD, and the
 * "Council: Eagle paperwork (replacement)" email (5.1.c) is drafted in the Outbox, Cc the committee group only. The row
 * does NOT move: no Eagles to Date change, no "Signed paperwork sent" date; it stays on the "not yet acknowledged" list
 * until a member clicks "Council received the paperwork".
 *
 * Router actions (committee members; the existing paperwork actions take `replace: true` for this mode):
 *   eborOutsideStart  {session, recordId, slot, name, rep}  -> {uploadToken}   then eborPaperworkUpload (kind application)
 *   eborOutsideFinish {session, uploadToken}                -> {message, status, outboxId?}
 */
var REPLACEMENT_TEMPLATE_ = 'Council: Eagle paperwork (replacement)';

/** The Scout for replacement mode: Eagle Earned only. */
function replaceRecord_(recordId) {
  var rec = Records.get(String(recordId || ''));
  if (!rec || rec.section !== 'eagle_earned') throw userError_('That Scout is not at Eagle Earned any more. Reload the page.');
  return rec;
}

/** The Scout dropdown: Eagle Earned rows Council has not acknowledged, latest board first; the Demo Scout first. */
function replaceChoices_(s, today) {
  var cols = stageColumns_();
  var recs = Records.all(['scout_name', 'unit'].concat([cols.ebor, cols.svmbcReceived].filter(String))).map(function (r) {
    return { recordId: r.recordId, section: r.section, name: String(r.scout_name || ''), unit: String(r.unit || ''),
      boardYmd: cols.ebor ? Intake.dateKey(r[cols.ebor]) || '' : '', received: cols.svmbcReceived ? String(r[cols.svmbcReceived] || '') : '' };
  });
  var list = EborPaperwork.replaceChoices(recs).map(function (r) {
    return Object.assign(r, { stage: SettingsModel.sectionLabel(s, r.section) });
  });
  return EborPaperwork.withDemo({ scouts: list, selected: '' }, today);
}

/** The folder's Archive subfolder, or null (never created here). */
function archiveFolderOf_(folder) {
  if (!folder) return null;
  var it = folder.getFoldersByName(ScoutFiles.ARCHIVE);
  return it.hasNext() ? it.next() : null;
}

/** The Scout details for replacement mode (the Verified Applications in the folder and its Archive). */
function replaceScout_(req) {
  var s = getSettings_(), today = todayYmd_();
  var demo = EborPaperwork.isDemo(req.recordId);
  var D = EborPaperwork.DEMO;
  var rec = demo ? null : replaceRecord_(req.recordId);
  var scout = demo ? D.name : String(rec.fields.scout_name || ''), unit = demo ? D.unit : String(rec.fields.unit || '');
  var folder = demo ? demoFolder_(true) : folderForRecord_(rec, false);
  if (demo) demoEnsureVerified_(folder);
  var board = null;
  if (!demo) { try { board = EborPaperwork.boardFor(readSchedule_().rows, rec.recordId, today); } catch (e) { console.warn('replace board: ' + e); } }
  var cols = stageColumns_();
  var boardYmd = (EborPaperwork.parts(req.boardYmd) ? String(req.boardYmd) : '') ||
    (!demo && cols.ebor ? Intake.dateKey(rec.fields[cols.ebor]) : '') || (board && board.ymd) || (demo ? today : '');
  var committee = [];
  try { committee = committee_(); } catch (e) { /* suggestions only */ }
  var suggestions = { district: [], unit: [], people: [] };
  if (board) {
    suggestions.district = Booking.resolveWho(board.reps, committee).names;
    suggestions.unit = Units.parseBoard(board.boardMembers).map(function (m) { return m.name; }).filter(String);
    suggestions.people = Units.parseBoard(board.boardMembers).filter(function (m) { return m.name && m.email; }).map(function (m) { return { name: m.name, email: String(m.email).toLowerCase() }; });
  }
  if (demo) suggestions.district = committee.map(function (m) { return String(m.name || ''); }).filter(String);
  committee.forEach(function (m) { if (m.name && m.email) suggestions.people.push({ name: String(m.name), email: String(m.email).toLowerCase() }); });
  var top = folder ? paperworkFiles_(folder) : [], arch = archiveFolderOf_(folder);
  var pdfs = EborPaperwork.verifiedAnywhere(top, arch ? paperworkFiles_(arch) : []);
  var names = EagleDone.fileNames(scout, unit, boardYmd, Intake.namePart, Intake.unitPart);
  var problems = [];
  if (!boardYmd) problems.push('No EBoR date on the row: pick the Board of Review date.');
  if (!pdfs.length) problems.push('No Verified Application in the Scout\'s folder or its Archive. Only the original Verified Application can be re-signed (never a scan of a signed copy): put it in the folder, then reload.');
  var signed = top.filter(function (f) { return f.name.toLowerCase() === names.application.toLowerCase(); })[0];
  return {
    recordId: demo ? D.recordId : rec.recordId, demo: demo, replace: true, name: scout, unit: unit,
    stage: demo ? D.stage : SettingsModel.sectionLabel(s, rec.section),
    boardYmd: boardYmd, boardTime: board ? board.time : '', suggestions: suggestions,
    requirement7: EborPaperwork.mmddyy(boardYmd), problems: problems,
    folderUrl: folder ? 'https://drive.google.com/drive/folders/' + folder.getId() : '',
    verifiedId: pdfs.length ? pdfs[0].id : '', pdfs: pdfs,
    fileNames: { application: names.application }, alreadySigned: { application: false },
    earlierSigned: signed ? { name: signed.name, replacedName: EborPaperwork.replacedName(names.application, today) } : null,
    councilEmail: demo ? '' : String(s.councilEaglesEmail || '')
  };
}

/**
 * File a replacement and draft its email. o: {rec (null for the demo), folder, scout, unit, fileId (the signed copy:
 * an upload or the Partial at the top of the folder), boardYmd, why, signers (text for the log), verifiedId}.
 * -> {message, outboxId}
 */
function fileReplacement_(c, o) {
  var by = c.me.initials || c.email, demo = !o.rec, today = todayYmd_();
  var names = EagleDone.fileNames(o.scout, o.unit, o.boardYmd, Intake.namePart, Intake.unitPart);
  var filed = withLock_(function () {
    var f = DriveApp.getFileById(o.fileId);
    var top = listFolder_(o.folder);
    var plan = EborPaperwork.replacePlan(top.map(function (x) { return { id: x.id, name: x.name }; }), f.getId(), names, today, o.verifiedId);
    if (plan.toArchive.length) {
      var archive = childFolder_(o.folder, ScoutFiles.ARCHIVE);
      top.forEach(function (x) {
        var rn = plan.rename.filter(function (r) { return r.id === x.id; })[0];
        if (rn) x.file.setName(rn.name);
        if (plan.toArchive.indexOf(x.id) >= 0) x.file.moveTo(archive);
      });
    }
    f.setName(names.application);
    f.moveTo(o.folder);
    return { id: f.getId(), name: names.application, renamed: plan.rename.map(function (r) { return r.name; }) };
  });

  var s = getSettings_(), why = EborPaperwork.cleanWhy(o.why);
  var vars = { scout: o.scout, unitName: EagleDone.unitName(o.unit), date: EagleDone.longDate(o.boardYmd),
    reasonLine: why ? 'Why: ' + why + (/[.!?]$/.test(why) ? '' : '.') : '', senderName: String(c.me.name || c.email) };
  var res = null, note = '';
  try {
    var cp = reviewBuiltIn_(TemplateCatalog.get(REPLACEMENT_TEMPLATE_), vars);
    var att = [{ id: filed.id, name: filed.name }];
    res = mailFromTemplate_(REPLACEMENT_TEMPLATE_, vars, demo
      ? { committee: true, outbox: true, by: c.email, recordId: '', scout: o.scout, demo: true, demoTo: c.email, to: [c.email], cc: '',
        subject: cp.subject, body: cp.body, attachments: att }
      : { committee: true, outbox: true, by: c.email, recordId: o.rec.recordId, scout: o.scout,
        to: [String(s.councilEaglesEmail || '')].filter(String), cc: [s.committeeGroupEmail].filter(String).join(', '),
        subject: cp.subject, body: cp.body, attachments: att });
  } catch (e) { console.error('replacement email: ' + (e && e.stack || e)); note = ' The replacement email could not be drafted (' + e.message + '): send ' + filed.name + ' to Council by hand.'; }
  var queued = !!(res && res.queued);
  if (res && !queued) note = ' No replacement email was drafted (' + (res.reason || 'template Off') + ').';
  if (!demo && !String(s.councilEaglesEmail || '').trim()) note += ' Settings → councilEaglesEmail is empty: add the address in the Outbox.';

  if (demo) {
    try { Tabs.append(ACTIVITY_TAB, { 'When': new Date(), 'Scout': o.scout, 'Unit': o.unit, 'Record ID': EborPaperwork.DEMO.recordId, 'Entry': 'Replacement demo run by ' + by, 'By': by }); }
    catch (e) { console.warn('Demo activity not recorded: ' + e); }
  } else {
    addRecordNote_(o.rec.recordId, EborPaperwork.replaceLogLine(Intake.shortDate(new Date()), by, o.boardYmd, o.signers, why, filed.name, filed.renamed, queued));
  }
  return { message: (demo ? 'Demo: ' : o.scout + ': ') + 'replacement signed application filed as ' + filed.name +
    (filed.renamed.length ? ' (the earlier copy is in Archive as ' + filed.renamed.join(', ') + ')' : '') + '.' +
    (queued ? (demo ? ' A [DEMO] replacement email, To you only, is ready in the Outbox.' : ' The replacement email to Council is ready in the Outbox.') : '') +
    note + (demo ? '' : ' The row stays at Eagle Earned.'), outboxId: queued ? res.id : '' };
}

/** In-room Save in replacement mode (both boxes signed on this device). ctx: the paperwork token's context. */
function replaceFinish_(c, ctx, up) {
  var demo = EborPaperwork.isDemo(ctx.recordId), D = EborPaperwork.DEMO;
  var rec = demo ? null : replaceRecord_(ctx.recordId);
  var folder = demo ? demoFolder_(true) : folderForRecord_(rec, true);
  var signers = 'Requirement 7: ' + ((ctx.sign && ctx.sign.application) || []).map(function (x) { return x.name + (x.rep ? ' (DAC/Council)' : ''); }).join(', ') + ', signed in one sitting';
  var r = fileReplacement_(c, { rec: rec, folder: folder, scout: demo ? D.name : String(rec.fields.scout_name || ''),
    unit: demo ? D.unit : String(rec.fields.unit || ''), fileId: up.application.fileId, boardYmd: ctx.boardYmd, why: ctx.why,
    signers: signers, verifiedId: ctx.verifiedId });
  if (!demo) closeSignatureSeries_(rec.recordId, c.me.initials || c.email);
  return r;
}

// ---------- a box signed outside the app (emailed copy, signed in the signer's own PDF app, uploaded) ----------

function actionEborOutsideStart_(req) {
  var c = committeeMe_(req.session);
  signatureTab_();
  var rec = eborRecord_(req.recordId, !!req.replace);
  var st = Signatures.state(Signatures.series(signatureRows_(), rec.recordId), Date.now());
  var ck = Signatures.checkOutside(req.slot, req.name, req.rep, st);
  if (ck.errors.length) throw userError_(ck.errors.join(' '));
  var token = Identity.makeToken(Utilities.getUuid);
  CacheService.getScriptCache().put('ep:' + token, JSON.stringify({ recordId: rec.recordId, email: c.email, outside: ck.clean,
    requestId: st.requestId, batchId: 'EO-' + Date.now().toString(36).toUpperCase(), uploads: [] }), EBOR_PAPERWORK_TOKEN_SECONDS);
  return { uploadToken: token };
}

function actionEborOutsideFinish_(req) {
  var c = committeeMe_(req.session);
  var ctx = eborPaperworkContext_(req.uploadToken);
  if (!ctx.outside) throw userError_('This step was not started as an upload of a copy signed outside the app. Please start again.');
  var up = ctx.uploads.filter(function (u) { return u.kind === 'application'; })[0];
  if (!up) throw userError_('The signed copy must arrive first. Please try again.');
  var rec = eborRecord_(ctx.recordId);
  var by = c.me.initials || c.email, scout = String(rec.fields.scout_name || '');
  var folder = folderForRecord_(rec, true);
  var names = Signatures.partialNames(EagleDone.fileNames(scout, rec.fields.unit, boardYmdFor_(rec), Intake.namePart, Intake.unitPart));
  var res = withLock_(function () {
    var rows = Signatures.series(signatureRows_(), rec.recordId), st = Signatures.state(rows, Date.now());
    if (st.requestId !== ctx.requestId) throw userError_('The paperwork was saved again since you started (a new Save partial). Reload the page.');
    var ck = Signatures.checkOutside(ctx.outside.slot, ctx.outside.name, ctx.outside.rep, st);
    if (ck.errors.length) throw userError_(ck.errors.join(' '));
    // The uploaded copy becomes the Partial; the one it replaces goes to Archive.
    var f = DriveApp.getFileById(up.fileId);
    f.setName(names.application);
    f.moveTo(folder);
    var top = listFolder_(folder);
    var old = EborPaperwork.archivePlan(top.map(function (x) { return { id: x.id, name: x.name }; }), [f.getId()], names, '');
    if (old.length) { var archive = childFolder_(folder, ScoutFiles.ARCHIVE); top.forEach(function (x) { if (old.indexOf(x.id) >= 0) x.file.moveTo(archive); }); }
    Signatures.newRows([{ name: ck.clean.name, rep: ck.clean.rep, slots: [ck.clean.slot], note: 'signed outside the app; uploaded by ' + by }], {
      id: function () { return newSignatureId_('SG'); }, requestId: st.requestId, recordId: rec.recordId, scout: scout, askedBy: by,
      now: Date.now(), status: Signatures.STATUS.signed }).forEach(function (r) { Tabs.append(Signatures.TAB, r); });
    var closed = Signatures.closedByOutside(st.pending, Object.keys(st.signed).concat([ck.clean.slot]));
    closed.forEach(function (r) { Tabs.update(Signatures.TAB, r.row, { 'Status': Signatures.STATUS.cancelled, 'Note': 'signed outside the app (uploaded by ' + by + ')' }); });
    return { clean: ck.clean, closed: closed, archived: old.length };
  });
  CacheService.getScriptCache().remove('ep:' + req.uploadToken);
  addRecordNote_(rec.recordId, Intake.shortDate(new Date()) + ' [' + by + '] ' + Signatures.slotLabel(res.clean.slot) + ' signed outside the app by ' +
    res.clean.name + (res.clean.rep ? ' (DAC/Council)' : '') + ': the copy they signed was uploaded by ' + by + '.' +
    (res.closed.length ? ' Request to ' + res.closed.map(function (r) { return r.name; }).join(', ') + ' closed.' : ''));
  var msg = 'Saved: ' + res.clean.name + ' signed ' + Signatures.slotLabel(res.clean.slot) + '.';
  var st2 = Signatures.state(Signatures.series(signatureRows_(), rec.recordId), Date.now());
  if (st2.complete) {
    var fin = null;
    try { fin = finishSeries_(c, Records.get(rec.recordId) || rec, false); }
    catch (e) { console.error('outside finish: ' + (e && e.stack || e)); msg += ' Every box is signed, but filing failed (' + (e.userMessage || e.message) + '): click Finish.'; }
    if (fin && fin.needsConfirm) msg += ' Every box is signed. Check, then click Finish: ' + fin.warnings.join(' ');
    else if (fin) return { message: msg + ' ' + fin.message, outboxId: fin.outboxId || '', status: null };
  }
  return { message: msg, status: signatureStatus_(rec) };
}
