// Attach: lines on a template tab (a file from the shared drive on every email of that tab), through the real
// templateMail.js: an Outbox draft lists the file, a direct send carries it, an unreadable file is reported, not fatal.
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const SRC = path.resolve(__dirname, '../apps-script/src');
const listJs = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d =>
  d.isDirectory() ? listJs(path.join(dir, d.name)) : d.name.endsWith('.js') ? [path.join(dir, d.name)] : []);

const GUIDE = '1GuideFileIdAbCdEfGhIjKlMn';
const DOC = '1BoardDocIdAbCdEfGhIjKlMnOp';
const link = id => 'https://drive.google.com/file/d/' + id + '/view?usp=sharing';

describe('template Attach: lines', () => {
  let ctx, log;
  const run = code => vm.runInContext(code, ctx);
  const files = {
    [GUIDE]: { name: 'EBoR guide.pdf', mime: 'application/pdf', bytes: [1, 2, 3] },
    [DOC]: { name: 'Board checklist', mime: 'application/vnd.google-apps.document', bytes: [4, 5] }
  };
  const send = (lines, msg) => {
    ctx.__tabs = { '4.3.c EBoR reminder': ctx.Templates.linesToParas(lines) };
    ctx.__msg = Object.assign({ to: ['scout@example.org'], cc: '', subject: 'built-in', body: 'built-in' }, msg || {});
    return run("templateTabs_ = function () { return __tabs; }; mailFromTemplate_('EBoR reminder', { scout: 'Theodore Sample' }, __msg)");
  };

  beforeEach(() => {
    log = { sent: [], outbox: [], problems: [] };
    ctx = vm.createContext({ console: { log() {}, warn() {}, error() {} } });
    for (const f of listJs(SRC).sort()) vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f });
    Object.assign(ctx, {
      DriveApp: { getFileById: id => {
        const f = files[id];
        if (!f) throw new Error('Access denied');
        let name = f.name;
        return { getName: () => f.name, getMimeType: () => f.mime,
          getBlob: () => ({ getBytes: () => f.bytes, setName(n) { name = n; return this; }, get name() { return name; } }) };
      } },
      getSettings_: () => ({ templatesDocId: 'doc', committeeGroupEmail: 'group@example.org' }),
      sendMail_: m => { log.sent.push(m); return { send: true }; },
      queueOutbox_: (key, out, msg) => { log.outbox.push({ key, out, msg }); return 'OB-1'; },
      templateProblem_: (key, what) => { log.problems.push(what); }
    });
  });

  it('a direct send carries the file; Google Docs go as PDF', () => {
    send(['Subject: Reminder ({scout})', 'Attach: ' + link(GUIDE) + ' ' + link(DOC), '----', 'Hi {scout}']);
    expect(log.sent).toHaveLength(1);
    expect(log.sent[0].attachments.map(b => b.name)).toEqual(['EBoR guide.pdf', 'Board checklist.pdf']);
    expect(log.sent[0].subject).toBe('Reminder (Theodore Sample)');
    expect(log.problems).toEqual([]);
  });

  it('an Outbox draft lists the file next to the ones the caller attached (once each)', () => {
    send(['Subject: x', 'Mode: Review', 'Attach: ' + link(GUIDE), '----', 'Hi'],
      { committee: true, attachments: [{ id: 'F9', name: 'Signed.pdf' }, { id: GUIDE, name: 'EBoR guide.pdf' }] });
    expect(log.sent).toEqual([]);
    expect(log.outbox[0].msg.attachments).toEqual([{ id: 'F9', name: 'Signed.pdf' }, { id: GUIDE, name: 'EBoR guide.pdf' }]);
  });

  it('a file the sending account cannot open: the email still goes, without it, and the admin is told', () => {
    send(['Subject: x', 'Attach: ' + link('1NotSharedAbCdEfGhIjKlMnOp') + ' ' + link(GUIDE), '----', 'Hi']);
    expect(log.sent[0].attachments.map(b => b.name)).toEqual(['EBoR guide.pdf']);
    expect(log.problems.join(' ')).toMatch(/cannot open .*1NotShared/);
  });

  it('a folder link is reported and the tab wording is still used', () => {
    send(['Subject: From the Doc', 'Attach: https://drive.google.com/drive/folders/0AbCdEfGhIjKlMnOpQr', '----', 'Hi']);
    expect(log.sent[0].subject).toBe('From the Doc');
    expect(log.sent[0].attachments).toBeUndefined();
    expect(log.problems.join(' ')).toMatch(/folder/);
  });

  it('no Attach line: nothing changes', () => {
    send(['Subject: x', '----', 'Hi']);
    expect(log.sent[0].attachments).toBeUndefined();
    expect(log.problems).toEqual([]);
  });
});
