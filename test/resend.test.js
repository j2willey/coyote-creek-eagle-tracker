// Replacement copy of a signed Eagle application (2026-12-20): the whole server path through the real Apps Script files,
// with a fake Drive and in-memory tabs (same harness as remoteSigning.test.js). Fictional people only.
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const SRC = path.resolve(__dirname, '../apps-script/src');
const listJs = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d =>
  d.isDirectory() ? listJs(path.join(dir, d.name)) : d.name.endsWith('.js') ? [path.join(dir, d.name)] : []);
const PDF = Buffer.from('%PDF-1.4 fake').toString('base64');
const GROUP = 'group@example.org', COUNCIL = 'eagles@example.org';
const SIGNED = 'Theodore_Sample-T999_EagleApplication-Signed.pdf';
const VERIFIED = 'Theodore_Sample-T999_EagleApplication-Verified.pdf';

let seq = 0;
function makeDrive() {
  const byId = {};
  const iter = list => { let i = 0; return { hasNext: () => i < list.length, next: () => list[i++] }; };
  class Folder {
    constructor(name, parent) { this.id = 'D' + (++seq); this.name = name; this.parent = parent; this.folders = []; this.files = []; byId[this.id] = this; }
    getId() { return this.id; } getName() { return this.name; } isTrashed() { return false; }
    getFoldersByName(n) { return iter(this.folders.filter(f => f.name === n)); }
    createFolder(n) { const f = new Folder(n, this); this.folders.push(f); return f; }
    getFiles() { return iter(this.files.slice()); }
    createFile(blob) { const f = new File(blob.name, 'application/pdf', blob.bytes, this); this.files.push(f); return f; }
  }
  class File {
    constructor(name, mime, bytes, parent) { this.id = 'F' + (++seq); this.name = name; this.mime = mime; this.bytes = bytes; this.parent = parent; this.t = 1000 + seq; byId[this.id] = this; }
    getId() { return this.id; } getName() { return this.name; } setName(n) { this.name = n; return this; }
    getMimeType() { return this.mime; } getSize() { return this.bytes.length; } getLastUpdated() { return new Date(this.t); }
    getBlob() { return { getBytes: () => this.bytes, getContentType: () => this.mime }; }
    moveTo(folder) { this.parent.files = this.parent.files.filter(f => f !== this); this.parent = folder; folder.files.push(this); this.t = 5000 + (++seq); return this; }
  }
  return { byId, Folder, File, api: { getFolderById: id => byId[id], getFileById: id => { if (!(byId[id] instanceof File)) throw new Error('no file ' + id); return byId[id]; } } };
}

describe('Replacement copy: re-sign the Verified Application after it went to Council', () => {
  let ctx, drive, log, folder, intake, tabs, who, rec, other;
  const run = code => vm.runInContext(code, ctx);
  const call = req => { ctx.__req = req; return run('dispatch_(__req)'); };
  const sig = () => tabs['_Signatures'];
  const top = () => folder.files.map(f => f.name).sort();
  const archiveOf = f => f.folders.find(x => x.name === 'Archive') || { files: [] };
  const archived = () => archiveOf(folder).files.map(f => f.name).sort();
  const replacements = () => log.mail.filter(m => m.key === 'Council: Eagle paperwork (replacement)');

  beforeEach(() => {
    seq = 0;
    drive = makeDrive();
    log = { sent: [], notes: [], council: [], moved: [], mail: [], counts: 0 };
    tabs = { '_Signatures': [], 'Uploads Log': [] };
    who = { s: 'ab@example.org', sam: 'sam@example.org' };
    ctx = vm.createContext({ console: { log() {}, warn() {}, error() {} } });
    for (const f of listJs(SRC).sort()) vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f });
    folder = new drive.Folder('Theodore Sample - T999', null);
    intake = new drive.Folder('_Intake Queue', null);
    // As after an in-room signing: the Verified Application in Archive; the (illegible) signed copy at the top.
    const arch = folder.createFolder('Archive');
    arch.files.push(new drive.File(VERIFIED, 'application/pdf', [37, 80, 68, 70], arch));
    folder.files.push(new drive.File(SIGNED, 'application/pdf', [37, 80, 68, 70, 1], folder));
    folder.files.push(new drive.File('Theodore_Sample-T999_EBoR-20261210-01.jpg', 'image/jpeg', [1], folder));
    rec = { recordId: 'R-1', section: 'eagle_earned', fields: { scout_name: 'Theodore Sample', unit: 'T999', ebor_date: '2026-12-10', svmbc_received: '' } };
    other = { recordId: 'R-2', section: 'eagle_earned', fields: { scout_name: 'Owen Patrick Fairbanks', unit: 'T999', ebor_date: '2026-12-01', svmbc_received: '*' } };
    const cache = {};
    const committee = [{ name: 'Pat Reviewer', initials: 'AB', email: 'ab@example.org', role: '' }];
    Object.assign(ctx, {
      DriveApp: drive.api,
      CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } }) },
      Utilities: { getUuid: () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, () => Math.floor(Math.random() * 16).toString(16)),
        base64Decode: s => Array.from(Buffer.from(s, 'base64')), base64Encode: b => Buffer.from(b).toString('base64'), formatDate: () => '12/21/2026',
        newBlob: (bytes, mime, name) => ({ bytes, mime, name }) },
      Session: { getScriptTimeZone: () => 'America/Los_Angeles' },
      SpreadsheetApp: { getActive: () => ({ getSheetByName: n => (tabs[n] ? {} : null) }) },
      getSettings_: () => ({ intakeFolderId: intake.id, committeeGroupEmail: GROUP, councilEaglesEmail: COUNCIL, webOrigin: 'https://tracker.example.org',
        maxUploadMB: 20, signatureDays: 14, testMode: true, sections: [] }),
      todayYmd_: () => '2026-12-21',
      sessionEmail_: s => who[s],
      committeeMe_: s => { if (who[s] !== 'ab@example.org') throw Object.assign(new Error('not a member'), { userMessage: 'not a member' }); return { email: 'ab@example.org', me: committee[0], committee }; },
      committeeAll_: () => committee, committee_: () => committee,
      withLock_: fn => fn(),
      templateTabs_: () => null,
      sendMail_: m => { log.sent.push(m); return { send: true }; },
      Tabs: {
        read: n => (tabs[n] || []).map((r, i) => ({ ...r, _row: i + 2 })),
        append: (n, row) => { (tabs[n] = tabs[n] || []).push({ ...row }); return tabs[n].length + 1; },
        update: (n, rowNum, obj) => { Object.assign(tabs[n][rowNum - 2], obj); }
      },
      Records: {
        get: id => (id === 'R-1' ? rec : id === 'R-2' ? other : null), findByEmail: () => [],
        all: names => [rec, other].map(r => Object.assign({ recordId: r.recordId, section: r.section }, ...names.map(n => ({ [n]: r.fields[n] }))))
      },
      units_: () => [],
      folderForRecord_: () => folder,
      addRecordNote_: (id, line) => { log.notes.push(line); },
      readSchedule_: () => ({ rows: [] }),
      stageColumns_: () => ({ ebor: 'ebor_date', svmbcReceived: 'svmbc_received', signedSent: 'signed_sent' }),
      draftCouncilPaperwork_: (c, r, ymd, files) => { log.council.push(files.map(f => f.name)); return { queued: true, id: 'OB-9' }; },
      moveToEagleEarned_: (r, ymd) => { log.moved.push([r.recordId, ymd]); return ' Moved to Eagle Earned.'; },
      recordEagleNumbers_: () => { log.counts++; return { nums: [], note: '' }; }
    });
    const realMail = ctx.mailFromTemplate_;
    ctx.mailFromTemplate_ = (key, vars, msg) => {
      if (key === 'Council: Eagle paperwork (replacement)') { log.mail.push({ key, vars, msg }); return { queued: true, id: 'OB-R' }; }
      return realMail(key, vars, msg);
    };
  });

  const start = (signers, extra) => call({ action: 'eborPaperworkStart', session: 's', recordId: 'R-1', boardYmd: '2026-12-10', replace: true,
    why: 'Council said the scan was unreadable', verifiedId: '', application: signers, ...extra });
  const upload = (token, name = 'application-signed.pdf') =>
    expect(call({ action: 'eborPaperworkUpload', uploadToken: token, kind: 'application', name, data: PDF }).error).toBeUndefined();
  const savePartial = () => {
    const st = start([{ name: 'Pat Reviewer', rep: false, signed: true }, { name: '', rep: true, signed: false }], { partial: true });
    expect(st.error).toBeUndefined();
    upload(st.uploadToken);
    const r = call({ action: 'eborPaperworkSavePartial', session: 's', uploadToken: st.uploadToken });
    expect(r.error).toBeUndefined();
    return r;
  };
  const expectFiledReplacement = () => {
    expect(top()).toEqual(['Theodore_Sample-T999_EBoR-20261210-01.jpg', SIGNED]);
    expect(archived()).toEqual(expect.arrayContaining(['Theodore_Sample-T999_EagleApplication-Signed-replaced-20261221.pdf', VERIFIED]));
    expect(archived().filter(n => /-Signed\.pdf$/.test(n))).toEqual([]);   // never two identically named Signed copies
    expect(replacements()).toHaveLength(1);
    const m = replacements()[0];
    expect(m.msg.to).toEqual([COUNCIL]);
    expect(m.msg.cc).toBe(GROUP);                                 // the committee group only, never the unit
    expect(m.msg.onSent).toBeUndefined();                         // "Signed paperwork sent" stays as it was
    expect(m.msg.subject).toMatch(/^Replacement copy: Theodore Sample signed Eagle Scout Rank Application/);
    expect(m.msg.body).toMatch(/Why: Council said the scan was unreadable\./);
    expect(m.msg.attachments.map(a => a.name)).toEqual([SIGNED]);
    expect(log.council).toEqual([]);                              // not the ordinary 5.1.b email
    expect(log.moved).toEqual([]);                                // the row does not move
    expect(log.counts).toBe(0);                                   // Eagles to Date untouched
    expect(log.notes.join('\n')).toMatch(/Replacement signed Eagle application \(board 12\/10\/26\).*Why: Council said.*Archive as .*-replaced-20261221\.pdf.*stays at Eagle Earned/);
  };

  it('lists Eagle Earned Scouts Council has not acknowledged (the Demo Scout first)', () => {
    const r = call({ action: 'eborPaperworkChoices', session: 's', replace: true });
    expect(r.error).toBeUndefined();
    expect(r.scouts.map(s => s.recordId)).toEqual(['DEMO', 'R-1']);
  });

  it('opens the Verified Application from Archive, never the signed copy', () => {
    const sc = call({ action: 'eborPaperworkScout', session: 's', recordId: 'R-1', replace: true });
    expect(sc.error).toBeUndefined();
    expect(sc.pdfs.map(p => [p.name, p.place])).toEqual([[VERIFIED, 'Archive']]);
    expect(sc.verifiedId).toBe(sc.pdfs[0].id);
    expect(sc.boardYmd).toBe('2026-12-10');
    expect(sc.earlierSigned.replacedName).toBe('Theodore_Sample-T999_EagleApplication-Signed-replaced-20261221.pdf');
    const f = call({ action: 'fetchScoutFile', session: 's', recordId: 'R-1', fileId: sc.verifiedId, inArchive: true });
    expect(f.error).toBeUndefined();
    expect(f.name).toBe(VERIFIED);
    expect(call({ action: 'fetchScoutFile', session: 's', recordId: 'R-1', fileId: sc.verifiedId }).error).toMatch(/not in/);
  });

  it('a Scout not at Eagle Earned is refused in replacement mode', () => {
    rec.section = 'ebor_booked';
    expect(call({ action: 'eborPaperworkScout', session: 's', recordId: 'R-1', replace: true }).error).toMatch(/not at Eagle Earned/);
  });

  it('in one sitting: Save files the replacement, archives the earlier copy renamed, drafts the email; the row stays', () => {
    const st = start([{ name: 'Pat Reviewer', rep: false, signed: true }, { name: 'Sam Signer', rep: true, signed: true }]);
    expect(st.error).toBeUndefined();
    upload(st.uploadToken);
    const r = call({ action: 'eborPaperworkFinish', session: 's', uploadToken: st.uploadToken });
    expect(r.error).toBeUndefined();
    expect(r.outboxId).toBe('OB-R');
    expect(r.message).toMatch(/stays at Eagle Earned/);
    expectFiledReplacement();
  });

  it('separately: Save partial (RR- series), the second signer signs on /sign, the email is drafted automatically', () => {
    savePartial();
    expect(sig()[0]['Request ID']).toMatch(/^RR-/);
    expect(sig()[0].Note).toBe('why: Council said the scan was unreadable');
    const q = call({ action: 'eborSignatureRequest', session: 's', recordId: 'R-1', signers: [{ name: 'Sam Signer', email: 'sam@example.org', slots: ['application:rep'], rep: true }] });
    expect(q.error).toBeUndefined();
    expect(log.sent.at(-1).subject).toMatch(/clean replacement copy/);
    expect(log.sent.at(-1).cc || '').toBe('');
    const d = call({ action: 'signerDocs', session: 'sam', recordId: 'R-1' });
    expect(d.error).toBeUndefined();
    expect(d.replace).toBe(true);
    const ss = call({ action: 'signerStart', session: 'sam', recordId: 'R-1', base: { application: d.files.application } });
    expect(call({ action: 'signerUpload', uploadToken: ss.uploadToken, kind: 'application', name: 'application-sam.pdf', data: PDF }).error).toBeUndefined();
    const fin = call({ action: 'signerFinish', session: 'sam', uploadToken: ss.uploadToken });
    expect(fin.error).toBeUndefined();
    expect(fin.complete).toBe(true);
    expect(log.sent.at(-1)).toMatchObject({ to: 'ab@example.org', kind: 'private' });
    expect(log.sent.at(-1).subject).toMatch(/^Replacement Eagle application for Theodore Sample: signed; send it to Council/);
    expect(sig().every(r => r.Filed)).toBe(true);
    expectFiledReplacement();
  });

  it('out of band: the copy signed in the signer\'s own PDF app is uploaded and completes it', () => {
    savePartial();
    const bad = call({ action: 'eborOutsideStart', session: 's', recordId: 'R-1', slot: 'application:chair', name: 'Lee Outside', rep: true });
    expect(bad.error).toMatch(/already signed by Pat Reviewer/);
    const os = call({ action: 'eborOutsideStart', session: 's', recordId: 'R-1', slot: 'application:rep', name: 'Lee Outside', rep: true });
    expect(os.error).toBeUndefined();
    upload(os.uploadToken, 'Returned by email.pdf');
    expect(call({ action: 'eborPaperworkFinish', session: 's', uploadToken: os.uploadToken }).error).toMatch(/partial save/);
    const r = call({ action: 'eborOutsideFinish', session: 's', uploadToken: os.uploadToken });
    expect(r.error).toBeUndefined();
    expect(r.outboxId).toBe('OB-R');
    expect(sig().find(x => x.Name === 'Lee Outside')).toMatchObject({ Status: 'Signed', Slots: 'application:rep', Note: 'signed outside the app; uploaded by AB' });
    expect(log.notes.join('\n')).toMatch(/representative signed outside the app by Lee Outside \(DAC\/Council\)/);
    expectFiledReplacement();
    // The half-signed Partial it replaced is kept in Archive; the uploaded copy became the Signed one.
    expect(archived()).toContain('Theodore_Sample-T999_EagleApplication-Partial.pdf');
  });

  it('out of band, a pending email request for that box is closed', () => {
    savePartial();
    call({ action: 'eborSignatureRequest', session: 's', recordId: 'R-1', signers: [{ name: 'Sam Signer', email: 'sam@example.org', slots: ['application:rep'], rep: true }] });
    const os = call({ action: 'eborOutsideStart', session: 's', recordId: 'R-1', slot: 'application:rep', name: 'Sam Signer', rep: true });
    upload(os.uploadToken);
    expect(call({ action: 'eborOutsideFinish', session: 's', uploadToken: os.uploadToken }).error).toBeUndefined();
    expect(sig().find(x => x.Email === 'sam@example.org').Status).toBe('Cancelled');
    expect(run("whoIs_('sam@example.org').onFile")).toBe(false);
  });

  it('an ordinary EBoR Booked series is untouched: the uploaded box completes it the ordinary way', () => {
    rec.section = 'ebor_booked';
    const st = call({ action: 'eborPaperworkStart', session: 's', recordId: 'R-1', boardYmd: '2026-12-10', partial: true,
      application: [{ name: 'Pat Reviewer', rep: false, signed: true }, { name: '', rep: true, signed: false }] });
    upload(st.uploadToken);
    call({ action: 'eborPaperworkSavePartial', session: 's', uploadToken: st.uploadToken });
    expect(sig()[0]['Request ID']).toMatch(/^SR-/);
    const os = call({ action: 'eborOutsideStart', session: 's', recordId: 'R-1', slot: 'application:rep', name: 'Lee Outside', rep: true });
    upload(os.uploadToken);
    const r = call({ action: 'eborOutsideFinish', session: 's', uploadToken: os.uploadToken });
    expect(r.error).toBeUndefined();
    expect(log.council).toHaveLength(1);
    expect(log.moved).toEqual([['R-1', '2026-12-10']]);
    expect(replacements()).toEqual([]);
  });
});
