/**
 * ProposalCheck (Jim W., 2026-12-06): the automatic Submission Check of a Scout's Proposal, the committee's
 * "Submission Checklist" applied by code. Pure. The browser reads the PDF (web/js/proposalCheck.js: field values and
 * whether each signature box has ink) and this file decides.
 *
 * It never decides for the committee: the result is a flag on the Candidate Record and a list in the Scout's Log,
 * plus (when there is something to tell the Scout) a "Proposal incomplete" draft left Pending in the Outbox. A member
 * reads it, then sends it and moves the Scout, or moves the Scout to "Intake Review: To Book". Nothing is sent and no
 * stage changes by itself (human in the loop, Jim W., 2026-12-06).
 *
 *   evaluate(extract, ctx) -> { flag, missing[], check[], info[], scoutItems[] }
 *     flag     'green'  Ready: everything the checklist requires is there
 *              'yellow' Check: a person must look (scan or flattened PDF, a signature that may be on a
 *                       separate page, contact details for the adults, a council or unit that doesn't match)
 *              'red'    Missing: something required is blank (Scout's details, unit, a written section, a signature
 *                       or its date, the beneficiary's "Yes"), or the Proposal is on the old 2023a workbook
 *     missing  required items that are blank (red)
 *     check    items for a person to look at (yellow)
 *     info     notes for the committee only (fundraising application, how it was read)
 *     scoutItems  the lines for the draft email to the Scout (missing + the checks the Scout can fix)
 *   label(flag), cellText(result), logText(result), emailNote(result)
 *
 * Field names are the 2026 workbook's own (Eagle Scout Leadership Service Project Workbook, No. 512-927, October
 * 2026). The 2023a workbook is red, with a line asking the Scout to resubmit on the 2026 one: a Proposal not approved by
 * 12/31/2026 must move to the new workbook (Jim W., 2026-12-29; until then it was yellow, check by hand).
 */
var ProposalCheck = (function () {
  function str(v) { return v == null ? '' : String(v).trim(); }

  var FLAGS = { green: '🟢 Ready', yellow: '🟡 Check', red: '🔴 Missing' };
  /** Calculated fields the workbook fills with 0 or 1 on its own: 0 counts as blank. */
  function filled(fields, name) {
    var v = str(fields[name]);
    return v !== '' && !/^[0$.,\s]+$/.test(v);
  }
  function any(fields, names) { return names.some(function (n) { return filled(fields, n); }); }

  /** Required on the Project Contacts page (page 5): missing -> red. [label, field names (any one filled is enough)] */
  var SCOUT = [
    ['Scout: name', ['Candidates Full Name']],
    ['Scout: birth date', ['Birth Date']],
    ['Scout: street address', ['Street Address']],
    ['Scout: city', ['City']],
    ['Scout: state', ['State']],
    ['Scout: email', ['Email']],
    ['Scout: telephone', ['Telephone']],
    ['Scout: Scouting America ID', ['Text2']],
    ['Scout: Life Rank Board of Review date', ['Life Rank Board of Review Date']],
    ['Parent/guardian: name', ['Name_2']],
    ['Parent/guardian: email', ['Email_2']],
    ['Parent/guardian: telephone', ['Telephone_2']],
    ['Unit: unit number', ['Unit Number']],
    ['Unit: district', ['Name of District']],
    ['Unit: council', ['Name of Council']]
  ];
  /** The adults' contact details: missing -> yellow ("check, but don't hold the Scout back"). */
  var CONTACTS = [
    ['Parent/guardian: street address, city and state', ['Street Address_2', 'City_2', 'State_2'], 'all'],
    ['Scoutmaster: name', ['Scoutmaster’s Name']],
    ['Scoutmaster: email', ['Email_3']],
    ['Scoutmaster: telephone', ['Telephone_3']],
    ['Unit committee representative: name', ['Name_4']],
    ['Unit committee representative: email', ['Email_4']],
    ['Unit committee representative: telephone', ['Telephone_4']],
    ['Project beneficiary: name of organization', ['Name of Organization']],
    ['Project beneficiary: email', ['Email_5']],
    ['Project beneficiary: telephone', ['Telephone_5']],
    ['Beneficiary representative: name', ['Name of Representative']],
    ['Beneficiary representative: email', ['Email_6']],
    ['Beneficiary representative: telephone', ['Telephone_6']],
    ['Council Service Center: contact name', ['Contact Name']],
    ['Council Service Center: street address, city and state', ['Street Address_4', 'City_4', 'State_4'], 'all'],
    ['Council Service Center: email', ['Email_7']],
    ['Council Service Center: telephone', ['Telephone_7']]
  ];
  /** "Something written in each field" (pages 7 to 10): blank -> red. */
  var WRITTEN = [
    ['Beneficiary and Impact (page 7)', ['Beneficiary and Impact']],
    ['Project Description (page 7)', ['Project Description']],
    ['Motivation (page 7)', ['Motivation']],
    ['Timeline: when you expect the proposal to be approved (page 8)', ['Proposal Approved Date']],
    ['Timeline: when you expect to complete your plan (page 8)', ['Complete Your Plan Date']],
    ['Timeline: when you expect to begin the work (page 8)', ['Planned Begin Project Date']],
    ['Timeline: when your project report will be complete (page 8)', ['Planned Completion Date']],
    ['The Work (page 8)', ['The Work']],
    ['Leadership (page 8)', ['Leadership']],
    ['Estimated time: the hours table (page 9)', ['Total Hours Invested Eagle Scout candidate', 'Total Proposal Development Hours',
      'Total Hours Invested Scouting America youth', 'Total Hours Invested Other Youth', 'Total Hours Invested Registered Scouting America adults',
      'Total Hours Invested Other Adults']],
    ['Resources Needed (page 9)', ['Resources Needed']],
    ['Preliminary Cost Estimate (page 9)', ['Estimated Cost of Materials', 'Estimated Cost of Supplies', 'Estimated Cost of Tools',
      'Estimated Cost of Other Needs', 'Total Prelimary Cost Estimate']],
    ['Fundraising (page 10)', ['Fundraising']],
    ['Fundraising: whether you need a Fundraising Application, Yes or No (page 10)', ['Need Fundraising App?']],
    ['Safety (page 10)', ['Safety']]
  ];
  /** The four Proposal signatures (page 11), each with its date (and printed name, a check only). */
  var SIGNERS = [
    { who: 'Candidate’s Promise (your signature)', sig: "Candidate's Promise Signature", date: 'Promise Signature Date' },
    { who: 'Scoutmaster (unit leader) approval', sig: 'Scoutmaster’s Approval Signature', date: 'Scoutmaster Approval Date' },
    { who: 'Unit committee approval', sig: 'Unit Committee Approval Signature', date: 'Unit Committee Signature Date', name: 'Unit Committee Approval Name' },
    { who: 'Beneficiary approval', sig: 'Beneficiary Approval Signature', date: 'Beneficiary Approval Signature Date', name: 'Beneficiary Approval Name' }
  ];
  var BENEFICIARY_YES = 'Provided Copy of Info for Beneficiaries';

  var COUNCIL_RE = /silicon\s*valley|monterey\s*bay|\bsvmb\s*c?\b|\b0?55\b/i;
  var DISTRICT_RE = /coyote\s*creek/i;

  /** "T 910", "Troop 910", "910" -> "910" (the number only: the unit type is a dropdown). */
  function unitNum(v) { var m = str(v).match(/(\d{1,4})/); return m ? String(Number(m[1])) : ''; }

  /**
   * @param {Object} extract   web/js/proposalCheck.js result (parsed JSON), or null when the browser sent nothing
   * @param {{ unit?: string, otherTags?: string[] }} [ctx]  unit as entered on the website (T910); tags of the
   *        other files sent with it ('Signatures' = a separate signature page)
   */
  function evaluate(extract, ctx) {
    ctx = ctx || {};
    var missing = [], check = [], info = [], scoutItems = [];
    var x = extract && typeof extract === 'object' ? extract : null;
    var done = function (extraFlag) {
      var flag = missing.length ? 'red' : (check.length || extraFlag) ? 'yellow' : 'green';
      return { flag: flag, missing: missing, check: check, info: info, scoutItems: scoutItems };
    };
    if (!x) { check.push('The Proposal could not be read automatically (no check came with the upload): check it by hand.'); return done(); }
    if (x.error) { check.push('The Proposal could not be read automatically (' + str(x.error) + '): check it by hand.'); return done(); }
    var fields = x.fields || {}, sigs = x.signatures || {};
    var widgets = Number(x.widgets) || 0, text = Number(x.textChars) || 0;

    if (x.edition === '2023a') {
      var old = 'Old workbook (2023a): Proposals must now use the October 2026 Eagle Scout Leadership Service Project Workbook (No. 512-927). Please copy your Proposal into the new workbook and send it again.';
      missing.push(old); scoutItems.push(old);
      return done();
    }
    if (!widgets) {
      if (text < 500) check.push('Scanned PDF (pages are pictures, no text): check it by hand.');
      else check.push('Flattened PDF (the form fields are gone, so their contents can\'t be read): check it by hand.');
      if (x.edition !== '2026' && text >= 500) check.push('The October 2026 workbook (No. 512-927) was not recognized: check the footer.');
      // The 2026 signature boxes are still where they were: report the ones that look empty.
      SIGNERS.forEach(function (s) {
        var g = sigs[s.sig];
        if (g && g.flattened && !g.marked) check.push('No signature seen in the box for ' + s.who + ' (page 11).');
      });
      return done();
    }
    if (x.edition !== '2026') check.push('The October 2026 workbook (No. 512-927) was not recognized: check the footer.');

    var need = function (list, into, scout) {
      list.forEach(function (row) {
        var ok = row[2] === 'all' ? row[1].every(function (n) { return filled(fields, n); }) : any(fields, row[1]);
        if (!ok) { into.push(row[0]); if (scout) scoutItems.push(row[0]); }
      });
    };
    need(SCOUT, missing, true);
    need(CONTACTS, check, true);
    need(WRITTEN, missing, true);

    // Things filled in but not right for this district.
    var council = str(fields['Name of Council']), district = str(fields['Name of District']);
    if (council && !COUNCIL_RE.test(council)) {
      check.push('Unit: council is "' + council + '" (expected Silicon Valley Monterey Bay Council)');
      scoutItems.push('Unit: council should be Silicon Valley Monterey Bay Council (it says "' + council + '")');
    }
    if (district && !DISTRICT_RE.test(district)) {
      check.push('Unit: district is "' + district + '" (expected Coyote Creek)');
      scoutItems.push('Unit: district should be Coyote Creek (it says "' + district + '")');
    }
    var formUnit = unitNum(ctx.unit), pdfUnit = unitNum(fields['Unit Number']);
    if (formUnit && pdfUnit && formUnit !== pdfUnit) check.push('Unit number in the Proposal (' + str(fields['Unit Number']) + ') differs from the website form (' + str(ctx.unit) + ')');
    ['Email', 'Email_2', 'Email_3', 'Email_4', 'Email_5', 'Email_6', 'Email_7'].forEach(function (n) {
      var v = str(fields[n]);
      if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) check.push('An email address doesn\'t look right: "' + v + '"');
    });

    // Signatures.
    var sepPage = (ctx.otherTags || []).indexOf('Signatures') >= 0;
    SIGNERS.forEach(function (s) {
      var g = sigs[s.sig];
      var signed = !!(g && g.marked);
      if (!signed) {
        if (sepPage) check.push('Signature not found on page 11 for ' + s.who + ': check the separate signature file.');
        else if (!g) check.push('Signature box for ' + s.who + ' not found: check page 11 by hand.');
        else { missing.push('Signature: ' + s.who + ' (page 11)'); scoutItems.push('Signature: ' + s.who + ' (page 11)'); }
      }
      if (!filled(fields, s.date) && !(sepPage && !signed)) {
        missing.push('Date next to the signature: ' + s.who + ' (page 11)');
        scoutItems.push('Date next to the signature: ' + s.who + ' (page 11)');
      }
      if (s.name && !filled(fields, s.name) && signed) check.push('Printed name under the signature: ' + s.who + ' (page 11)');
    });
    var yes = str(fields[BENEFICIARY_YES]);
    if (!/^yes$/i.test(yes)) {
      var line = 'Beneficiary approval: mark "Yes", I received the Information for Project Beneficiaries (page 11)';
      if (/^no$/i.test(yes)) line = 'Beneficiary approval is marked "No" for receiving the Information for Project Beneficiaries (page 11)';
      missing.push(line); scoutItems.push(line);
    }

    if (/^yes$/i.test(str(fields['Need Fundraising App?']))) info.push('Fundraising Application needed: Yes');
    if (sepPage) info.push('A separate Signatures file came with it.');
    return done();
  }

  function label(flag) { return FLAGS[flag] || FLAGS.yellow; }

  /** One short line for the tracking tab's "Submission check" cell. */
  function cellText(r, dateText) {
    var n = r.missing.length + r.check.length;
    var head = label(r.flag) + (dateText ? ' ' + dateText : '');
    if (!n) return head;
    var first = (r.missing[0] || r.check[0]).replace(/\s*\(page \d+\)/, '');
    return head + ': ' + first + (n > 1 ? ' (+' + (n - 1) + ' more)' : '');
  }

  /** The Log line (the whole list, for the committee). */
  function logText(r, fileName) {
    var parts = ['[Submission check] ' + label(r.flag) + (fileName ? ' for ' + fileName : '')];
    if (r.missing.length) parts.push('Missing: ' + r.missing.join('; '));
    if (r.check.length) parts.push('Check: ' + r.check.join('; '));
    if (r.info.length) parts.push(r.info.join(' '));
    return parts.join('. ');
  }

  /** The {note} of the "Proposal incomplete" draft: one line per item, for the Scout. '' when there is nothing to say. */
  function emailNote(r) {
    if (!r.scoutItems.length) return '';
    return 'Our first look at your Proposal found these items blank or in question:\n' +
      r.scoutItems.map(function (s) { return '  - ' + s; }).join('\n') +
      '\n\n(Please check them in the workbook, fix what is needed, and send the updated Proposal.)';
  }

  /** Parse the JSON the browser sent; null when there is none or it is broken. */
  function parse(json) {
    if (!json) return null;
    try { var o = JSON.parse(String(json)); return o && typeof o === 'object' ? o : null; } catch (e) { return { error: 'unreadable check data' }; }
  }

  return { evaluate: evaluate, label: label, cellText: cellText, logText: logText, emailNote: emailNote, parse: parse, FLAGS: FLAGS,
    _util: { filled: filled, unitNum: unitNum, SIGNERS: SIGNERS } };
})();

if (typeof module !== 'undefined') module.exports = ProposalCheck;
