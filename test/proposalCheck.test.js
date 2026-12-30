// Submission Check (2026-12-06): rules (apps-script/src/lib/proposalCheck.js) and the browser's PDF reader
// (web/js/proposalCheck.js). All names and addresses here are made up.
import fs from 'node:fs';
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import * as PDFLib from 'pdf-lib';
import pdfjsLib from 'pdfjs-dist/legacy/build/pdf.js';
import { boxHasMark, markBoxes, extractProposal, fieldName2026, BOXES_2026 } from '../web/js/proposalCheck.js';
import { LAYOUT_2026 } from '../web/js/workbookLayout2026.js';
import { loadPdfWithDecrypt } from '../web/js/pdfEngine.js';

const require = createRequire(import.meta.url);
const ProposalCheck = require('../apps-script/src/lib/proposalCheck.js');
const Board = require('../apps-script/src/lib/board.js');

/** Every field the checklist looks at, filled with fictional values. */
const FULL = {
  'Candidates Full Name': 'Theodore Sample', 'Birth Date': '01/02/2010', 'Street Address': '1 Example Way', 'City': 'Sampletown',
  'State': 'CA', 'Email': 'teddy@example.org', 'Telephone': '555-0100', 'Text2': '123456789', 'Life Rank Board of Review Date': '03/04/2025',
  'Name_2': 'Pat Sample', 'Street Address_2': '2 Example Way', 'City_2': 'Sampletown', 'State_2': 'CA', 'Email_2': 'pat@example.org', 'Telephone_2': '555-0101',
  'Dropdown1': 'Troop', 'Unit Number': '999', 'Name of District': 'Coyote Creek', 'Name of Council': 'Silicon Valley Monterey Bay Council',
  'Scoutmaster’s Name': 'Owen Fairbanks', 'Email_3': 'owen@example.org', 'Telephone_3': '555-0102',
  'Name_4': 'Quinn Tester', 'Email_4': 'quinn@example.org', 'Telephone_4': '555-0103',
  'Name of Organization': 'Example Park Friends', 'Street Address_3': '3 Park Rd', 'City_3': 'Sampletown', 'State_3': 'CA', 'Email_5': 'park@example.org', 'Telephone_5': '555-0104',
  'Name of Representative': 'Robin Example', 'Email_6': 'robin@example.org', 'Telephone_6': '555-0105',
  'Contact Name': 'Service Center', 'Street Address_4': '4 Council Ct', 'City_4': 'Sampletown', 'State_4': 'CA', 'Email_7': 'council@example.org', 'Telephone_7': '555-0106',
  'Beneficiary and Impact': 'The park serves many families.', 'Project Description': 'Build three benches.', 'Motivation': 'I like parks.',
  'Proposal Approved Date': '01/10/2027', 'Complete Your Plan Date': '02/10/2027', 'Planned Begin Project Date': '03/10/2027', 'Planned Completion Date': '04/10/2027',
  'The Work': 'Cut, sand, assemble.', 'Leadership': 'I will lead 6 Scouts.', 'Total Hours Invested Eagle Scout candidate': '12',
  'Resources Needed': 'Lumber, screws.', 'Estimated Cost of Materials': '300', 'Fundraising': 'A car wash.', 'Need Fundraising App?': 'Yes', 'Safety': 'Gloves and goggles.',
  'Promise Signature Date': '12/01/2026', 'Scoutmaster Approval Date': '12/02/2026', 'Unit Committee Signature Date': '12/02/2026',
  'Beneficiary Approval Signature Date': '12/03/2026', 'Unit Committee Approval Name': 'Quinn Tester', 'Beneficiary Approval Name': 'Robin Example',
  'Provided Copy of Info for Beneficiaries': 'Yes'
};
const SIGNED = Object.fromEntries(['Candidate\'s Promise Signature', 'Scoutmaster’s Approval Signature', 'Unit Committee Approval Signature',
  'Beneficiary Approval Signature'].map(n => [n, { marked: true, page: 11 }]));
const extract = (o = {}) => ({ v: 1, edition: '2026', pages: 22, proposalPages: 11, widgets: 116, textChars: 30000, fields: { ...FULL }, signatures: { ...SIGNED }, ...o });

describe('ProposalCheck.evaluate', () => {
  it('a complete, signed 2026 Proposal is green with nothing to tell the Scout', () => {
    const r = ProposalCheck.evaluate(extract(), { unit: 'T999' });
    expect(r.missing).toEqual([]);
    expect(r.check).toEqual([]);
    expect(r.flag).toBe('green');
    expect(r.info).toContain('Fundraising Application needed: Yes');
    expect(ProposalCheck.emailNote(r)).toBe('');
    expect(ProposalCheck.cellText(r, '12/6')).toBe('🟢 Ready 12/6');
  });

  it('blank required items are red and go into the Scout\'s email', () => {
    const fields = { ...FULL };
    delete fields['Text2']; delete fields['Motivation']; fields['Total Prelimary Cost Estimate'] = '0'; delete fields['Estimated Cost of Materials'];
    const r = ProposalCheck.evaluate(extract({ fields }));
    expect(r.flag).toBe('red');
    expect(r.missing).toEqual(['Scout: Scouting America ID', 'Motivation (page 7)', 'Preliminary Cost Estimate (page 9)']);
    expect(ProposalCheck.emailNote(r)).toContain('  - Motivation (page 7)');
    expect(ProposalCheck.cellText(r, '12/6')).toBe('🔴 Missing 12/6: Scout: Scouting America ID (+2 more)');
  });

  it('missing adult contact details only ask for a look (yellow), and still reach the Scout\'s draft', () => {
    const fields = { ...FULL };
    delete fields['Telephone_6']; delete fields['City_4'];
    const r = ProposalCheck.evaluate(extract({ fields }));
    expect(r.flag).toBe('yellow');
    expect(r.check).toEqual(['Beneficiary representative: telephone', 'Council Service Center: street address, city and state']);
    expect(r.scoutItems).toHaveLength(2);
  });

  it('a missing signature or date is red; the beneficiary must mark Yes', () => {
    const sigs = { ...SIGNED, 'Unit Committee Approval Signature': { marked: false, page: 11 } };
    const fields = { ...FULL, 'Provided Copy of Info for Beneficiaries': 'No' };
    delete fields['Scoutmaster Approval Date'];
    const r = ProposalCheck.evaluate(extract({ fields, signatures: sigs }));
    expect(r.flag).toBe('red');
    expect(r.missing).toEqual([
      'Date next to the signature: Scoutmaster (unit leader) approval (page 11)',
      'Signature: Unit committee approval (page 11)',
      'Beneficiary approval is marked "No" for receiving the Information for Project Beneficiaries (page 11)'
    ]);
  });

  it('with a separate Signatures file, an empty box is a check, not a miss', () => {
    const sigs = { ...SIGNED, 'Beneficiary Approval Signature': { marked: false, page: 11 } };
    const fields = { ...FULL }; delete fields['Beneficiary Approval Signature Date'];
    const r = ProposalCheck.evaluate(extract({ fields, signatures: sigs }), { otherTags: ['Signatures'] });
    expect(r.flag).toBe('yellow');
    expect(r.check[0]).toMatch(/^Signature not found on page 11 for Beneficiary approval: check the separate signature file/);
  });

  it('a council or district from elsewhere, a different unit number and a broken email are checks', () => {
    const fields = { ...FULL, 'Name of Council': 'Pacific Skyline', 'Name of District': 'Elsewhere', 'Unit Number': '998', 'Email_3': 'owen at example' };
    const r = ProposalCheck.evaluate(extract({ fields }), { unit: 'T999' });
    expect(r.flag).toBe('yellow');
    expect(r.check.join('\n')).toMatch(/council is "Pacific Skyline"/);
    expect(r.check.join('\n')).toMatch(/district is "Elsewhere"/);
    expect(r.check.join('\n')).toMatch(/Unit number in the Proposal \(998\) differs from the website form \(T999\)/);
    expect(r.check.join('\n')).toMatch(/doesn't look right: "owen at example"/);
    expect(ProposalCheck.evaluate(extract({ fields: { ...FULL, 'Name of Council': 'SVMBC #055' } })).flag).toBe('green');
  });

  it('the old 2023a workbook is red: resubmit on the 2026 workbook (2026-12-29)', () => {
    const r = ProposalCheck.evaluate(extract({ edition: '2023a' }));
    expect(r.flag).toBe('red');
    expect(r.missing).toEqual([expect.stringMatching(/^Old workbook \(2023a\): Proposals must now use the October 2026/)]);
    expect(r.check).toEqual([]);
    expect(ProposalCheck.emailNote(r)).toContain('copy your Proposal into the new workbook');
  });

  it('scans, flattened PDFs, an unreadable upload are yellow (check by hand)', () => {
    expect(ProposalCheck.evaluate(extract({ widgets: 0, textChars: 40, fields: {}, signatures: {} })).check[0]).toMatch(/^Scanned PDF/);
    const flat = ProposalCheck.evaluate(extract({ widgets: 0, fields: {}, signatures: { 'Beneficiary Approval Signature': { marked: false, page: 11, flattened: true } } }));
    expect(flat.flag).toBe('yellow');
    expect(flat.check).toEqual(['Flattened PDF (the form fields are gone, so their contents can\'t be read): check it by hand.',
      'No signature seen in the box for Beneficiary approval (page 11).']);
    expect(ProposalCheck.evaluate(null).flag).toBe('yellow');
    expect(ProposalCheck.evaluate(ProposalCheck.parse('{nope')).check[0]).toMatch(/unreadable check data/);
    expect(ProposalCheck.evaluate({ v: 1, error: 'timed out' }).check[0]).toMatch(/timed out/);
  });

  it('logText lists everything for the committee', () => {
    const fields = { ...FULL }; delete fields['Safety']; delete fields['Email_6'];
    const t = ProposalCheck.logText(ProposalCheck.evaluate(extract({ fields })), 'Theodore_Sample-T999_ESSPP-V1.pdf');
    expect(t).toBe('[Submission check] 🔴 Missing for Theodore_Sample-T999_ESSPP-V1.pdf. Missing: Safety (page 10). ' +
      'Check: Beneficiary representative: email. Fundraising Application needed: Yes');
  });
});

describe('Board: the Submission check tag', () => {
  it('reads the flag from the cell, only before the Intake Check', () => {
    expect(Board.submissionCheck('🔴 Missing 12/6: Safety')).toEqual({ flag: 'red', text: '🔴 Missing 12/6: Safety' });
    expect(Board.submissionCheck('🟢 Ready 12/6').flag).toBe('green');
    expect(Board.submissionCheck('🟡 Check 12/6').flag).toBe('yellow');
    expect(Board.submissionCheck('')).toBeNull();
    const rec = (section) => ({ recordId: 'R-1', section, scout_name: 'Scout 1', submissionCheck: '🟢 Ready 12/6' });
    const rows = (section) => Board.build([rec(section)], [], '2026-12-06').flatMap(t => t.groups.flatMap(g => g.rows));
    expect(rows('proposal_received')[0].check).toEqual({ flag: 'green', text: '🟢 Ready 12/6' });
    expect(rows('intake_booked')[0].check).toBeNull();
  });
});

describe('boxHasMark / markBoxes', () => {
  const box = [100, 100, 200, 130];
  it('counts ink, text and images inside the box, not ruling lines, backgrounds or marks outside', () => {
    expect(boxHasMark(box, [{ kind: 'path', box: [120, 105, 170, 125] }])).toBe(true);
    expect(boxHasMark(box, [{ kind: 'text', box: [110, 110, 160, 118] }])).toBe(true);
    expect(boxHasMark(box, [{ kind: 'path', box: [90, 101, 300, 101.5] }])).toBe(false);       // a rule under the box
    expect(boxHasMark(box, [{ kind: 'path', box: [50, 50, 300, 300] }])).toBe(false);           // a shaded background
    expect(boxHasMark(box, [{ kind: 'path', box: [210, 105, 260, 125] }])).toBe(false);         // next box over
    expect(boxHasMark(box, [{ kind: 'path', box: [100, 128.5, 200, 140] }])).toBe(false);       // only touches the border
    expect(boxHasMark(box, [{ kind: 'path', box: [100.6, 100.4, 199.3, 129.1] }])).toBe(false); // a frame just inside the edges (DocHub)
  });
  it('follows save/restore and transforms, and ignores clips', () => {
    const OPS = { save: 1, restore: 2, transform: 3, constructPath: 4, fill: 5, stroke: 6, clip: 7, endPath: 8, paintImageXObject: 9 };
    const ol = {
      fnArray: [1, 3, 4, 7, 8, 4, 6, 2, 1, 3, 9, 2],
      argsArray: [null, [2, 0, 0, 2, 10, 10], [[], [], [0, 50, 0, 20]], null, null, [[], [], [5, 10, 5, 10]], null, null, null, [40, 0, 0, 20, 120, 105], null, null]
    };
    const marks = markBoxes(OPS, ol);
    expect(marks).toEqual([{ kind: 'path', box: [20, 20, 30, 30] }, { kind: 'image', box: [120, 105, 160, 125] }]);
    expect(boxHasMark(box, marks)).toBe(true);
  });
});

const WB_2026 = 'workbooks/2026-Eagle-Scout-Leadership-Service-Project-Workbook-1.pdf';
const TINY_PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));

/** Fill the real blank workbook with FULL and sign three boxes three different ways (pen strokes, image, typed). */
async function filledWorkbook({ flatten = false, skip = '' } = {}) {
  const doc = await loadPdfWithDecrypt(PDFLib, new Uint8Array(fs.readFileSync(WB_2026)));
  const form = doc.getForm();
  for (const [name, value] of Object.entries(FULL)) {
    if (name === 'Dropdown1') continue;
    const f = form.getFieldMaybe(name);
    if (!f) continue;
    if (f instanceof PDFLib.PDFTextField) f.setText(value);
    else if (f instanceof PDFLib.PDFRadioGroup) f.select(f.getOptions().find(o => o.toLowerCase() === value.toLowerCase()));
    else if (f instanceof PDFLib.PDFCheckBox) f.check();
  }
  const page = doc.getPage(10);
  const sign = {
    "Candidate's Promise Signature": (r) => page.drawSvgPath('M 0 0 C 20 -15 40 15 60 -5 L 90 -8', { x: r[0] + 10, y: r[1] + 15, borderWidth: 1.2 }),
    'Scoutmaster’s Approval Signature': async (r) => page.drawImage(await doc.embedPng(TINY_PNG), { x: r[0] + 5, y: r[1] + 4, width: 80, height: 15 }),
    'Unit Committee Approval Signature': (r) => page.drawText('Quinn Tester', { x: r[0] + 5, y: r[1] + 7, size: 11 }),
    'Beneficiary Approval Signature': (r) => page.drawSvgPath('M 0 0 L 30 10 L 60 -4', { x: r[0] + 10, y: r[1] + 12, borderWidth: 1 })
  };
  for (const [name, fn] of Object.entries(sign)) if (name !== skip) await fn(BOXES_2026[name]);
  if (flatten) form.flatten();
  return doc.save();
}

describe('fieldName2026: a renamed field is found by its place', () => {
  it('keeps a name the workbook has, and maps a renamed field at a known spot', () => {
    expect(fieldName2026(5, 'Birth Date', [1, 2, 3, 4])).toBe('Birth Date');
    expect(fieldName2026(5, '328244695', [145.2, 420.1, 557.9, 430.3])).toBe('Name of Organization');
    expect(fieldName2026(11, 'Scoutmaster?s Approval Signature', [98, 349.4, 207.6, 372])).toBe('Scoutmaster’s Approval Signature');
    expect(fieldName2026(10, '328244706', [422, 469, 433, 480])).toBe('Need Fundraising App?');
  });
  it('leaves a name alone when nothing of ours is there (other page, other spot, no rect)', () => {
    expect(fieldName2026(6, '328244695', [145, 420, 558, 430])).toBe('328244695');
    expect(fieldName2026(5, 'Mystery', [10, 10, 50, 20])).toBe('Mystery');
    expect(fieldName2026(5, 'Mystery', undefined)).toBe('Mystery');
  });
});

describe.runIf(fs.existsSync(WB_2026))('extractProposal on the real blank 2026 workbook', () => {
  it('a blank workbook: 2026, fields present, nothing written, no signatures -> red', async () => {
    const x = await extractProposal(pdfjsLib, new Uint8Array(fs.readFileSync(WB_2026)));
    expect(x.error).toBeUndefined();
    expect(x.edition).toBe('2026');
    expect(x.proposalPages).toBe(11);
    expect(x.widgets).toBeGreaterThan(100);
    expect(Object.values(x.signatures).every(s => !s.marked)).toBe(true);
    const r = ProposalCheck.evaluate(JSON.parse(JSON.stringify(x)));
    expect(r.flag).toBe('red');
    expect(r.missing).toContain('Scout: name');
    expect(r.missing).toContain('Signature: Candidate’s Promise (your signature) (page 11)');
  });

  it('filled and signed (strokes, image, typed name): green', async () => {
    const x = await extractProposal(pdfjsLib, await filledWorkbook());
    expect(x.fields['Text2']).toBe('123456789');
    expect(x.fields['Provided Copy of Info for Beneficiaries']).toBe('Yes');
    for (const n of Object.keys(BOXES_2026)) expect(x.signatures[n].marked, n).toBe(true);
    expect(x.signatures['District or Council Approval Signature'].marked).toBe(false);
    const r = ProposalCheck.evaluate(x, { unit: 'T999' });
    expect([r.missing, r.check]).toEqual([[], []]);
    expect(r.flag).toBe('green');
  });

  it('one box left empty is caught', async () => {
    const x = await extractProposal(pdfjsLib, await filledWorkbook({ skip: 'Unit Committee Approval Signature' }));
    expect(x.signatures['Unit Committee Approval Signature'].marked).toBe(false);
    expect(ProposalCheck.evaluate(x).missing).toEqual(['Signature: Unit committee approval (page 11)']);
  });

  it('LAYOUT_2026 matches the blank workbook', async () => {
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(fs.readFileSync(WB_2026)), verbosity: 0 }).promise;
    const rows = [];
    for (let p = 1; p <= 11; p++) {
      for (const a of await (await doc.getPage(p)).getAnnotations()) if (a.subtype === 'Widget' && a.fieldName) rows.push([p, String(a.fieldName), ...a.rect.map(Math.round)]);
    }
    expect(rows).toEqual(LAYOUT_2026);
  });

  it('fields renamed by a PDF editor (number names, "?" for ’) are still read: green (DocHub, 2026-12-29)', async () => {
    const doc = await PDFLib.PDFDocument.load(await filledWorkbook(), { ignoreEncryption: true });
    const rename = { 'Candidates Full Name': '328244693', 'Project Description': '328244696', 'Leadership': '328244697',
      'Name of Organization': '328244695', 'Scoutmaster’s Name': 'Scoutmaster’s Name.Scoutmaster?s Name-',
      'Total Hours Invested Eagle Scout candidate': '328244698', 'Need Fundraising App?': '328244706',
      'Provided Copy of Info for Beneficiaries': '328244707', 'Scoutmaster’s Approval Signature': 'Scoutmaster?s Approval Signature' };
    for (const [from, to] of Object.entries(rename)) doc.getForm().getField(from).acroField.dict.set(PDFLib.PDFName.of('T'), PDFLib.PDFHexString.fromText(to));
    const x = await extractProposal(pdfjsLib, await doc.save());
    expect(x.fields['Candidates Full Name']).toBe('Theodore Sample');
    expect(x.fields['Need Fundraising App?']).toBe('Yes');
    expect(x.signatures['Scoutmaster’s Approval Signature'].marked).toBe(true);
    const r = ProposalCheck.evaluate(x, { unit: 'T999' });
    expect([r.missing, r.check]).toEqual([[], []]);
  });

  it('an empty signature box with a frame drawn just inside it is not a signature (DocHub)', async () => {
    const doc = await loadPdfWithDecrypt(PDFLib, new Uint8Array(fs.readFileSync(WB_2026)));
    const page = doc.getPage(10);
    for (const r of Object.values(BOXES_2026)) {
      page.drawRectangle({ x: r[0] + 0.6, y: r[1] + 0.4, width: r[2] - r[0] - 1.3, height: r[3] - r[1] - 0.9, color: PDFLib.rgb(0.9, 0.95, 1) });
    }
    const x = await extractProposal(pdfjsLib, await doc.save());
    for (const n of Object.keys(BOXES_2026)) expect(x.signatures[n].marked, n).toBe(false);
  });

  it('flattened: the fields are gone (yellow) but the signature boxes are still read', async () => {
    const x = await extractProposal(pdfjsLib, await filledWorkbook({ flatten: true, skip: 'Beneficiary Approval Signature' }));
    expect(x.widgets).toBe(0);
    expect(x.signatures['Scoutmaster’s Approval Signature']).toEqual({ marked: true, page: 11, flattened: true });
    const r = ProposalCheck.evaluate(x);
    expect(r.flag).toBe('yellow');
    expect(r.check).toContain('No signature seen in the box for Beneficiary approval (page 11).');
  });
});

describe('Settings: the submissionCheck switch', () => {
  const SettingsModel = require('../apps-script/src/lib/settingsModel.js');
  it('is on by default and FALSE turns it off', () => {
    expect(SettingsModel.parse([['Key', 'Value']]).submissionCheck).toBe(true);
    expect(SettingsModel.parse([['Key', 'Value'], ['submissionCheck', 'FALSE']]).submissionCheck).toBe(false);
  });
});
