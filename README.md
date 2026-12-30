# Coyote Creek Eagle Tracker

A tool for the **Coyote Creek District Advancement Committee** (Silicon Valley Monterey Bay Council) that follows each
Life Scout from the first Eagle Project Proposal through the Eagle Board of Review. Scouts submit their Proposal and
book their Pre-Review Call, Proposal Review and Eagle Board of Review online; unit leaders enter their board members;
committee members schedule sessions on a calendar page and keep working in the tracking spreadsheet they already use.

It was built in two parts. **First, parity with the spreadsheet:** everything the committee did by hand in its tracking
spreadsheet, signup sheet and email can be done through the app, with the same rules applied every time (consistent
names, dates and columns, no typing errors in row moves, quicker than finding the spreadsheet). The spreadsheet stays
the record. **Then, beyond the spreadsheet:** pages for Scouts and units, online booking, in-browser signing, the
Outbox and digest, Council email filing, statistics and more. The [overview](docs/overview.md) lists both.

> **Status (2026-12-01, API 0.102.0):** **production** runs as the Council account (`cc-advancement@…`) on the
> real tracking sheet at **https://ccac.svmbc.org**, **live since 2026-10-22**, all booking online since 2026-10-26
> (test mode off, `onlineBooking` = `all`): Proposals come in only through the website (email first), and Scouts book
> their Pre-Review Call, Proposal Review and EBoR online. Committee members work on the web pages (dashboard, schedule,
> Outbox, Review outcome with the in-browser **Sign Workshop**, Units, Stats, Admin) and in the sheet. Council's Formsite
> applications and "Ready for EBOR" emails are filed into the Scouts' folders automatically. Feature complete for now
> (2026-11-30): fixes and small requests only. A **staging** copy with anonymized Scouts is the committee's playground.

**Start here:** [docs/overview.md](docs/overview.md) (what it does, spreadsheet parity and beyond, how it's built, data
and privacy), the [handover guide](docs/handover.md) (taking over maintenance: access, setup, what runs by itself,
the yearly calendar, troubleshooting), the [glossary](docs/glossary.md) of committee terms, the
[process flow](docs/process-flow.md), and the [history](docs/history.md) of how it was built (October 10 to
November 30, 2026).

> **About this repository.** The tool was built for one district and runs in that district's Google Workspace: this
> code holds no Scout data, and every example in it is fictional (Scout_1, Theodore "Teddy" Sample, units like T910).
> It is published as a portfolio piece and for other districts or councils who want a starting point; Settings,
> section names and email wording are meant to be adapted, but expect to read the code. This repository starts from
> one commit. Despite a conscious and deliberate effort, a few real names, including from the author's own family,
> slipped into the earlier private repository's commit history. To protect personal information, especially that of
> minors, the code was published as a new repository without that history; [docs/history.md](docs/history.md)
> records what the history showed. MIT License ([LICENSE](LICENSE)).

## At a glance

- **One Google Apps Script project** attached to the tracking spreadsheet does all the work: sheets, district Drive,
  Gmail, Calendar (with Meet), the **Eagle Tracker** menu and installable triggers.
- **Static pages** on Firebase Hosting (`web/`): landing, submit a Proposal, confirm, proposal guide, sign in,
  the Scout's page, the unit page, and the **committee pages**: dashboard (`/committee`), schedule, Outbox,
  Review outcome, Units, Stats and Admin (`/committee/*`). No data and no credentials in them; they call the script. One shared header
  (`js/header.js`).
- **No database, no servers, no passwords.** Sign-in is a one-time link emailed to an address already on file.
- **Data stays where it is:** the tracking and schedule sheets, the district Google Drive, and one Google Doc of email
  templates.
- **If it's switched off,** the committee keeps working in the same spreadsheet by hand, with nothing lost.
- **Tested:** the rules are plain JavaScript in `apps-script/src/lib/` and the browser-side PDF rules in `web/js/pdf*.js`, with
  over 800 tests that run without Google (`npm test` = a TypeScript check of `web/js/pdf*.js`, then vitest).

## Stages (tracking-sheet sections)

Section names and order live in Settings (columns D:G); keys never change.

| Key | Section | What happens |
|---|---|---|
| `proposal_received` | Proposal Received | Scout submitted on `/intake` and confirmed; files filed and renamed; row lands at the top |
| `proposal_incomplete` | Proposal Incomplete | Something is missing; Scout sends an update |
| `intake_to_book` | Intake Review: To Book | Scout books a ~20-min Google Meet Pre-Review Call (adult 21+ confirmed) |
| `intake_booked` | Intake Review: Booked | Call booked (booking moves the row; cancelling moves it back) |
| `intake_revisions` | Revisions Requested for Review | Changes needed before the in-person review |
| `review_to_book` | In-Person Review: To Book | Scout books a Proposal Review (in person; the members are named once booked) |
| `review_booked` | In-Person Review: Booked | Review booked |
| `proposal_revisions` | Proposal Revisions Requested | Changes after the review |
| `proposal_approved` | Proposal Approved | Status only |
| `app_submitted` | Application Submitted | Status only |
| `app_verified` | Application Verified | Scout books the EBoR; unit contacts notified and enter Unit Board Members on `/unit` |
| `ebor_booked` / `ebor_paused` | EBoR Booked / EBoR Paused | Invite to Scout, parent, reps and unit board members |
| `eagle_earned` / `eagle_not_awarded` | Eagle Earned / Eagle Not Awarded | Outcome |
| `beyond_age`, `proposal_not_approved` | Beyond Age: Special Needs, Proposal Not Approved | Side sections (bottom of the tab) |
| `closed` | Closed | Terminal side section (last): withdrew, aged out, extension denied, moved away, duplicate. Status only; Scout's page: "Your record is closed. Questions? Reply to the committee." No email; the folder moves to `Archive/Closed` (`closedFolder`) and comes back out on Reopen. Closed in a past year: archived each January (see Admin page) |

Committee members move Scouts with the row's **Action** dropdown (rows land at the **top** of the new section).
Every event and typed note is kept in a per-Scout **Life to Eagle Log** (Google Doc), linked from the Notes cell.

---

# Maintainer manual

## Repository layout

```
apps-script/              clasp rootDir (pushed to Apps Script)
  appsscript.json         scopes, Advanced Calendar + Docs services, web app = execute as deployer, access Anyone
  src/lib/                PURE logic, unit-tested in Node (no Google services)
    settingsModel.js      Settings tab → object; sections (keys, labels, aliases), Scout status text, Action options
    sheetModel.js         machine header row, _key column, sections, Record IDs, auto-keying
    sheetKind.js          production vs STAGING/Test Copy (by file name); council-account check for menu items
    identity.js           sign-in links and sessions
    mailPlan.js           test mode; sign-in links never copied to the group; staging pass-through for committee sign-in
    intake.js             intake validation, units (T/C/S), file names + versions, duplicate check, receipt text
    scoutFiles.js         standard names, Archive plan, field diffs, log lines
    shrinkFiles.js        Shrink PDFs…: which files to list, smaller-copy name, chunk ranges, log line
    booking.js            slot types and rules, open slots, blocked times, keys, invite sync (add/remove), email text
    committeeSchedule.js  committee page: calendar entries, slot checks (past, overlaps, cutoff, batches), Scout dropdowns, row order
    units.js              unit tabs combined (Key 3 + Unit Contacts + Unit Info), Unit Board Members, unit emails
    key3.js               reads Council's Key 3 export (CSV / Sheet) by header names
    digest.js             digest schedule, selection and email
    templates.js          email template tabs → subject + HTML + text (placeholders, lists, formatting)
    templateCatalog.js    every templated email: tab name, placeholders, starting wording, How-to text
    pending.js            new files waiting on the committee (_pending_since): raise/keep oldest, age, waiting list
    outbox.js             Outbox helpers (addresses, HTML ↔ text, cleaning edited HTML, attachments, log lines)
    board.js              dashboard tabs (sections → tabs, ages, last note)
    scoutDetail.js        detail window: column → tab by group heading, cell types, edit validation, log lines
    scoutLog.js           log panel: new-note prefix (date, [initials]), text clean-up, edit checks
    eagleDone.js          Eagle earned in one step (file names, recipients, unit names) + folder placement rule
    stageActions.js       dashboard row actions per stage (dates recorded, row move, email, column filled when sent)
    proposalOutcome.js    Review outcome: initials (AB, CD → AB&CD), signed file name, Archive plan, dates, dashboard counts
    reminders.js          EBoR reminder (4.3.c): which boards are due, board list text
    projects.js           Projects tab: current + Eagle Archive + Closed Archive projects in one list, default order
    closing.js            Closed records: reasons, close / reopen plans, the _closed cell, "Close?" suggestions, January archive rows (no contact details), closures by reason
    nudges.js             hourly nudges (4.1.h, 6.2.b, 6.2.c), _stage_since, the digest's "Awaiting action" list
    settingsView.js       Admin → Settings: settings grouped with help
    access.js             who an email is, in one place: records, units, Committee row, Admin / Support, pending signatures (whoIs)
    signatures.js         remote EBoR signing ledger (_Signatures): series, who signs which box, request checks, conflict check
    people.js             Admin → People: committee member list, add / edit checks
    adminRules.js         Admin page: held web submissions and their actions; January archive (years, rows to delete)
    sectionSort.js        EBoR Booked in EBoR Date order (latest at the top): wanted order + row moves
    stats.js              Stats page: this year live (months, ages, female, pipeline, speed, units, sessions); history rows
    templateSamples.js    email preview: sample values for every placeholder, TEST banners
    emailMenu.js          "Email…" action: which emails fit a stage, what each needs, recently sent
    eborPaperwork.js      EBoR paperwork: field map, MM/DD/YY, signer rules, Verified file picking, archive plan, Demo Scout rules
    formTemplates.js      Form Templates folder: which folder (formTemplatesFolderId / stampsFolderId), which PDF is the blank report / application
    unitDirectory.js      unit contacts on the web: Key 3 rows vs unit-provided, directory, validation
    unitBroadcast.js      "Email the units": recipients by unit type and role, unique, Bcc batches
    openTimes.js          open-times email: Scouts ready to book a type, one To/Cc list, the times to list
    unitCalendar.js       unit page calendar (the unit's Scouts' sessions, open times)
    anonymize.js          staging playground: fake Scouts, scrubbing names/emails/phones
    councilApp.js         Council Formsite Eagle application emails: which Scout (graded match), which file is which, names
    councilVerified.js    Council "Ready for EBOR" emails: subject → Scout, OCR → which file is which, Verified Application name, archive
    eagleCount.js         Eagles to Date per unit: the number to announce, "+1" on Eagle earned, {eagleNumberLine}
    stamps.js             Sign Workshop stamps: which files in the Form Templates folder are stamps (PNG, at most 2 MB)
    workbookSurvey.js     TEMPORARY (2026-11-29): workbook survey export / import / renames (see Workbook survey)
  src/*.js                thin adapters over SpreadsheetApp / DriveApp / MailApp / Calendar / Docs / LockService
    router.js             doPost → actions (sign-in, intake, update, booking, units, committee, Outbox); timing log
    records.js            Candidate Records (one read per request); withLock_
    cache.js              per-request memos + 5-minute script cache (Settings, Committee, units, sessions, templates)
    auth.js               request / redeem sign-in link, whoami (roles), sign out
    intakeQueue.js        intake, confirmation, promotion, duplicate handling, Intake Queue actions
    scoutUpdate.js        Scout folders, the Scout's page, Scout Update, Life to Eagle Log lines
    bookingActions.js     schedule sheet, Calendar invites, booking/cancel, invite sync, unit notices, menus
    committeeActions.js   committee page: schedule, create/edit/delete slots, members on booked slots, cancel, create-and-book
    outboxActions.js      Outbox queue and actions (attach / remove / download files; Send includes them)
    pendingActions.js     raise/clear _pending_since, amber Action colour (conditional format)
    scoutDetailActions.js scoutDetail / scoutSave / scoutMove (detail window: tabs, edits, correction moves)
    scoutLogActions.js    scoutLog / scoutLogAdd / scoutLogEdit (log panel)
    folderPlace.js        folder placement (202x / EBoR year / Exceptions), Admin → Folders: place by stage
    rowActions.js         rowAction / uploadRowFile / rowFinish: dates, move, log, Outbox draft (unit contacts included)
    reviewActions.js      committee dashboard counts and rows; Review outcome (upload signed Proposal, dates, move, log, email draft)
    committeeUploadActions.js  Scout detail → Add files…: a member files a Scout's files (same naming / versions as a Scout upload)
    shrinkActions.js      Scout detail → Shrink PDFs…: chunked download of a big PDF (or a shortcut's target), smaller copy saved as …-compressed.pdf
    remindersActions.js   hourly EBoR reminder → Outbox
    closingActions.js     Close record… / Reopen… / Keep open row actions, "Close?" suggestions, January archive of Closed records
    nudgesActions.js      hourly nudges, digest "Awaiting action" data, daily health check (6.9.e)
    adminActions.js       Admin page: held submissions (attach / promote / resend / spam), January archive
    unitRequests.js       unit "host a board" requests (Unit Requests tab)
    sectionSortActions.js keeps EBoR Booked sorted; Admin → Sort EBoR Booked by EBoR date
    statsActions.js       Stats page; Stats History tab
    templatePreviewActions.js  Admin page email preview / send a test copy to yourself
    emailActions.js       "Email…" action: (re)draft a stage's emails into the Outbox
    unitDirectoryActions.js  Units page / unit page contacts: list, edit, add, remove; the sheet tables (unitTables)
    broadcastActions.js   Admin → Email the units (preview, test, send in Bcc batches)
    openTimesActions.js   committee page: several sessions at once (saveSlots), open-times email draft
    templateMail.js       mailFromTemplate_ (template Doc → email, or built-in wording), template Doc setup
    unitActions.js        unit contacts' page (EBoRs, board members, calendar, Eagle candidates)
    unitContacts.js       unit tabs, Key 3 import (plan + write)
    key3ImportActions.js  Units page: Import Key 3… (preview, apply)
    digest.js             Activity tab, digest trigger, Digest Log
    notes.js              Life to Eagle Log
    triggers.js           installable edit/change triggers (Action column, notes, names, Intake Queue, cache clearing)
    folders.js            staging/dev folders (create, mock) and the 202x + year folder list
    anonymizeStaging.js   Admin → Anonymize this STAGING sheet
    councilAppActions.js  hourly: file Council Formsite application emails into Scout folders; Council Applications tab
    councilVerifiedActions.js  hourly: file Council "Ready for EBOR" emails (Verified Application); Council Verified tab; OCR
    eagleCountActions.js  Unit Info → Eagles to Date (unit page / Units page edits; +1 on Eagle earned)
    stampActions.js       Sign Workshop: stampList / stampFetch (committee only)
    formTemplateFiles.js  opens the Form Templates folder (stamps, blank forms such as the demo's Eagle Application)
    surveyActions.js      TEMPORARY (2026-11-29): Admin menu → Workbook survey items
    tabs.js settings.js mail.js menu.js setup.js
  src/tools/              fakeSchedule.js
web/                      Firebase Hosting: index, intake, confirm, proposal-guide, signin, update, unit,
                          committee.html (dashboard), committee/{schedule,outbox,review,units,stats,admin,dev,ebor-paperwork}.html (absolute /css /js paths)
  js/                     api.js (fetch), config.js (API URL per host), header.js (shared header), files.js (uploads),
                          committee.js (session, committee nav), outbox.js (Outbox UI, page + schedule popup),
                          boardSort.js (dashboard sorting inside a stage), photos.js (EBoR photo resize + EXIF date),
                          calendarView.js (FullCalendar, loaded on demand: Scout and unit pages),
                          unitContacts.js (unit contacts panel: committee Units page + unit page),
                          tableSort.js (Units page sheet tables: sort by date / time / day / number / unit, filter),
                          pdfPlan.js (pure: Scout folder file roles, workbook edition, which page is ours, placement math),
                          pdfEngine.js (pdf.js inspection, BSA workbook decryption, sign + flatten with pdf-lib),
                          pdfWorkshop.js (Sign Workshop dialog on the Review page; libraries and fonts loaded on demand),
                          pdfInk.js (signature image helpers), pdfDraw.js (touch / stylus draw pad), pdfView.js (page viewer with draggable marks),
                          pdfZoom.js (zoom control for both page viewers),
                          pdfShrinkPlan.js (pure: which photos in a PDF to resample, and to what size),
                          pdfShrink.js (shrink an oversized PDF in the browser: at upload over the limit, and the dashboard's Shrink PDFs),
                          pdfPaperwork.js (EBoR paperwork: Requirement 7 page and date boxes, form fill), pdfPaperworkPage.js (that page),
                          pdfStrokes.js (pen strokes as data, pure), pdfDraw.js (pad engine), pdfSignPad.js (the signing overlay)
test/                     vitest (+ tsconfig.json: type check of web/js/pdf*.js)
tools/deploy-api.mjs      npm run deploy:api[:staging|:prod]
tools/shrink_pdf.py       shrink an oversized PDF (phone photos) on your own computer; see the file's header
docs/                     overview (spreadsheet parity and beyond), handover (taking over maintenance), glossary, process flow, history
```

Apps Script has no modules: every file shares one global scope. Lib files are IIFEs that export one global
(`SheetModel`, ...) and also `module.exports` for Node. **Don't reference another file's globals at load time**, only
inside functions (`test/gas-load.test.js` checks this and that every entry point exists).

## Sheet conventions

- **A Scout in several units** (Jim W. 2026-11-01): list them in the Unit cell, **primary first** ("C967 T911",
  "T910 / C917"; space, slash, comma or a line break between). The primary unit is the one on the Eagle application:
  its contacts get the EBoR emails, only it sets Unit Board Members, and files, folders and the Stats page use it.
  Every listed unit sees the Scout on its unit page (Eagle candidates, EBoR list, calendar); the others see the board
  read-only. `Units.codes` / `Units.primary` / `Units.primaryText`; `Units.find` uses the primary.

- A **hidden machine header row** directly above the visible header row holds unique column names (`scout_name`,
  `parent_email`, `proposal_review.date`, ...). Scripts use these names, never column letters, so columns can be
  added and moved. After adding a column, **Admin → Name new columns**.
- A **hidden `_key` column** (column A) holds `S:<section key>` on section label rows and a Record ID
  (`R-yymmddhhmm-XXX`) on each Scout row. A Scout's status is the nearest `S:` above it (position = status).
- **Hidden columns at the far right:** `_folder_id`, `_log_id`, `_cc`, `_pending_since`, `_request` (the committee's
  last request, shown on the Scout's page), `_stage_since` (`<section> <date>`: when the Scout reached the stage; reset
  by the hourly run whenever the section differs, so hand-dragged rows count too), `_closed` (Closed records: JSON
  `{r: reason, d: date, by: initials, from: stage key, n: note}`, so Reopen knows where it came from) and `_close_snooze`
  (a "Keep open" decision hides the "Close?" suggestion until that date), `_close_flag` (a "Close?" a member set by hand:
  JSON `{r: why, d: date, by: initials}`), `_pending_close` (Pending Close: JSON `{r: why, d: date, by: initials, from: stage key}`,
  so "Not closing after all…" knows where it came from). They travel with the row.
- **Tabs the tool adds:** Settings, Intake Queue, Uploads Log, Committee (Name | Initials | Email | Active), Unit Info
  (Unit | Under Review | … ; any mark in a column titled "Under Review" / "…restrict…" = under review), Unit Contacts,
  Key 3, Activity, Digest Log, Outbox, Unit Requests, Stats History (past years for the Stats page), Closed Archive (January archive of Closed records), `_Sessions` (hidden). The **Eagle Archive** tab (past years' Eagles) is not made by Setup / repair: it began as a copy of the tracking tab, and the January archive creates it from the tracking tab's header rows when it is missing. Setup / repair tabs adds missing tabs,
  columns, Settings keys and sections, and never deletes anything.
- **Schedule sheet** (separate file, Settings → `scheduleSheetId`): one row per session, hidden machine row with
  `date, day, time, scout_name, unit, reps, board_members, slot_type, location, address, duration_min, record_id,
  event_id, _key`. Rows are kept in date order.
- **The schedule row is the source of truth** for who and when: the Calendar invitation and the tracking row's
  Date/Who columns (Pre-Review Call, Proposal Review, EBoR → `ebor_ccac_reps`) are copied from it on every sync
  (schedule edits, committee page changes, hourly). Nothing flows back from the tracking tab.
- **EBoR Booked stays sorted** by EBoR Date (latest at the top, the next board at the bottom; no date first): after a
  move in, a tool-written or typed EBoR Date, and Admin → Sort EBoR Booked by EBoR date. Whole rows move.
- **Test mode** (Settings → `testMode`) is ON by default and fails safe.

## Environments

| | dev | staging | prod |
|---|---|---|---|
| Google account | Jim's Gmail | the Council account (`cc-advancement@…`) | the Council account (`cc-advancement@…`) |
| Sheet | `Test Copy of …` in Jim's My Drive | `STAGING …` in the Council shared drive (fake Scouts) | `Coyote_Creek_Life_to_Eagle_Tracker`, tab `Eagle Tracker` |
| clasp | `.clasp.json`, user `default` | `.clasp.staging.json`, user `cc` | `.clasp.prod.json`, user `cc` |
| Firebase | `ccac-eagle-tracker-dev` | `cc-eagle-tracker-staging` | `cc-eagle-tracker` |
| Pages | `ccac-eagle-tracker-dev.web.app` | `cc-eagle-tracker-staging.web.app` | **`https://ccac.svmbc.org`** (Council DNS, live 2026-10-23; also `cc-eagle-tracker.web.app`). Settings → `webOrigin` = `https://ccac.svmbc.org` |
| Commands | `npm run deploy` | `npm run deploy:staging` (`:api:staging`, `:web:staging`) | `npm run deploy:prod` (`:api:prod`, `:web:prod`) |

`web/js/config.js` holds one `/exec` URL per environment; a page picks it by the host it is served from (unknown host =
no API). Non-production pages show a "test site" note. The file name decides how the scripts treat a sheet
(`lib/sheetKind.js`): `Test Copy …` / `STAGING …` = non-production, anything else = production.

## Deploying

```
npm test
clasp -u cc -P .clasp.<env>.json push --force     # sheet code (menus, triggers) runs this at once
npm run deploy:api:<env>                          # web app (/exec) runs a frozen version until redeployed
npm run deploy:web:<env>                          # pages
```

Jim keeps these steps (plus `git push`, refusing to run with uncommitted changes) in a local, untracked `pub`
script. If the landing page's API version differs from **Admin → Self-check**, run `deploy:api` again. Google Workspace
session control may expire the cc logins (`invalid_rapt`): `clasp -u cc login --no-localhost`,
`firebase login:add --no-localhost`. The Firebase deploy commands use the account set for this folder: run
`firebase login:use <the Council account>` once (no account names are kept in the repo). After a deploy that adds Settings keys or tabs, run **Admin → Setup / repair tabs**.

### First-time setup (staging or prod, as cc-advancement)

1. The sheet (staging: a copy named `STAGING …`; prod: the real one). **Extensions → Apps Script** → Script ID into
   `.clasp.<env>.json`; `clasp -u cc -P .clasp.<env>.json push --force`.
2. Reload → **Admin → Setup / repair tabs** (approve permissions as cc-advancement).
3. **Settings:** `webOrigin`, `testMode` TRUE, `testRecipient`, `adminEmail`, `trackingTab`, `intakeFolderId`,
   `scoutsFolderId`, `scheduleSheetId`, `committeeGroupEmail`, `councilDomain`, `councilEaglesEmail`, `onlineBooking`.
4. The tracking tab must already have the tool's structure (hidden `_key` column and machine row, Record IDs, section
   rows, Action column): start from a copy of an existing tracker sheet. (The October 2026 one-time Migration that added it
   to the original sheet was removed on 2026-11-29.)
5. `node tools/deploy-api.mjs --env <env> --create "<env> first deploy"` → URL into `API_URLS.<env>` in `config.js`.
6. `npm run deploy:<env>`; **Admin → Install sheet triggers**; **Admin → Templates: create Doc / add missing tabs**;
   **Self-check**.

The production cutover steps (folders, logs, Unit Info highlight, protections) are in the cutover checklist (a design note kept outside the repo).

## Settings reference (Settings tab, A:B; kept A → Z by Setup / repair tabs, sections in D:G untouched)

| Key | Default | Meaning |
|---|---|---|
| `testMode` | TRUE | All mail and invites only to `testRecipient`, `[TEST]` subject |
| `testRecipient`, `adminEmail` | | Test inbox; error reports |
| `testDeliverToCommittee` | FALSE | Staging: mail addressed only to Committee tab members (their sign-in links) is delivered |
| `committeeGroupEmail`, `replyTo` | | Group copied on Scout emails; Reply-To on every email (blank = the group) |
| `templatesDocId` | | Email template Doc; blank = built-in wording |
| `trackingTab`, `scheduleSheetId`, `scheduleTab` | Eagle Tracker, , Schedule | Where the data is |
| `intakeFolderId`, `scoutsFolderId`, `inProgressFolder`, `folderReportFolders` | , , 202x, | Drive folders |
| `webOrigin` | | Base URL of the pages (links in emails) |
| `onlineBooking` | Pre-Review Call | Types Scouts book online (`all`, `none`, or a list) |
| `bookingLeadHours`, `reviewLeadHours`, `eborLeadHours`, `cancelCutoffHours` | 48, 48, 336, 24 | Online booking/cancel cutoffs (a session's own Lead (h) replaces the booking cutoff) |
| `intakeMinutes`, `reviewMinutes`, `eborMinutes`, `followupMinutes` | 20, 60, 90, 30 | Default session lengths (committee page); `followupMinutes` is the Follow-Up / Consult |
| `defaultStartTime`, `defaultLocation`, `defaultAddress` | 7:00 PM | Committee page defaults |
| `linkMinutes`, `sessionDays`, `committeeSessionDays` | 60, 14, 30 | Sign-in link and session lifetimes |
| `signinCode` | FALSE | TRUE: the sign-in email also carries a 6-digit code, typed on the page that asked (5 tries; one waiting code per browser; using the link or the code uses up both). For iPhone email apps that open links in their own browser |
| `linkBrowserCheck` | log | Sign-in link opened in a different browser than the one that asked: `off`, `log` (record in `_SignIns` only), `enforce` (blocked, with a "Send a fresh link to this browser" button) |
| `intakeLinkHours` | 6 | "Start your Proposal" link lifetime (max 6) |
| `submissionCheck` | TRUE | Submission Check of each new Proposal (🟢/🟡/🔴 tag and column, Log line, Pending Outbox draft). FALSE turns it off: the uploads keep nothing, no flag, line or draft; flags already written stay |
| `parentsSignIn` | FALSE | TRUE lets parent/guardian addresses sign in to the Scout's record |
| `digestHours`, `digestTo` | 6 PM, | Committee digest schedule and recipients |
| `intakeConfirmDays`, `intakePurgeDays`, `maxUploadMB` | 7, 14, 20 | Intake |
| `formTemplatesFolderId` | | **Form Templates** Drive folder (stamps and blank forms): the stamp PNGs for the Sign Workshop (blank = no Stamp button) and the blank Eagle Application (demo). Blank = the older `stampsFolderId` (same folder renamed; still read; Setup / repair copies it across once and leaves the old key) |
| `councilDomain` | (blank) | Menu items need a Council account |
| `approvalRep*` | | Council/District Project Approval Representative (proposal precheck, later) |
| `*DateColumn`, `*WhoColumn`, `calendarId` | | Tracking columns filled on booking; calendar |
| `approvedDateColumn` | (blank) | Approved Date column for the Review page; blank = the column whose machine name ends in `approved_date` |
| `appSubmittedColumn`, `appVerifiedColumn`, `eborEmailedColumn` | (blank) | Row-action date columns; blank = found by name (Self-check shows them) |
| `eborWhoColumn` | `ebor_ccac_reps` | EBoR board initials copied from the schedule (type it on the Settings tab: a blank cell there overrides the default) |
| `femaleColumn` | (blank) | Female column for the Stats page; blank = the column whose machine name is/ends in `female` |
| `pleaseBookDays` | `Intake 7,14; ESSPPR 7,14; EBoR 7` | "Please book" reminders: days in the To Book stage per session type (code or label); a type with no days = none |
| `signingNudgeDays` | 3 | Proposal signatures in progress: listed in the digest after this many days waiting on a signer |
| `signatureDays` | 14 | EBoR paperwork signed outside the room: each signer's request stays open this many days |
| `councilAppFrom` | (blank = off) | Council Formsite application emails filed into Scout folders from this date |
| `councilVerifiedFrom` | (blank = off) | Council "Ready for EBOR" emails (Verified Application) filed into Scout folders from this date |
| `eborReminderDays`, `dayOfContact` | 3, | EBoR reminders drafted this many days before; "Running late?" line |
| `councilAckDays`, `svmbcReceivedMark`, `councilEaglesEmail` | 7, `*`, (blank) | Waiting on Council; Council Eagle Services address (Self-check flags it when empty) |
| `eborDoneColor`, `exceptionsFolder`, `unitPipeline` | #93c47d, Exceptions, TRUE | Eagle earned paint; folder; unit page candidate list |
| `closeReviewDays` | 180 | Proposal Not Approved / EBoR Paused with no log line or update for this many days: amber "Close?" tag and digest line (also at 18 or older). Beyond Age is never suggested |
| `closeSnoozeDays` | 90 | "Keep open" hides the "Close?" suggestion for this many days |
| `eagleArchiveTab` | Eagle Archive | January archive: a past year's Eagles go to the top of this tab, in the tracking spreadsheet |
| `closedFolder` | Archive/Closed | Closed Scouts' folders move to `<Scouts folder>/<this path>` (created when missing) when the record is closed; the January archive uses it too |
| `eborSignupUrl`, `reviewSignupUrl` | | `{scheduleLink}` while those types aren't booked online |

## Features in detail

### Committee menu (Eagle Tracker)

Menu items run as whoever clicks them, so on staging/production they require an `@svmbc.org` account. Committee
members use the Action column, the schedule sheet and the committee page instead (all run as cc-advancement).

- **Intake OK / Resend booking link / Book a slot / Cancel booking / Sync invites now** (select a Scout's row).
- **Intake Queue:** promote, mark as spam, purge old unconfirmed submissions.
- **Admin:** setup / repair tabs, self-check (also lists units under review), name new columns, test email,
  **Templates: create Doc / add missing tabs / number the tabs / rebuild catalog**, fake schedule, key new slots, install
  sheet triggers, digest now, mock folders / create folders (staging) / place by stage, **Anonymize this STAGING sheet**,
  start Life to Eagle Logs, **Sort EBoR Booked by EBoR date**, and the temporary **Workbook survey** items (below).
  Key 3 is imported on the Units page (**Import Key 3…**).

| Task (committee member) | How |
|---|---|
| Move a Scout | Action column → section (moving to a To Book stage emails the booking link) |
| New files looked at, nothing to change | Action column → "✓ Checked: nothing to do" (clears the amber) |
| Email the Scout their status + page link | Action column → "✉ Email status + page link" |
| Sort a section by age | Action column on the section's header row |
| Create, change, delete sessions; book a Scout; manage members; cancel | `/committee/schedule` |
| Record a Proposal Review outcome (upload the signed Proposal) | `/committee/review` |
| Check / send emails waiting for review | `/committee/outbox` (also a popup on the schedule) |
| Held web submissions, unit requests, January archive, email preview | `/committee/admin` |
| Sign the Verified Application at the board | `/committee/ebor-paperwork` (link on Dev) |
| Statistics | `/committee/stats` |
| Book / cancel on the sheet | Schedule sheet: type / clear the Scout's name in a slot |
| Promote / spam a submission | Intake Queue → Action column |

### Sign-in and roles

One sign-in page for everyone (`/signin`, emailed one-time link). The email decides what the signed-in page offers:
Scout record(s), unit contact (`/unit`), committee member (Committee tab Email → `/committee`, 30-day sessions). Several
roles at once are fine. Every action re-checks the role on the server.
- **Only the Scout's own address signs in** for a Scout record (`scout_email`). Parent/guardian addresses are copied on
  every email but don't sign in (Settings `parentsSignIn` = FALSE; TRUE restores parent sign-in). Jim W. 2026-10-28.
- **Sign-in links are single use** (the check and the use-up run under the script lock) and, with Settings
  `linkBrowserCheck`, tied to the browser that asked (Jim W. 2026-10-29): the page sends a random per-browser id
  (`eagleBrowserId` in local storage) with the request and again when the link is opened. `log` (default) records
  every opened link in the hidden **_SignIns** tab (result: match / mismatch / no-id / old-link, device + browser
  asked on and opened on); `enforce` blocks a mismatch and offers **Send a fresh link to this browser**, which mails a
  new link to the address on file (never one the visitor types), so a forwarded link is useless. Watch `_SignIns` for
  a couple of weeks (iPhone email apps open links in their own browser) before switching to `enforce`.
- **Sign-in code** (Settings `signinCode`, off until switched on): the email also says "Or type this code on the page
  where you asked for the link: 482 913", and `/signin` shows a code box after "Email me a link". The code is kept for
  the asking browser only, so a forwarded code is as useless as a forwarded link. Template 0.1.a's `{code}` line drops
  out while it's off. Logged in `_SignIns` as result `code`.
- **Email first** (design note kept outside the repo): an address not on file gets the same on-screen reply and a
  **"Start your Proposal"** email (template 0.1.b) with a link to `/intake?t=…` (Settings `intakeLinkHours`, max 6).
  An address with an old-style Unconfirmed submission gets that confirmation link again instead.

### Committee pages: menu bar and page actions (2026-11-05)

One bar on every committee page (`renderNav` in `web/js/committee.js`): the **views** as tabs (Dashboard, Schedule,
Outbox with its count, Units, Stats, Admin) and the member's menu (name, test mode, Sign out). **Actions** sit next
to each page's title (`actionButton`): Dashboard: **Record outcomes** (count of reviews waiting) and **Email open
times** (opens the Schedule page's dialog: `/committee/schedule?ot=1`); Schedule: **New session**, **Email open
times**, **Record outcomes**. Review outcome has no tab (it is an action; its page stays). Counts are remembered in
the browser (`ccacOutboxN`, `ccacReviewN`) so every page shows them at once.

### Committee dashboard (`/committee`)

A strip of counts linking to the other committee pages (outcomes to record, new files waiting, Outbox, items on the
Admin page, sessions booked in the next 14 days), then **tabs of Scouts** (`lib/board.js`, one read of the tracking tab), grouped by stage in sheet
order (= order of arrival):

| Tab | Sections | Columns (+ Candidate, Unit, Age, last note) |
|---|---|---|
| Proposals (default) | Proposal Received … Proposal Revisions Requested | "New files" marker |
| Underway | Proposal Approved | Approved |
| EBoRs | Application Submitted, Application Verified, EBoR Booked | EBoR |
| Eagles | Eagle Earned (archived to the Eagle Archive tab each Jan 1) | EBoR; **age fixed at the EBoR date** |
| Exceptions | EBoR Paused, Eagle Not Awarded, Beyond Age, Proposal Not Approved | Approved, EBoR |
| Projects (last) | every project: current records (any stage), the Eagle Archive, the Closed Archive | its own table (below) |

Tab labels show the count and "· n new" only (2026-11-28); the "Close?" / "Council?" tags are on the rows.

**Projects tab** (2026-11-28; `lib/projects.js`, `projectActions.js` → `projectSearch`, committee only, loaded when opened):
to spot a Scout redoing a project his unit already did, or borrowing another's. Unit · Scout (a link to the folder when the
tracker has it: current records, Eagle Archive rows with a `_folder_id`, Closed Archive) · Project ·
Beneficiary · Beneficiary address · Proposal approved · Status. Proposals not approved yet first ("In review · <stage>",
amber edge), then the newest approval; no date last.
Columns since 2026-11-29/30, in order: **Unit #** · **Project type** · **Proposal approved** · **Scout** · **EBoR date** ·
**Project title** · **Beneficiary** · **Beneficiary address** · **Status**. *Project type* is the generic type from the
workbook survey (tracking columns `survey_type`, `survey_desc`); hover it for the proposal's description, and the search
box finds words in the description too. Headings can be **dragged to reorder** the columns for the visit (a reload
brings back the default order); sorting holds while searching. A **Lien Doan** check box under the Unit heading keeps
only Lien Doan units (Unit Info's "Lien Doan" column; `Projects.markLd`). A search box (every column) and a filter box under each heading
(that column only; `filterColumns` in `web/js/tableSort.js`); every word typed must match; headings sort; at most 400 rows
shown until the search narrows them. Read-only.

Age = birth date to today (one decimal, rounded down; amber from 17.0, red from 17.5). Last note = first line of the
Notes cell, a link to the **log panel** (below). A name opens the Scout's Drive folder. **Sorting** (`web/js/boardSort.js`, browser only, never the
sheet): click a column heading to sort *inside each stage*, again to reverse: Candidate = arrival in the stage
(sheet order, newest first / oldest first), Unit (type, then number), Age (first click: oldest first), Approved,
EBoR (empty values last); "Back to sheet order" resets. Every page load starts in sheet order. Later: search.
Tags come **after** the name.
- **EBoR dates like the sheet:** this month bold, next month light blue, past (no outcome yet) red; the EBoR Booked
  heading says "3 left in Oct · 8 in Nov · 3 later".
- **Board n/3 · n/6 · n:** every booked EBoR shows its board size (district/council members on the Scout's next EBoR
  slot + Unit Board Members): pink under 3, green 3–6, grey over 6 (guests on the invitation?). The tag and the EBoR
  date (EBoR Booked rows with a booked board) are links to that board on the schedule page; the date shown is still
  the sheet's EBoR Date, the tooltip gives the session's.
- **Session column (Proposals tab; 2026-11-03):** Pre-Review Call / In-Person Review Booked rows show the Scout's next
  session of that type ("Wed 11/4 7:00 PM") as a link, plus the committee members' initials (full names on hover) or a
  pink **No member**. Sortable. A session that started under 12 hours ago still shows (`Board.nextSessions`).
- **Follow-ups (2026-11-13):** a Scout's next **Follow-Up / Consult**, at any stage, shows as an orange
  **Follow-up Fri 11/13 5:00 PM** link (members' initials beside it): on its own line in the Session column on the
  Proposals tab, next to the name on the other tabs. Sorting by Session still uses the stage's session only.
- **Deep link:** `/committee/schedule?s=<slot key>` opens that session's details (time, place, members, Unit Board
  Members, ✎) once the fresh schedule is loaded; a session no longer on the schedule says so on the page.
- **EBoRs tab** (Jim W., 2026-11-25, 0.98.0): the EBoR date has the **day of the week** in front (M T W Th F Sa Su). The
  last column switches between **Last note** and **Unit meeting info** (the unit's meeting day, time, place and notes
  from Unit Info: `Board.meetingInfo`, `reviewActions.js`), so a board can be offered at a time and place that suits the
  troop or crew. The choice is remembered in the browser.
- **Unit under review:** the Unit cell is yellow in every stage (Unit Info → Under Review).
Sign-in lands here; `ccacNext` returns a member to the committee page they asked for.

### Waiting on Council (derived)

No column of its own: **signed paperwork sent (date) and SVMBC Received empty** (any mark counts as received). Shown as
a **Council?** label on the dashboard row (amber after Settings `councilAckDays`, default 7), a count in the strip
and the Eagles tab label, and an "EBoR paperwork not yet acknowledged by Council" list (overdue ones) at the top of
the digest. "Send signed paperwork to Council…" is hidden once a sent date exists. Works on older rows too.

### EBoR photos (`web/js/photos.js`)

Prepared in the browser before upload (Apps Script can't resize): HEIC decoded with heic2any (loaded only when
needed), turned upright, long edge ≤ 1600 px, JPEG quality 0.8 stepping down (0.7, then 1280 px) until each photo is ≤ 320 KB, sized so 12 photos stay well under the 8 MB Google Groups limit (2026-11-17; more are allowed: past that only the group's copy may bounce), EXIF DateTimeOriginal = the board's date with the
photo's own time of day (piexifjs). If a helper can't load, the photo still goes, without the EXIF date (said so).

### EBoR reminders and Send later (`lib/reminders.js`, `remindersActions.js`)

Settings `eborReminderDays` (3) before each booked EBoR (shadow bookings included), the hourly trigger drafts ONE
**4.3.c EBoR reminder** To the Scout, the district reps on the slot and the Unit Board Members, Cc the parent/guardian
and the committee: when, where, who is on the board, how the Scout prepares (uniform, workbook, arrive early), what a
Board Member does if they can't come; optional "Running late?" line from Settings `dayOfContact`. (Until 2026-11-02
these were two emails, 4.3.a to the Scout and 4.3.b to the board; both retired. New ID so an old 4.3.a tab isn't used.)
Tab in Review mode → Outbox; once per board (Script Properties `rem:<slot>:<start>`; a moved board gets
new reminders). In the Outbox a member edits a draft and either sends it or uses **Send later**: "2 days before" /
"1 day before" the session (when still ahead) or any date and time. The hourly trigger sends scheduled emails within
the hour (`outboxSendDue_`; logged "sent as scheduled"; a failure goes back to the Outbox with the reason).
**Unschedule** puts it back. Outbox columns `Event at`, `Send at`, `Scheduled by`.

### Council Eagle applications from Formsite (`lib/councilApp.js`, `councilAppActions.js`)

When a Scout submits the Eagle application on the Council's Formsite form, Formsite emails cc-advancement (from
`noreply@fs10.formsite.com`, subject `Eagle Project Result: <name>`) with the uploads attached. The hourly trigger
files them:
- **Which Scout, best effort, graded:** **Matched** = same first and last name (middle names ignored on both sides) in
  the unit (`Unit Type` + `Unit #`). Anything looser is **Check**: the schedule sheet's name matching (short forms,
  certificate name, no unit on the form), same unit + same last name, same unit + same first name, the Scout's email,
  the parent's email + same last name (each only when exactly one Scout fits; never a guess between two).
- **Which question:** read from the email's answer table (each upload row links to the attachment's file name);
  Formsite field numbers (25 application, 26 workbook, 63 statement, 15 project pictures) only as a fallback.
- **Files, all at the top of the Scout's folder** (no subfolder; nothing else moves): `<Name>-<Unit>-Application_RankApplication`,
  `_AdvancementReport`, `_Workbook`, `_Statement`, `_ProjectPhoto-01…`, `_UniformPhoto-01…`, `_File-01…` (unknown
  question), plus `_FormsiteEmail.pdf` (the answers; no images, no IP/browser rows). `-Application` sorts them together,
  apart from the Proposal files. A resubmission moves the earlier `-Application_` files to `Archive/`.
- **Log:** "[Council] Eagle application submitted on Formsite (#ref): n files filed" (Life to Eagle Log + the
  digest's changes); a Check match says "CHECK the match (how, what the form says)"; files linked in the email but
  not attached are named there ("get from Formsite").
- **Promotion (2026-11-04): only a Matched Scout in Proposal Approved** moves to Application Submitted, through the
  "Application submitted…" row action as "Council" (date = the email's; fills Application Submitted; 3.1.a
  acknowledgement drafted into the Outbox like a member's click). A close match in any other stage stays put:
  Match = **Stage?** (Stage column says where they are). A **Check** match never moves.
- **No match:** files + PDF go to the intake folder → `Council applications (no match)/#ref <name> (<unit>)`.
- **Council Applications tab:** one row per email (Received, Ref, name/unit on the form, Match, Scout, How, Files,
  Not attached, Folder, Email link, **Checked**, Stage). No committee email: **Check**, **Stage?** and **No match** rows are in the
  digest's Awaiting action ("Council applications to check") until a member ticks **Checked** (Matched rows start ticked).
  The dashboard shows a red **Formsite** tag on the Scout's row (Check / Stage?) until then: hover for why, click for
  the folder. A lookup on the tab by Record ID (`CouncilApp.flags`), no tracking-tab column.
- **Once per email:** Gmail labels `Eagle Tracker/Filed`, `…/No match`, `…/Error` (admin emailed; remove the label to retry).
  Filed and No match are archived (out of the inbox, under their label); Error stays in the inbox.
- **Off until** Settings `councilAppFrom` = a date (YYYY-MM-DD): only emails from that day on.
- Needs the `https://mail.google.com/` scope (Apps Script's Gmail service): cc-advancement approves it once.

### Council "Ready for EBOR" emails (`lib/councilVerified.js`, `councilVerifiedActions.js`)

After Council verifies an Eagle application, a Council staff member emails cc-advancement from their own address,
subject `<Scout name>, <Unit>, Ready for EBOR`, with the **Verified Eagle Application** (the submitted application
plus Council's verification signature) and sometimes corrected documents. The sender varies, so only the subject is
used (`Fwd:` / `Re:` prefixes are fine). The hourly trigger, right after the Formsite emails, files them:
- **Which Scout:** the subject's name and unit through the same graded match as Formsite (`CouncilApp.matchRecord`):
  **Matched** = same first and last name in the unit; anything looser is **Check**.
- **Which file is which:** one attachment = the Verified Application. Several: first by the **name Council's attachment
  came with** ("Project Report …", "Rank Application …"; 0.88.0), else each is OCR'd (only files up to 2 MB: Drive can't
  convert larger ones, which are left for a member to name with **✓ Council email checked**; Drive converts a copy to a
  Google Doc, read, deleted; the **Drive advanced service v3**) and recognised by its first page: Eagle Scout Rank
  Application, project workbook, statement of ambitions, letter of recommendation. Exactly one application = the
  Verified one; anything not recognised (or two applications) is **to identify**. Small images (signature logos) are skipped.
- **Files, at the top of the Scout's folder:** `<Name>-<Unit>_EagleApplication-Verified.pdf` (the only one with
  "verified" in its name, so the EBoR paperwork page picks it), `_Council-Workbook`, `_Council-Statement`,
  `_Council-Reference`, `_Council-Doc-01…` (not recognised), plus `_Council-ReadyForEBoR-Email.pdf` (what Council wrote).
- **Archive/:** when a Verified Application was identified, the application as submitted (`-Application_RankApplication`)
  and any earlier `_EagleApplication-Verified`; always an earlier file with the same name as a new one.
- **Promotion:** only a Matched Scout in Application Submitted (or Proposal Approved) moves to **Application Verified**,
  through the "Application verified…" row action as "Council" (date = the email's; the EBoR next-steps email is drafted
  into the Outbox). Matched and already at/after Application Verified: nothing moves. A close match in an earlier stage is
  **Stage?**; **Check** never moves.
- **No match:** files + email PDF go to the intake folder → `Council verified (no match)/<date> <name> (<unit>)`.
- **Council Verified tab:** one row per email (Received, Subject, name/unit on the email, Match, Scout, How, Files,
  **To identify**, Folder, Email link, **Checked**, Stage). Anything not Matched, or with files to identify, is in the
  digest's Awaiting action ("Council emails to check") and shows a red **Council** tag on the dashboard row until a
  member ticks **Checked** (to identify a file: rename it in the folder, then tick Checked).
- **Once per email:** the same Gmail labels as Formsite (`Eagle Tracker/Filed`, `…/No match`, `…/Error`).
- **Off until** Settings `councilVerifiedFrom` = a date (YYYY-MM-DD).

### Emails with attachments

Sent from the Outbox **with** the files (signed Proposal, EBoR scans, photos; about 18 MB of files per email: Gmail's 25 MB counts the base64-encoded size), Cc the committee;
**Reply to: Me only** starts ticked, so Council's "please rescan" reaches the member who sends it. Download / Copy formatted / I
sent it remain for sending by hand.

**Google Groups' 8 MB (2026-11-04):** the committee group (`committee-group@googlegroups.com`, a free Google
Group) rejects messages over 8 MB, counted encoded (files + about a third): the group's copy bounces, everyone else
gets it. The Outbox shows each file's size and the total, and warns when a Google Group (the committee group or any
`@googlegroups.com` address) is in To / Cc and the email is near (80%) or over 8 MB, updating as To / Cc are edited
(`Outbox.groupSize`; same rule in `web/js/outbox.js`). Since 2026-11-20 (0.89.0) Send no longer asks "Send anyway?":
the warning is enough, and only the group's copy bounces. In practice: under ~6 MB of files when the group is copied.

**Adding files to any waiting email** (the committee chair, 2026-11-02; e.g. a denial letter from the Council Advancement Chair):
**📎 Attach a file** on the email (PDF, DOCX, PPTX, JPG, PNG, HEIC; up to `maxUploadMB` per file, about 18 MB of files per email).
The file is stored in the Scout's folder → `Email attachments` (no Scout or no folder yet: intake folder → `Outbox attachments`)
and listed on the email; the Scout's log gets "attached <file>". **✕** takes a file off the email (the Drive file stays).
Only emails waiting in the Outbox (Unschedule a scheduled one first). Actions `outboxAttach`, `outboxDetach`.

### Shrink PDFs (`web/js/pdfShrinkPlan.js`, `pdfShrink.js`, `lib/shrinkFiles.js`, `shrinkActions.js`; Jim W., 2026-11-30)

A Scout's Proposal or workbook with full-size phone photos stored uncompressed can be far over the upload limit (one
was 96 MB). Shrinking resamples **only photo-like images** (8-bit gray or RGB) drawn at more than about 230 dpi, to
**200 dpi at the size they are drawn**, as JPEG (quality 0.8), in the same PDF object, so every page shows them at the
same place and size; a new image is kept only when it is at most 80% of the old bytes. **Never touched:** images with
transparency or used as a mask (signatures, stamps, logos), 1-bit and fax / JBIG2 scans, indexed, spot or CMYK colour,
`/Decode` arrays, images under 200 KB, images not drawn by a page (annotation appearances); text, form fields and
vector drawings stay as they are. BSA workbooks are decrypted first, as in the Sign Workshop. Three ways in:
- **At upload** (`web/js/files.js`): a PDF over `maxUploadMB` chosen on the submit or update page is shrunk in the
  Scout's browser and the smaller copy is what goes up.
- **Dashboard → Scout detail → Shrink PDFs…** (committee members): lists the PDFs at the top of the Scout's folder and in
  `Archive/`, Drive shortcuts to PDFs included (a member often drops a shortcut to the Scout's own copy); files over
  5 MB are marked as worth shrinking. The browser downloads the file in 8 MB chunks, shrinks it and sends it back; it is
  filed beside the original as `<name>-compressed.pdf` (replacing an older smaller copy of that name; at most 30 MB)
  and logged. The original is not changed. Actions `shrinkList`, `shrinkChunk`, `shrinkSave`.
- **`tools/shrink_pdf.py`** on a computer (Python with pikepdf and Pillow) for a file too big for the browser: the same
  rules; writes `<name>-compressed.pdf` and never overwrites the original.

### Folder placement (`folderPlace.js`, `EagleDone.placeFor`)

Scouts folder children: **202x** (active), **the EBoR year** (`2026`, … created when missing; moved again if the board
moves to another year) once an EBoR date is set, **Exceptions** (Settings `exceptionsFolder`) for Eagle Not Awarded /
Proposal Not Approved; EBoR Paused stays until booked again; EBoR Booked without a date stays. Year folders hold
Eagles (or Scouts about to be). Runs on every `Records.move` and on EBoR Date changes; only linked folders
(`_folder_id`) move; each move is logged. **Admin → Folders: place by stage…** reports every Scout, then applies.

### Preferred Name (2026-11-04)

Optional tracking column **Preferred Name** (`preferred_name`; Setup / repair adds it after the email columns): the
name a Scout goes by when it differs from the legal name (Theodore Sample → "Teddy"). A `;`-list: the **first** entry is
what he is called, every entry helps matching. The legal name stays the Scout's name (paperwork, certificate, folder
and file names).
- **Set by:** the Scout (intake form "Preferred name", optional; their own page) or a committee member (Scout detail).
- **Greetings:** `{firstName}` / `{firstNames}` use it (`EagleDone.firstName(name, preferred)`).
- **Shown as** `Theodore Sample ("Teddy")` on the dashboard, in the Scout detail window and in the digest (changes,
  awaiting action, next 7 days; the changes list uses the Scout's current Preferred Name) (`EagleDone.display`).
- **Matching:** names typed on the schedule sheet (`Booking.matchScout`; a one-word entry gets the last name) and
  Council Formsite applications (`CouncilApp.matchRecord`: a form filled as "Teddy Sample" is a close match).

### Scout detail window (`lib/scoutDetail.js`, `scoutDetailActions.js`)

Click a Scout's name on the dashboard. Header: name (unit), stage, **📁 Folder**, and the latest log line, which opens
the log panel. Three tabs: **Scout Info**, **Proposal**, **Eagle / EBoR**. A column's tab comes from
its **group heading** on the tracking tab (the row above the hidden machine row; merged headings carry right), so a
column added to the sheet shows up without a code change (unknown groups → Scout Info; `_` columns, Action and
Notes hidden).
- Read-only until **✎ Edit**: then any field can be changed (formula columns such as Age never); Save shows the list
  of changes to confirm; every change is logged `Label: "old" → "new"`. A new name keeps the cell's link to the
  folder; a new name or unit renames the folder and the log (`<Name> - <Unit>`) and the tool's own files in it and its
  subfolders (`<Name>-<Unit>_…`, `<Name>-<Unit>-Application_…`; `ScoutFiles.renamePlan`; other files keep their names).
  The same happens when the Name or Unit is typed straight into the tracking sheet (edit trigger; logged "[sheet] Name
  changed …"), and a row with no folder link finds its folder by its uploads or old name (`renameForChange_`). Emails are checked; dates/times
  use date pickers.
- **Advanced: move to another stage…** (collapsed, bottom of Scout Info): any stage, reason required, confirmed,
  logged; **no emails, no invitations** (corrections only; normal steps are the row's Action menu).

### Dashboard row actions (`lib/stageActions.js`, `rowActions.js`)

Each dashboard row has an **Action** dropdown (⋯) with the actions allowed for its stage, from one table:

| Action | Offered in | Records | Moves to | Email |
|---|---|---|---|---|
| Complete: invite to book a Pre-Review Call | Proposal Received, Proposal Incomplete | | Intake Review: To Book | "Book: Pre-Review Call" (online: like the sheet's Action, template Mode decides) |
| Incomplete: ask for changes… | Proposal Received, Proposal Incomplete | | Proposal Incomplete (stays) | "Proposal incomplete" with the note, Outbox draft |
| Resend booking link · Book (schedule page) | Intake Review: To Book | | | "Book: Pre-Review Call" |
| Ready for in-person review | Intake Review: Booked, Revisions Requested for Review | | In-Person Review: To Book | "Book: Proposal Review" (not online yet: Outbox draft with `{scheduleLink}` = Settings `reviewSignupUrl`, else `eborSignupUrl`) |
| Changes needed before review… | Intake Review: Booked, Revisions Requested for Review | | Revisions Requested for Review | "Revisions before review" with the note, Outbox draft |
| Resend booking info · Book (schedule page) | In-Person Review: To Book | | | "Book: Proposal Review" |
| Not approved… | Proposal Received … Revisions Requested for Review | | Proposal Not Approved | "Proposal not approved" with the note, Outbox draft |
| Record review outcome… | In-Person Review: Booked, Proposal Revisions Requested | (opens `/committee/review?r=<id>`) | | |
| Application submitted… | Proposal Approved | Application Submitted date | Application Submitted | "3.1.a Application submitted: acknowledgement" (Outbox draft) |
| Application verified… | Application Submitted, Proposal Approved | Application Verified = date of Council's email (+ Submitted, if empty) | Application Verified | **"Book: Eagle Board of Review"** tab to Scout, parent and the unit's contacts (Key 3 Unit Leader + Committee Chair + Unit Contacts), Cc the group, Outbox draft; **"Emailed to set up EBoR" is filled when it is sent** (Outbox Send / I sent it) |
| Book an EBoR (schedule)… | Application Verified, EBoR Paused | (opens the schedule page: create-and-book) | | |
| Schedule a follow-up / consult… | **Every stage except Eagle Earned** (side sections and Closed too) | (opens the schedule page's new-session dialog: `/committee/schedule?r=<id>&new=Followup`; see Committee schedule page) | | none from here; the booking sends its own (see Follow-Up / Consult) |
| Resend EBoR next-steps email | Application Verified | | | "Book: Eagle Board of Review" again (Outbox draft; fills Emailed to set up EBoR when sent) |
| **Eagle earned…** (one step) | EBoR Booked | EBoR Date = the board's date (default the row's EBoR date), cell painted green (Settings `eborDoneColor`) | Eagle Earned | Uploads: the signed application (PDF scan, optional) → `<Name>-<Unit>_EagleApplication-Signed.pdf` in the folder; photos → `EBoR Photos/<Name>-<Unit>_EBoR-<yyyymmdd>-NN.jpg`. Drafts **"Council: Eagle paperwork"** (to `councilEaglesEmail`, Cc group + unit contacts, the signed application attached; fills "signed paperwork sent" when sent) and **"New Eagle Scout"** (Scout, family, unit contacts, the board: district reps + Unit Board Members from the last EBoR slot, others to invite; Cc group; photos attached) |
| Send signed paperwork to Council… | Eagle Earned | | | The signed application required; "Council: Eagle paperwork" as above |
| Send congratulations… | Eagle Earned, **only while the EBoR date is at most `congratsDays` (Settings, default 30) ago**; older Eagles get no Action menu | | | Optional photos → `EBoR Photos/` (numbering continues); "New Eagle Scout" only (same recipients as above; unit Eagle numbers from the hidden `_eagle_no` set at Eagle earned). Can be sent again. No row move, no Council email |
| Council received the paperwork | Eagle Earned, **only rows waiting on Council** | SVMBC Received = `*` (Settings `svmbcReceivedMark`, the sheet's mark) | | none |
| EBoR paused… | EBoR Booked | EBoR Date | EBoR Paused | "EBoR paused" with what must be completed (Outbox draft) |
| Eagle not awarded… | EBoR Booked | EBoR Date | Eagle Not Awarded | "Eagle not awarded" with the stated reasons (Outbox draft) |
| Eagle not awarded (no reconvening)… | EBoR Paused | (EBoR Date unchanged) | Eagle Not Awarded | "Eagle not awarded" with the stated reasons (Outbox draft) |
| **Close record…** | EBoR Paused, Eagle Not Awarded, Beyond Age, Proposal Not Approved, Pending Close | Reason (required: Withdrew, Aged out (no extension), Extension denied, Moved out of district, Duplicate or error, Other + text), date (default today, not future), optional note → hidden `_closed`; clears "new files" | Closed | none (Email… still works). Log line "Closed: <reason> (<note>)". The folder moves to `<Scouts folder>/Archive/Closed` (`closedFolder`, created when missing; logged); Reopen moves it back to the stage's folder. Setup / repair files the folders of records closed before 2026-12-21 |
| **Reopen…** | Closed | Reason (required, logged); `_closed` cleared | where it came from (`_closed`), or a stage you pick | none |
| Keep open | Proposal Not Approved, EBoR Paused, **only rows with a "Close?" tag** | `_close_snooze` = today + `closeSnoozeDays`; logged | | none |
| Clear "Close?"… | every open stage, **only rows still marked "Close?"** by the retired Mark "Close?"… (Move to Pending Close… replaced it on 2026-12-21; Setup / repair moves marked rows in) | `_close_flag` cleared; optional note logged (with what it said). Close record… and Reopen… clear it too | | none |
| **Move to Pending Close…** | every open stage (not Eagle Earned, Pending Close or Closed) | Why (required; a "Close?" reason fills it in) → hidden `_pending_close` with the stage it came from; a "Close?" mark is folded in; logged. For records we expect to close without official word yet, so nobody reviews them in their working tab. The Scout's page shows "Under committee review" | Pending Close (Exceptions tab) | none. The folder does not move. Close record… from here remembers the stage before Pending Close, so Reopen goes back there |
| **Not closing after all…** | Pending Close | Reason (required, logged); `_pending_close` cleared | where it came from, or a stage you pick | none |
| ✓ Checked: nothing to do | any proposal/EBoR stage, **only rows with new files** | | | none (stops the new-files clock) |
| ✓ Council email checked | **only rows with a red Formsite / Council tag** | Ticks **Checked** on this Scout's Council Applications / Council Verified rows; one log line. Files Council sent that the tool couldn't identify (`…_Council-Doc-NN`) are shown first (thumbnail, Open) to be named: project workbook, report pages, signature pages, merit badge record, statement, reference → `…_Council-<Type>.<ext>` (`CouncilVerified.IDENTIFY_TYPES`; Jim W., 2026-11-19, 0.86.0 to 0.87.0) | | none |

Any committee member. Dates default to today, editable, never in the future; a changed date or an odd order is a
warning first. The action is logged, moves the row and clears "new files". Columns are found by name
(`application_submitted`, `application_verified`, `emailed_to_set_up_ebor`; Settings `appSubmittedColumn`,
`appVerifiedColumn`, `eborEmailedColumn` override; Self-check shows what was found). `{scheduleLink}` in the email =
Settings → `eborSignupUrl` (today the old EBoR schedule; later the web booking). Outbox rows carry `On sent`
(`{column, label}`) for the "when sent" date.

### Review outcome (`/committee/review`)

Design: Jim W., 2026-10-23. A member picks a Scout (In-Person Review: Booked / Proposal Revisions Requested; held
reviews first) and records **Approved**, **Revisions requested** or **Not approved**.
- **Initials**: pre-filled from the row's Proposal Review Who (else the member's own); `AB, CD` / `AB CD` / `ab&cd` → `AB&CD`.
  Unknown initials are a warning. Who is filled when empty (`AB/CD`).
- **Date**: default today, or the Approved Date already on the row; editable, not in the future. A missing or later
  Proposal Review date is warned about, then set to that date.
- **Approved**: upload the signed PDF → renamed `<Scout_Name>-<Unit>_ESSPP-ApprovedAndSignedBy-AB&CD.pdf`, filed in the
  Scout's folder; every `ESSPP-V<n>` (and an earlier signed copy) moves to `Archive/`. Approved Date filled, row → Proposal
  Approved. No more versions after approval.
- **Revisions requested** → Proposal Revisions Requested; **Not approved** → Proposal Not Approved.
- The **note** goes into the Notes cell and the Life to Eagle Log (and into the Revisions / Not approved email draft).
- The email (template tabs *Proposal approved*, *Revisions requested*, *Proposal not approved*) is **always a draft in the
  Outbox** (Scout + parent, Cc the group); the page opens the Outbox on it. The approval draft carries the signed PDF:
  **Send is off**; the member uses Copy formatted / Open in Gmail, **Download**s the PDF, attaches it, sends from their own
  email and clicks **I sent it**.
- **More signatures to come** (Jim W., 2026-11-08; Approved only): tick it and pick the next signer(s). The copy signed so
  far is filed (`…SignedBy-AB.pdf`), the row moves to Proposal Approved, but there is no email to
  the Scout; their page says *Proposal approved; committee signatures in progress*. The copy goes to the next signer(s)
  with a link back to this page, **now** (from the tool, Reply-To the member) or, unticked, as an Outbox draft. State is
  the **Signatures pending** column (`signing`, added on first use): `Waiting on CD since 2026-11-08; signed AB`.
- **Add a signature**: the Scout is listed here (and the dashboard shows an amber **Signing: CD** tag on Underway). The next
  signer uploads their signed copy → `…SignedBy-AB&CD.pdf` (the earlier copy goes to Archive). Last signer: the approval
  email is drafted as above. Otherwise tick More signatures again for a third signer. **Finish with the signatures we
  have** drafts the approval email with the copy on file. The digest lists signatures waiting `signingNudgeDays` (3).

### Eagle earned page (`/committee/eagle`, `lib/eagleBoards.js`, `eagleEarnedActions.js`; Jim W., 2026-11-17)

"Eagle earned…" made for a phone at the board. On narrow screens (≤ 700 px) the dashboard action opens this page
instead of the dialog; the dashboard's **🦅 Today's boards** button (shown when an EBoR Booked row's board is yesterday
or today) opens it on any screen. The same save path as the dialog (`rowAction` / `uploadRowFile` / `rowFinish`).

- **The member's own boards first:** EBoR slots from yesterday through today whose reps include the member's initials.
  One board: it opens straight away; several: pick one. The Scout's name, unit, board time and board members are shown
  large, so the right Scout is easy to confirm.
- **A different Scout is never a silent redirect:** picking a Scout whose board the member is not listed on shows a
  warning with **Switch to <own board's Scout>** and **Continue with <picked Scout>**. Continuing is allowed (an Admin,
  a fill-in, two boards of one unit in an evening); the log notes that the member was not listed on that board.
- **Undo for 10 minutes** (`eagleUndo`; the member who saved or an Admin): back to EBoR Booked, EBoR date as it was and
  unpainted, Eagles to Date back where it still shows the number given (`unbumpEagleCounts_`), `_eagle_no` cleared,
  unsent drafts discarded (a sent one is reported). Files already saved in the folder stay. The undo ticket lives in the
  script cache (`eu:<recordId>`).

**Photo of the signed page** (`web/js/pagePhoto.js`; step 2, 2026-11-17): for boards that sign on paper. On the Eagle
earned page, **📷 Photo of the signed page…** takes or picks a photo (a phone's document scanner works best), lets the
member turn it upright and drag the corners in to the edges of the paper, then builds the signed application in the
browser: the Verified Application from the Scout's folder with the Requirement 7 page (found by its text, else page 2;
changeable) replaced by the photo at that page's size, form fields flattened first. It is uploaded as the signed
application (same filing and Council email as a PDF scan). Council accepts a clear photo or scan.

### Phone: My sessions, the Tonight banner, a one-row menu (`lib/mySessions.js`; Jim W., 2026-11-17)

Committee members work at a laptop from the Dashboard and the Schedule. At a board, on a phone, they want only tonight's
session. `MySessions.list` gives the member's **Eagle Boards of Review** and **Proposal Reviews** from yesterday and
today (their initials among the slot's reps; `done` once the Scout has left the booked stage). A review not recorded by
the next day is recorded at a laptop, so the window stays yesterday-today.

- **Dashboard banner:** "🦅 Your EBoR Today 7:00 PM: <Scout> (<unit>) →" for each of today's sessions still waiting for an
  outcome (`committeeHome` → `mine`).
- **Record outcomes:** the Review outcome page lists the member's sessions at the top (`reviewChoices` → `mine`) with a
  link to Today's boards. On a phone (≤ 700 px) with no Scout picked, the one session still waiting opens straight
  away: an EBoR → the Eagle earned page, a Proposal Review → that Scout picked on this page. From the dashboard the
  button links there directly. Several open sessions: pick one.
- **Menu on a phone (≤ 600 px):** Dashboard · Schedule · Outbox · Units on one row. Stats, Admin and Dev are hidden
  (`.cbar-tab.desk`); the pages still work by address, and the tab of the page you're on stays visible.
### EBoR paperwork page (`/committee/ebor-paperwork`, `lib/eborPaperwork.js`, `eborPaperworkActions.js`, `web/js/pdfPaperwork*.js`)

For the Board of Review itself, on one device passed around the room. Pick a Scout at EBoR Booked or Paused (the next
board on the schedule is preselected; the board's date can be changed on the page). One document (the **Advancement
Report**, BSA form 34403, was dropped 2026-11-17: Council no longer uses it):

1. **Verified Eagle Application**, Requirement 7: the file with "verified" in its name in the Scout's folder (newest;
   or pick another, or choose one from the computer). The page finds Requirement 7 by its text (else page 2) and puts the
   board date as one mark, **MM DD YY** with spaces between (drag it onto the form's boxes). The bar above the page edits
   its text (add or remove spaces to line the numbers up) and its font size (**Auto** fits the box, or − / + in half
   points, 7 to 16 pt; forms differ). Two signatures: the board chair and a District Advancement Committee / Council
   representative.

   **A placed signature** is edited in the same bar while it is selected (click it): **Size − / +** for any signature;
   a **typed** signature also keeps its text, script font and colour editable (the picture is re-made). A pen
   signature is redone with "Sign with pen…" and follows the Ink row.

   **Zoom** (here and in the Sign Workshop): − / + / Fit in that bar (in the Workshop, beside the page buttons), or Ctrl / ⌘ + mouse wheel
   (a trackpad pinch). 100% = fit the window, up to 400%; the last zoom is remembered in the browser (`pdfZoom.js`).

Each signer **types their name** (suggestions from the board on the schedule and the committee), ticks whether they are a
District Advancement Committee / Council representative (at least one), and signs **typed or drawn** in a
dialog (ink palette: black, dark blue, blue, purple, dark green, brown, rust, dark red). Signatures live in the page
only; nothing leaves the browser until **Save**. Saving files `<Name>-<Unit>_EagleApplication-Signed.pdf` in the Scout's folder, moves the Verified Application and earlier versions to Archive,
drafts "Council: Eagle paperwork" in the Outbox (the existing path), logs it, and **moves the row to Eagle Earned**
(2026-11-17: EBoR Date = the board's date, painted; Eagles to Date +1, kept in `_eagle_no`).
**Save is refused while any signature box is empty** (a pop-up names the missing signers; use **Save partial…** for anyone
not in the room; the server checks the signers too. Jim W., 2026-11-20, 0.93.0 to 0.94.0, after an unsigned application
reached Council). The congratulations is its own
step: *Send congratulations…* on the dashboard (from a phone with the photos at the event, or later). *Eagle earned…* on a row
whose paperwork already went to Council asks for photos only and drafts the congratulations only. Actions: `eborPaperworkChoices`, `Scout`, `Start`, `Upload`, `Finish`, `DemoReset`.

**Demo Scout** (first entry in the Scout list, "Demo Scout (test: no email to Council)"): for showing the committee the page.
Fictional Teddy Sample of T999, board date = today, name suggestions = the committee. Files live in
`<Scouts folder>/<year>/Demo Scout - T999 (test)/`; if that folder has no "verified" PDF, the blank Eagle Application from the
Form Templates folder (name has "Eagle Application", not "Verified") is copied in as `Verified Eagle Application (demo).pdf`. Save
works as for a real Scout (the `-Signed.pdf` file, earlier versions to Archive) but there is **no tracking-row lookup, no Scout
log and no Council email**: instead a **[DEMO]** draft with the file attached waits in the Outbox, To the member who ran it only
(no Cc), and the Activity tab gets "EBoR paperwork demo run by <initials>". **Reset demo** (link under the list) moves the demo
folder's signed files to its Archive. The demo is the fixed key `recordId: 'DEMO'`, handled by explicit branches
(`eborDemoActions.js`; `mailFromTemplate_` refuses `demo` messages that are not a one-recipient Outbox draft); `test/eborDemo.test.js` runs the whole
path against a fake Drive and fails on any tracking, Scout-log or Council call.

The Settings keys `advancementReportTemplateId`, `districtName` and `advancementTitle` are no longer read (2026-11-17); rows
left on the Settings tab are harmless.

### Signing outside the room (`lib/signatures.js`, `remoteSigningActions.js`; Jim W., 2026-11-12; design note `ebor-remote-signing-design.md`, kept outside the repo (see docs/handover.md))

The fallback when the board's paperwork can't all be signed in the room (no laptop, no internet). In Dev with the
paperwork page.

1. **Save partial** (paperwork page): the application as it is (dated, any signatures done) goes to the Scout's
   folder as `…_EagleApplication-Partial.pdf` (earlier Partials to Archive; the
   Verified Application stays until Finish). A new **series** starts on the hidden **`_Signatures`** tab: one row per
   signer (who, which boxes, DAC/Council rep or not); the room's signers are rows with Status Signed and no email. An
   earlier unfinished series for the Scout is cancelled.
2. **Send for signatures**: name + email + box(es) per signer (any address can be typed). Each gets template **4.4.a
   Signature request**, To that signer only (mail kind `private`: never Cc the group, whatever the tab says). The email
   links to `/sign`, never a credential. Rows can be fixed (a bad address: the old one loses access at once and the new
   one gets the email), resent (restarts the clock) or cancelled. Open for `signatureDays` (14).
3. **The signer**: a pending, unexpired row puts the address **on file** (`Access.whoIs` → sign-in link, not the Start
   link). On `/sign` they see only that Scout's Partial copies, sign their own boxes and save. The save is refused if
   anyone saved those copies since the page loaded (file id + modified time, under the lock), so signers can sign in
   any order. Their copy replaces the Partial (old one to Archive); their rows → Signed; Notes line. Once every box is
   signed (or nobody is left to ask), the member who asked gets **4.4.b Signatures complete**.
4. **Finish**: the Partials become the standard `-Signed.pdf` names, the Verified Application and earlier signed copies
   go to Archive, every row of the series gets **Filed** (pending ones Cancelled), the Council email is drafted as for an
   in-room Finish and the row moves to Eagle Earned. **Every box must be signed: no override** (2026-11-20). When the
   last signer signs, Finish runs by itself for the member who asked (`autoFinish_`), and 4.4.b says the Council email
   is waiting in the Outbox; it does not when no DAC/Council rep signed (the asker Finishes on the page, with a confirm).
   A signer never sends to Council: a committee member sends the Outbox draft. An in-room Finish also closes an open series.
5. **Congratulations wait for Council:** the "New Eagle Scout" email can't be sent, scheduled or marked "I sent it"
   while Signed paperwork sent is empty (`Outbox.congratsHold`; the Outbox shows ⏸ and greys Send). A date typed by
   hand counts.

Pages: the paperwork page has **Save partial…** beside Save, and a **Signatures outside the room** panel (who
signed, who is asked, fix email / Resend / Cancel, Ask for signatures with name → email suggestions from the board and
the committee, Finish). **`/sign`** (`web/sign.html`, `initPaperwork({mode: 'signer'})`) is the same page for one signer:
their boxes only, no Verified picker. (Series started before 2026-11-17 may name Advancement Report boxes: they are
ignored.) A save refused because someone else
saved reloads the newest copies and puts the signer's placed signature back. `/signin` sends a signer-only address
straight to `/sign` and shows "paperwork waiting for your signature" to everyone else who has some.

Actions: `eborPaperworkStart {partial: true}` + `eborPaperworkSavePartial`, `eborSignatureStatus`, `eborSignatureRequest`,
`eborSignatureEdit`, `eborPaperworkFinishPartial`; signer: `signerChoices`, `signerDocs`, `signerFetch`, `signerStart`,
`signerUpload`, `signerFinish`. `test/remoteSigning.test.js` runs the whole path against a fake Drive.

**A box signed outside the app** (2026-12-20; any series): for a signer who can't use the email link, the panel has
**Download the partly signed copy** (the member emails it from their own account; the signer signs it in a PDF app and
emails it back) and **Check and save the signed copy…** (the box, the signer's name, DAC/Council rep or not, the PDF).
The page refuses a PDF whose page count differs from the Partial and shows it before saving. The upload becomes the
Partial (the old one to Archive), a Signed row is added with Note "signed outside the app; uploaded by <initials>", a
pending request for only that box is cancelled, and when every box is signed Finish runs. Actions `eborOutsideStart`
`{session, recordId, slot, name, rep}` → `eborPaperworkUpload` → `eborOutsideFinish {session, uploadToken}`.

### Re-sign and resend a signed application (`resendActions.js`; Jim W., 2026-12-20)

When the signed application sent to Council is hard to read (printed, signed on paper, rescanned) and Council has not
acknowledged it. **Dev → Re-sign and resend a signed application** opens `/committee/ebor-paperwork?replace=1`
(`initPaperwork({mode: 'replace'})`; the existing paperwork actions take `replace: true`). Step 2, after a trial: a row
action on the dashboard's Eagles tab for the same Scouts (`ifCouncil`).

- **Scouts:** Eagle Earned rows with SVMBC Received empty (`EborPaperwork.replaceChoices`), latest board first, and the
  Demo Scout.
- **Source:** only the original Verified Application, at the top of the folder or in its Archive (after an in-app signing
  it is in Archive): `EborPaperwork.verifiedAnywhere` never offers a `-Signed`, `-Partial` or `-replaced-` copy, and "Choose
  from computer" is hidden. `fetchScoutFile {inArchive: true}` reads the folder's own Archive. Optional **Why** (into the
  email and the log).
- **Signing:** both on one device (**Save**), or separately (**Save partial**: a series whose Request ID starts **`RR-`**,
  `Signatures.isReplacement`; `/sign` accepts it for an Eagle Earned row and the request email asks for "a clean
  replacement copy"; the Why is kept in the Note of the room's rows), or a box signed outside the app (above).
- **Filing** (`fileReplacement_`, `EborPaperwork.replacePlan`): the new copy takes the standard `…_EagleApplication-Signed.pdf`;
  the earlier one goes to Archive renamed **`…_EagleApplication-Signed-replaced-YYYYMMDD.pdf`**; the Verified Application to
  Archive if it was at the top. Template **5.1.c Council: Eagle paperwork (replacement)** is drafted in the Outbox: To
  `councilEaglesEmail`, **Cc the committee group only** (never the unit), no "Signed paperwork sent" update. When the last
  box is signed by link or upload it is drafted automatically and the asker is told.
- **The row does not move:** no Eagles to Date change, no EBoR date repaint; it stays on the "not yet acknowledged" list
  until "Council received the paperwork". Notes / Life to Eagle Log line (`EborPaperwork.replaceLogLine`).
- `test/resend.test.js` runs it against a fake Drive (one sitting, separately, uploaded, and an ordinary series untouched).

### Signing with a pen tablet or touchscreen (`web/js/pdfStrokes.js`, `pdfDraw.js`, `pdfSignPad.js`; Task 13)

**✍ Sign with pen…** (in the Sign Workshop's signature section and on each signer slot of the EBoR paperwork page) opens a
nearly full-screen pad: a screenless USB pen tablet maps to the whole screen, so a big area lines up with the tablet; a
phone or tablet gets the whole screen too. It has a baseline, **Undo** (last stroke), **Clear**, **Cancel**, **Done**, an
ink palette, and Esc cancels. The page does not scroll or select text while it is open, one pointer draws at a time and a
resting palm or a second finger is ignored. **Done** crops to the ink: in the Workshop it becomes the current signature
(Draw) and **✍ Signature** drops it; on the paperwork page it fills that signer's slot.
- **Pressure:** a pen's pressure thickens and thins the line; a mouse or finger (which report no pressure, or a fixed 0.5)
  draws a constant width. For pressure on a pen tablet **enable Windows Ink in the tablet's driver** (XP-Pen: "Use Windows
  Ink" in the driver's settings; without it the browser sees the tablet as a mouse and the line is constant).
- **Strokes are data:** points `{x, y, p, t}` normalised to the pad width, drawn as smoothed curves. The picture is rendered
  from the strokes for the ink colour and for the size it is placed at (3x the box in points, between 600 and 3000 px), so
  changing the colour or resizing a placed signature re-draws it sharply, and the PDF gets the high-resolution picture. A
  typed or uploaded signature keeps its own picture.
- **Remember my signature** keeps a pen signature as strokes (JSON, thinned to fit about 50 KB) instead of a PNG.

### Review page: the Scout's files and the Sign Workshop (`web/js/pdfPlan.js`, `pdfEngine.js`, `pdfWorkshop.js`)

**Files in the Scout's folder** (2026-11-09; `scoutReviewFiles`, `fetchScoutFile` in `reviewActions.js`): picking a
Scout lists the top-level files of their folder with a role badge (Signed copy, Proposal V<n>, Signatures, Photo,
Slides, other; `planFolderFiles`), newest Proposal first; while signatures are in progress the latest signed copy is the
primary file. **Open** shows a file in a new tab (up to `maxUploadMB`, 20 MB: larger ones open in Drive).

**Sign Workshop** (**Sign in browser…** on a PDF in that list, or on a PDF chosen from the computer): the member signs
the Proposal without leaving the page; nothing leaves the browser until **Save**, which uploads the result through the
normal Approved path above.
- **Placing the marks** (v2, 2026-11-11): the preview is a scrollable view of every page (pages render as they come into
  view); the page numbers above it jump. The Workshop opens scrolled to the **last Proposal Approval page** (2026
  page 11, 2023a Page H; several copies = the last), else the last **scanned page**: an image-only page (no text, no
  form fields) **anywhere in the file**, even after a blank Plan page the Scout left in, that is not itself a Plan /
  Fundraising / Report page. With only a scan found the info line says "Page 10 looks like a scanned signature page",
  and placing on it never asks a confirm. If neither is found a banner says "Couldn't find the Proposal Approval page
  (Page H): scroll to it" and **no page is preselected**; it never falls back to an ordinary Proposal page. Toolbar: **✍
  Signature**, **Printed name**, **Date**, **🔖 Stamp ▾**. Click a button, then click on a page: the mark drops there,
  centered on the click (Esc cancels). On a detected approval page a button without a click drops the workbook's own
  box (signer 2 and later go below signer 1's line); a second press of the same button on that page waits for a click.
  Marks can be dragged, resized from the corner and removed with ✕, on any Proposal page. **Nothing is applied until
  Sign & Attach PDF**; a signature is required, a missing printed name or date only warns.
- **Others signing with you** (Jim W., 2026-11-18): at the in-person Proposal Review the members present sign on this
  one device, so nothing is forwarded. Section 3 → **+ Add a signer**: each signer picks who they are (committee members
  with initials, the slot's members offered first; not you, nor anyone already on the copy), types a signature in a
  script font (a different one from yours by default) or uses **Sign with pen…**, picks ink and size, and places their own
  Signature / Printed name / Date (amber marks). On the approval page signer 2's marks drop in the white space below
  signer 1's line; a third signer places by click. Their marks are drawn as text and images, never into the workbook's
  fields, and **nothing about them is saved** in the browser. After Sign & Attach, **Signed by** becomes you + them
  (`…SignedBy-AB&CD.pdf`, one log line), and Save drafts the approval email to the Scout as usual. A co-signer with
  no signature placed blocks Sign & Attach (place it or Remove the signer). Engine: `cosigners` in
  `applyPlacedItemsAndFlatten`, items carry `signer: n`; checks in `checkCosigners` (`pdfPlan.js`).
- **Guardrail (per page):** a page is locked only if **it** is identified as Project Plan, Fundraising Application or
  Project Report (`canPlaceOnPage`); locked pages are striped and refuse marks, with the reason shown as a toast next to
  the click as well as in the side panel. Any other page takes marks; one that sits after a locked page (and is not an
  approval page or a scan) asks once, naming the page that triggered it ("Page 9 looks like Project Plan Page A (it may
  be a blank template page left in). Place on page 12 anyway?"). **Page H wins:** a page with the "Proposal Page H" footer, or the
  "Council or District Approval" heading with "Candidate's Promise", is an approval page even when it follows Plan
  pages and carries a Candidate's Promise date field (that field alone no longer marks a Plan Reviews page).
- **Stamps:** PNG files (up to 2 MB, transparent background) in one Drive folder named by the Settings key
  the Form Templates folder (`formTemplatesFolderId`, else the older `stampsFolderId`; blank = no Stamp button; Setup adds the key). The button places the last stamp used (its Drive file
  id is remembered in this browser), the arrow lists them with thumbnails. A stamp is placed 1.6 in (115 pt) wide with its aspect kept (any placed image is capped at 40% of the page width,
  resizable afterwards), drawn under the
  signature, name and date so they can sit on its lines; a PNG with no transparency warns that it covers the page under
  it. Actions `stampList` / `stampFetch` (committee only). No stamp images are kept in the repo.
- **Rotated pages** (task 9.2): a page with `/Rotate` 90 / 180 / 270 (typically a scan: a landscape page shown
  upright) is handled in two coordinate systems. Marks are placed and kept in **viewer space** (the page as pdf.js
  shows it); `pdfEngine.js` reads each page's `/Rotate` and crop box and converts to PDF user space (`viewerToUserPoint`
  and friends in `pdfPlan.js`), drawing images and text with pdf-lib `rotate: degrees(rotation)` from the matching
  corner, so they appear upright and exactly where they were placed. Tests check the result against pdf.js's own
  viewport for 0 / 90 / 180 / 270. Flattening is unchanged.
- **Signature:** typed (10 OFL script fonts from Google Fonts, loaded when the Workshop opens), drawn, or an uploaded
  image; typed, drawn and uploaded PNGs are **trimmed** to their ink (plus about 4 px) so the box hugs the signature.
  An image mark (signature or stamp) **keeps its aspect ratio**: dragging the corner scales it proportionally, and the
  image fills its box exactly, in the preview and in the PDF (no centering, no CSS scaling). The **Signature size**
  control (100% = 1.75 in wide) sets the size of the next signature and resizes the selected one (a mark you just
  placed or clicked is selected); printed name and date go into the workbook's own fields for the
  first signer when the marks sit at the workbook's boxes on an approval page whose field has a single widget (else
  drawn as text). "Remember my signature" keeps it in this browser's local storage.
- **Result:** the marks are drawn as images/text, and form fields are flattened **only on the page(s) that received a
  mark**. The checkbox "Also flatten the pages before the signature page" (default off) adds the pages before the first
  marked page. Never on Plan, Fundraising or Report pages (they stay fillable for the Scout). Transparent images show a
  checkerboard on screen only (stamp list, signature preview, placed marks), never in the PDF. The BSA
  workbooks' permissions encryption (empty user password, AES-256) is removed in the browser so pdf-lib can edit them
  (the committee's existing practice also inserts pages and flattens; Jim W. 2026-11-09).
- **Libraries:** pdf-lib 1.17.1 and pdf.js 3.11.174 from jsDelivr, loaded only when the Workshop opens; the exact
  versions are pinned in `package.json` (dev dependencies, used by the tests) and `pdfPlan.js`, and a test keeps them in
  step. Each script is loaded with a Subresource Integrity hash (`web/js/cdnIntegrity.js`; a test checks pdf-lib and
  pdf.js against `node_modules`). Known gap: the pdf.js worker and the Google Fonts stylesheet can't carry SRI.
- **Ink and Draw** (2026-11-11): signatures, typed text and the date use an ink colour (palette of eight, black by default,
  remembered with the signature settings; `INK_COLORS` in `pdfPlan.js`, same palette on the EBoR paperwork page). The Draw
  pad (`pdfDraw.js`) is pointer-event based: `touch-action: none`, one active pointer, a resting palm is ignored while a
  pen is in use (`acceptPadPointer`), smoothed strokes, pressure sets width for pens, **Undo** and Clear; changing the ink
  recolours the drawing.
- **Coming:** page tools (insert supporting pages before the approval page, keep/delete, reorder, merge PDFs and
  photos, save as a new Proposal version). Compression is done: see **Shrink PDFs**.

### Committee schedule page (`/committee/schedule`)

Design note (kept outside the repo).
- Month view (default), week and list (FullCalendar 6). Colour per type; **open = outline, booked = solid**, Blocked grey.
- **Click a day** → new session: type (Pre-Review Call default, Proposal Review, EBoR, Blocked), date, start (7 PM),
  length and location from Settings, **members as checkboxes** (you ticked; occasional helpers under an expander).
  Refused: past times, unknown initials, no location, booking a Scout into a slot with no member. Warned (save
  anyway): **no committee member** (allowed, but not bookable until one signs up), same member twice, overlap with
  a Blocked time, inside the online booking cutoff, a Scout from another unit in a slot reserved for a unit.
- **Optional Scout dropdown = create and book**: Pre-Review Call / Proposal Review list Scouts not yet approved; EBoR
  lists Application Verified / EBoR Booked / EBoR Paused. No cutoff. A Scout already booked for that type is moved
  (old slot reopens).
- **Click an open slot** to change or delete it; **click a booked slot** to add/remove members (the invite follows,
  both ways) or **Cancel booking**. A booked **EBoR** also lists the **Unit Board Members** and the board size;
  **✎ Edit** changes them (same cell the unit page writes; logged; invitation updated).
- **Move a booked session** (Jim W. 2026-10-29): **Change date, time or place…** on a booked slot, or **drag** any
  future session to another day or time (week view: another time). The form opens at the new time; nothing is saved
  until **Save** (Close puts it back). A booked move changes only date, time, place and members (type, Scout and length
  stay); the invite moves and **one** "Moved" email goes out (EBoR: to the Scout and the unit together), instead of
  cancel + rebook. Warned: less than 24 hours away, a member double-booked. Uses the same path as editing the row on
  the schedule sheet (`syncBookedRow_`). `CommitteeSchedule.checkMove`.
- **Online (Google Meet)** tick box on In-Person Reviews and EBoRs (the exception: a Scout who lives too far, a
  follow-up look): the place becomes "Online (Google Meet)" and booking it creates the invitation with a Meet link,
  like a Pre-Review Call (`Booking.isVirtual`: Pre-Review Calls, or any slot whose place starts with "Online"; typing
  that in the schedule sheet's Location works too). Emails and the invitation say online and use the online adult rule.
- **Blocked** entries (meetings, holidays): description + date, time optional (= whole day); never offered to Scouts.
- **Follow-Up / Consult** (Jim W., 2026-11-11; slot type code `Followup`): a meeting a member and a Scout agreed on outside
  the normal steps (a consult on the Proposal, a follow-up after a review, help with the plan or paperwork).
  - **Made by the committee only, for a Scout, after the time is agreed.** It is never open for booking (`Booking.openSlots`
    returns nothing for it unless a committee member is booking a Scout into that very row), so it is not in any open-times
    list, the unit page's open times, an open-times email or `onlineBooking`, and never in "Scouts waiting to book",
    please-book reminders or "staffed before bookable". No unbooked follow-ups: the dialog needs a Scout and a member.
  - **Where:** the dashboard Action **Schedule a follow-up / consult…** (every stage but Eagle Earned) opens
    `/committee/schedule?r=<record id>&new=Followup`: the new-session dialog with type Follow-Up / Consult, that Scout
    chosen, length **30 min** (Settings `followupMinutes`), you ticked as the member, date and time empty. It is also a
    type in the page's own **New session** dialog (then pick a Scout; "several times at once" is not offered).
  - **Online (Google Meet) by default**; untick the box and a place is required (Settings `defaultLocation` is offered).
  - **Booking it** writes the schedule row, the Calendar invitation (Scout, parent, members; Meet link when online), a log
    line ("Follow-up / consult booked Thu 11/12 5:00 PM with MA") and Activity, and queues the "Booked: Follow-Up / Consult"
    email (6.2.d). It **does not move the tracking row and fills no tracking Date/Who column**. A Scout may have several;
    creating one never releases another.
  - **Move, add or remove members, cancel:** the same paths as other booked sessions (this page, the schedule sheet).
    Moves send "Moved: Follow-Up / Consult" (6.2.e); cancelling sends "Cancelled: …" (6.2.f) and **removes the schedule
    row** (it is never left open).
  - **Seen by:** the Scout on their own page ("Your follow-up / consult": time, members, place or Meet link; the Scout cannot
    change or cancel it), the Scout's unit on the unit calendar (like the Scout's other sessions, never as an open time),
    the digest's Next 7 days, and the day-before Session briefing (6.2.b). It is **not** counted as a Pre-Review Call,
    Proposal Review or EBoR: not Stats "sessions held", not "Reviews with no outcome yet".
  - Own calendar colour (orange). Rules: `Booking` (`Followup` rules, `isCommitteeOnly`, `upcomingBookings`, `bookingAt`),
    `CommitteeSchedule` (`FOLLOWUP_SECTIONS`, `typeDefaults`, `check`), `StageActions` (`followup`, a page action with
    `pageQuery`). Tests: `test/followup.test.js`.
- **Staffed before bookable** (design note kept outside the repo, Jim W. 2026-10-28): a slot with no committee member
  (a place secured, or the availability pattern to keep) is saved but never offered to Scouts or units
  (`Booking.openSlots` requires a member). Shown with ⚠ and listed in the digest until a member signs up.
- **Reserved** tick box (+ optional **Unit**): the committee holds the time, e.g. a board at a unit's meeting place.
  Never offered to Scouts or units (dashed + striped on the calendar). Assign a Scout later: click it, pick the Scout
  (the unit's Scouts first, ★) → Save = normal booking; the Reserved mark is cleared. Unticking it releases the slot to
  online booking (confirm). Schedule column **Reserved** (`reserved`; TRUE / x / yes) is added by Setup / repair or the
  first reserved slot. Settings `reservedForUnits` (Off; See / Assign later) is not used yet: units see nothing.
- **Several sessions at once** (Jim W. 2026-10-31): on a new session, **＋ Another time, right after** (starts when the
  previous one ends: back-to-back Pre-Review Calls) or **＋ Same time, next day** adds rows with their own date and
  start. Type, length, members (you by default), place, reservation and lead time are the same for all; nobody is
  booked from a batch (the Scout dropdown hides). Up to 20; Blocked one at a time. All or nothing: every time is
  checked like a single session, and against the other new times (`CommitteeSchedule.checkBatch`, `saveSlots`).
  Each booking still gets its own invitation and Meet link (created when a Scout books, not when the slot is made).
- **Lead time per session** (Jim W. 2026-10-31): optional **Lead time, hours** on a session = how close to the start
  Scouts (and units) can still book it online; blank = the type's Settings value (`bookingLeadHours` etc.). For
  short-notice sessions the member staffing them is willing to take (e.g. 2 hours on a weekend morning). Schedule
  column **Lead (h)** (`lead_hours`), added on first use. `Booking.leadOf` / `openSlots` (committee views ignore lead
  times: `{committee}` / `{noLead}`).
- **Open-times email** (Jim W. 2026-10-31): after saving several sessions (and from the **✉ Open times** button for
  any type) a dialog lists the new times Scouts can book now (those inside their lead time are left out and counted;
  optionally the other open times too) and the Scouts ready to book that type (its To Book stage, no booking yet; all
  ticked). **Draft the email** puts ONE email in the Outbox: **To all the ticked Scouts** (a Scout with no email: the
  parent), **Cc their parents/guardians + the committee group**, listing the times; check it, then Send. Jim's call: a
  small group seeing each other in To is fine (some urgency, and one copy for the committee instead of one per Scout).
  Template tabs **1.4.d / 2.2.d / 4.1.i "Open times: …"** (`firstNames`, `type`, `times`, `pageLink`; Review). `lib/openTimes.js`,
  `openTimesActions.js`.
- **Ask what times work…** (Jim W., 2026-11-20, 0.96.0; button in the **✉ Open times** dialog; `actionOpenTimesAsk_` in
  `openTimesActions.js`): *before* opening sessions, ask the Scouts ready to book a type which days and times suit them.
  Pick the type, tick the Scouts, type when ("this weekend"); **one** email (template **1.4.e Ask for times**) To the ticked
  Scouts, Cc their parents/guardians + the committee, drafted into the Outbox with **Reply to: Me only** so the answers come
  to the member. No open times are needed.
- Rows are written to the schedule sheet in date order; each change is logged on the Activity tab ("Schedule").
- **Highlight my sessions** (legend switch, on by default, remembered per browser): a gold ring around every session
  you're on (your initials in its committee members). The border keeps meaning type / reserved / unstaffed.
- **Committee tab → Active** unticked = occasional helper: listed under "Occasional helpers", still invited when on a slot.

### Emails: templates and Outbox

Design note (kept outside the repo); list of every email: **Admin → Templates: rebuild catalog** (below).
- **Classes:** A automatic (a Scout, parent or unit acted), B committee-caused (reviewable), C system (Calendar
  invites/updates, digest, alerts).
- **Template Doc** (Settings → `templatesDocId`, created by Admin → Templates: create Doc): one tab per email
  (`lib/templateCatalog.js`), header `Subject:` / `Mode: Automatic | Review | Off` / `Cc: group | none`, `----`, then
  the body with `{placeholders}`. Sent as HTML (bold, colour, links, lists) plus plain text. A missing or broken tab
  falls back to the built-in wording and alerts the admin. Changes show within ~5 minutes (Self-check reloads).
- **Attach:** an optional `Attach: <Drive file link>` header line (several links or lines allowed; a link pasted onto
  words or a Drive chip works too) makes every email from that tab carry the file: an Outbox draft lists it next to
  any other attachment (📎, can be taken off), a direct send attaches it. Google Docs/Sheets/Slides go as PDF. The
  account that sends email needs view access to the file (e.g. the open shared drive). A folder, a non-Drive link or
  a file it can't open is reported to the admin and by Self-check / the Admin preview; the email goes without it.
  To send a link instead of the file, leave `Attach:` out and put the link in the email text.
- **IDs:** every template has a permanent ID `<phase>.<source state>.<letter>` (phases 0 Sign-in, 1 Intake,
  2 Proposal review, 3 Project underway, 4 EBoR, 5 Eagle, 6 Committee/misc; `lib/templateCatalog.js` META). Tab
  titles start with it (`2.3.a Proposal approved`); the tool finds a tab **by its ID**, so the rest of the title can
  be reworded. Never renumber or reuse an ID. **Admin → Templates: number the tabs** renames old tabs once.
- **Catalog:** **Admin → Templates: rebuild catalog** writes the "Eagle Tracker email catalog" Sheet next to the Doc
  (Settings `templatesCatalogId`), generated from the code + the Doc: ID, email (links to its tab), phase, from →
  to, when sent, To, Cc, Status (from the tab's Mode: Automatic / Review / Off; or Planned / Built in). Only
  "Committee notes" is typed by hand (kept by ID). The Doc gets a "Catalog (map of every email)" tab with the link.
- **Outbox:** an email caused by a committee member whose tab says `Mode: Review` (or a Review outcome email, always)
  waits on the Outbox tab and on `/committee/outbox`: edit and **Send** (from cc-advancement), **Send later**,
  **Open in Gmail** / **Copy formatted** then **I sent it**, or **Discard**. Each outcome goes into the Scout's log. A
  Scout's own actions are never held. **Reply to: ☐ Me only** sends the Scout's reply to the member (e.g. to settle a
  Pre-Review Call time) instead of the committee group (Outbox column `Reply to`; Send later keeps it).
  **Save** keeps the edits (To, Cc, Subject, body, Reply to) with the email still waiting, so another member can check it
  before it goes; the list shows "✎ saved by JW · time" (columns `Edited`, `Edited by`; logged). Save, Send and Send
  later are refused if another member saved after your page loaded it (reload to see their version); switching emails
  with unsaved edits asks first.
  **When an Outbox email goes out** it fills the tracking date it stands for (`On sent`); a "Council: Eagle paperwork"
  email with no `On sent` (a Draft again copy, an older draft) still fills Signed paperwork sent when that cell is empty.
  If the write fails, the sender is told, the Scout's log says so and the admin gets an email (it used to fail silently).
- **EBoR CCAC Reps:** copied from the schedule at booking, and again at the board's outcome (Eagle earned, EBoR paperwork
  Finish, remote signing) when the cell is empty. The column is Settings → `eborWhoColumn`, or found by name
  (`ebor_ccac_reps`, or the older `signed_eagle_application_and.who`), so a setting that names a missing column no longer
  means the initials are never written.
- **✉ Email… (draft again)** on every dashboard row and in the Scout detail window (`lib/emailMenu.js`,
  `emailActions.js`): the emails that fit the Scout's stage (status + page link, Book: …, Booked: … confirmations,
  please book, Proposal incomplete / Revisions / EBoR paused with a note (prefilled from the committee's last request),
  application acknowledgement, EBoR next steps, unit EBoR notice, Unit Board Members missing, EBoR reminders, session briefing),
  each **drafted into the Outbox** with the same code the stage change / booking / hourly run uses (`FORCE_OUTBOX_`).
  Says what's missing (no EBoR on the schedule, unit under review), asks first when the same email is waiting in the
  Outbox or went out in the last 14 days, and logs the draft. For Scouts who reached their stage before the new system.
- **Undo / again:** a **Discarded** email has **Restore to Outbox** (same draft back); a sent one has **Draft again**
  (a copy in the Outbox to edit and send; "On sent" dates are not repeated). Each list item shows the session it is
  about ("Session Tue 10/27 7:00 PM") and when it was drafted.
- **Who gets an email about a Scout:** To the Scout, Cc the parent/guardian (two-deep coverage), plus the committee
  group and, where it applies, unit contacts and the board (`MailPlan.family`; no Scout email = To the parent). The
  parent stays on Cc even when a tab says `Cc: none`. Sign-in and confirmation links go to each address alone.
- All mail is sent as cc-advancement with **Reply-To** the committee group (unless "Me only").
- **Header lines** (`Subject:` / `Mode:` / `Cc:`) may share one paragraph split with Shift+Enter.
- **Preview:** the Admin page lists every catalog email: **Preview** (the Doc's current wording with sample data,
  where the wording came from, Mode, Cc, problems) and **Send me a test** (only to you, `[PREVIEW <id>]`, TEST
  banners top and bottom, no Cc).

### Intake, folders, Scout updates

- **Email first** (2026-10-28): `/intake` without a link asks for the Scout's email (→ `requestLink`). The emailed link
  opens the form (`startIntake` → form token, kept in the tab's sessionStorage for reloads); the **Scout email is the
  proven address** (read-only). Finish = Confirmed at once (no confirmation email) → duplicate check →
  promoted to **Proposal Received** (folder `<scoutsFolderId>/202x/<Name> - <Unit>/`, files
  `<Scout_Name>-<Unit>_<TAG>-V<n>`, receipt listing everything entered), attached to the Scout's own record, or held
  as Possible duplicate. Held on: same Scout email or BSA ID, or (email-first) same **first + last name and unit** with the
  same or no birth date on the record (old-system rows; "Owen Fairbanks" = "Owen Patrick Fairbanks"). A promoted Scout is
  signed in on that browser. `/confirm` stays for submissions made before email-first (Unconfirmed rows).
  Intake Queue Action column: Promote / Mark as spam.
- **Required on a new submission** (Jim W., 2026-11-19, 0.90.0; `Intake.FIELDS` `newRequired`): Scout phone, BSA ID and
  the **Life Board of Review date** (Intake Queue column `Life BOR Date`), on top of name, unit, birth date, Scout email,
  parent/guardian email, project title and beneficiary. Older records are not forced to have them on a Scout Update.
  The Scout also ticks each of the **four Proposal Page H signatures** (Eagle Scout candidate, beneficiary, unit leader,
  unit committee; `Intake.signatures`); the form can't be sent until all four are confirmed.
- **Submission Check** (Jim W., 2026-12-06; `web/js/proposalCheck.js` reads, `lib/proposalCheck.js` decides,
  `submissionCheck.js` files). When a Scout uploads an ESSPP (first-time form or Scout Update), the browser reads the
  PDF with pdf.js (the official workbooks are AESV3-encrypted, which Apps Script can't open) and sends what it found as
  the upload's `check` field (kept in the Uploads Log's **Check** column until used, then replaced by the flag). Nothing
  is shown to the Scout, and a failure never blocks the upload (20 s limit). After filing, the record gets
  **🟢 Ready / 🟡 Check / 🔴 Missing** in the tracking tab's **Submission check** column (added after Unit, also by
  Setup / repair) and as a tag on the dashboard (Proposal Received / Incomplete), the full list goes into the Log, and
  when there is something to tell the Scout (and the row is still in Proposal Received / Incomplete) a
  **"Proposal incomplete"** email with the list waits **Pending in the Outbox**, created by "Submission check". Nothing is
  sent and the stage never changes by itself. Red: the Scout's details, unit, district, council, parent/guardian
  name/email/phone, a blank written section (pages 7–10, hours table, cost estimate, Fundraising Yes/No), a missing
  signature or its date, the beneficiary's "Yes", the old 2023a workbook (resubmit on the 2026 one: a Proposal not
  approved by 12/31/2026 must move to it; 2026-12-29). Yellow: the adults' contact details, a council other than SVMBC or a
  district other than Coyote Creek, a unit number unlike the form's, a broken email, a separate Signatures file, a scan,
  a flattened PDF (the 2026 signature boxes are still read), no check data. Signatures count when
  anything is drawn in the box (pen strokes, Fill & Sign ink, an image, a typed name, a digital signature's appearance),
  but not a frame or background that fills the box. Fields a PDF editor renamed when saving (DocHub gives some fields
  number names and turns ’ into ?) are found by their place on the page (`web/js/workbookLayout2026.js`, 2026-12-29).
  A member's "Add files…" is not checked. Settings `submissionCheck` = FALSE turns the whole check off.
- Folders keep only the latest file of each type at the top; older versions go to `Archive/`.
- **Parent/guardian email (2026-11-08):** required on the first-time form and must differ from the Scout's own address
  (an adult is copied on every email). A row without one of its own (old-system, hand-made) makes the Scout Update page
  ask for it: editable and required there before any update goes in. Self-check counts Scouts in progress without one.
- **Scout Update** (`/update`): files and the editable details (phone, BSA ID, project title, beneficiary, address,
  coach, fundraising). A **"Briefly describe what you changed"** box (500 characters, counter; required when a
  file is sent) goes into the log as `10/26 Scout description of updates: "…"` (one line, on top) and into the
  receipt (`{description}` in 1.5.a). **Anything new on a Proposal Not Approved row** (a file or a changed detail, from the
  Scout's update, the first-time form or a member's Add files…) is a new submission. The row **stays in Proposal Not
  Approved** with new files waiting and a log line, and the committee picks the next step from the row's Action menu:
  **New project: start over** (→ Proposal Received, the full path again; the usual case) or **Treat as revisions**
  (→ Revisions Requested for Review; the exception, when the committee invited changes to the same project; menu order
  Jim W., 2026-12-29). Neither sends an email; the note goes into the log
  (Jim W., 2026-12-05, 0.103.0; `ScoutFiles.newAfterDenial`. From 2026-11-19, 0.85.0, the row went back to Proposal
  Received by itself; before that only a new project title did). Any other move out of the usual path: Scout detail →
  Info → **Advanced: move to another stage…** (reason required, logged, no emails).

### Scout and unit pages (2026-10-24)

- **The committee's request** on the Scout's page: the note from Incomplete / Changes needed / Revisions requested /
  EBoR paused / Not approved (the one that went into the email) is kept in the hidden `_request` column
  (`{s: section, t: text, d: date}`) and shown ("The committee asked for (10/23): …") while the row is in that stage.
- **Change time** (one step, `changeBooking`): books the new time first, then withdraws the old invitation; if the
  new booking fails the old time is taken back. Same rules as cancel (not shadow, 24 h cutoff) and booking (lead
  time, adult 21+). "No open times" now says the committee adds times regularly.
- **Other open times** (Jim W., 2026-11-23, 0.97.0; `Booking.otherTimes`): a booked Scout's page says when other times of
  the same type are open ("2 earlier times are open"), because members often open earlier times and Scouts didn't know
  they could move. **Change time** names both times in its confirm; the old one is released only once the new one is booked.
- **Your unit's Eagle candidates** on the unit page: read-only name, stage, age (amber from 17, red from 17.5),
  approval date; active stages only; never notes. Settings `unitPipeline` FALSE hides it.

### Calendars on the Scout and unit pages (`web/js/calendarView.js`, `lib/unitCalendar.js`)

- **Scout page:** List / Calendar switch on the booking card (booking and Change time); the calendar shows only open
  times of the Scout's own type; clicking one selects it (the radio list stays the source of truth). Choice remembered
  per browser.
- **Unit page:** read-only calendar, default **Your Scouts** (the unit's Scouts' Pre-Review Calls, Proposal Reviews,
  EBoRs and Follow-Ups / Consults, online or the old way; click for type, time, place), switch to **Open times** (types booked online now, no
  names) to advise Scouts. Never other units' Scouts. FullCalendar 6 loaded only when a calendar is shown; month view,
  list view on phones.

### Booking and units

- The Scout's page offers the booking for its stage when that type is online (`onlineBooking`); adult-21+
  confirmation for Pre-Review Calls and Proposal Reviews; cutoffs from Settings.
- On booking: schedule row filled, Calendar invite (Pre-Review: Meet link, guests visible; Review/EBoR: location,
  guests hidden), tracking Date/Who filled, row moved to the Booked section (from the stages before it), log line,
  confirmation email. Cancel reverses it.
- **Members named once booked** (Jim W., 2026-11-19, 0.89.0; `Booking` rules `showWho` / `pickWho`): the Scout's page and
  the booking email name the committee members on every booked session type. While picking a time, only Pre-Review
  Calls show names; Proposal Reviews and EBoRs don't, so nobody picks a time by who is on it. (Until then the Proposal
  Review panel and the EBoR stayed unnamed.)
- **Invite sync** (on schedule edits, hourly, committee page): members added → invited; removed → taken off (Google
  sends a cancellation); moved row → invite moved and the Scout emailed.
- **EBoR:** Booked / Moved / Cancelled is **one email** (4.1.a / b / c, Jim W. 2026-10-29): To the Scout **and** the
  unit contacts (Key 3 Unit Leader + Committee Chair + Unit Contacts tab), Cc parent/guardian + committee
  (`eborMail_`). The unit-only emails 4.1.d–g are retired. The Booked email (4.1.a) asks the unit for Unit Board
  Members. A unit under review gets its own Booked email instead, **4.1.j "Booked: EBoR (unit under
  review)"** (Jim W., 2026-12-12): no board request, and it says the district and council form the board (such a unit
  may not supply Unit Board Members, and `/unit` refuses them). The Moved email
  says what changed (`Booking.changeWords`: "new place", "new date and time", …) and shows only the previous time
  and/or previous place that changed. Units not under
  review enter Unit Board Members on `/unit`; the family can add "others to invite". A board has **3 to 6** members
  (district/council + unit): the unit page, the dashboard tag and the digest warn under 3 and note over 6.
- **Unit requests:** on `/unit`, "Hold a board at your unit" (Scout, date, time, place, note) → Unit Requests tab,
  the Scout's log and a committee email; listed on the Admin page (Done) and in the digest until done.
- **Slot Type codes:** `Intake`, `ESSPPR`, `EBoR`, `Followup` (Follow-Up / Consult: committee-made, never open for booking), `Blocked` (also `CCAC`). Slot keys `SL_yymmdd_XXX` never change.

### New files waiting on the committee (`_pending_since`)

Design note (kept outside the repo). Sections say *where* a Scout is; the hidden `_pending_since` column says *whose
move it is*. It holds the time of the oldest Scout file submission no member has acted on.
- **Raised** whenever files reach a Scout folder (`attachFiles_`: first submission, matched duplicate, Scout Update),
  in any stage, Booked included. Detail-only updates don't raise it. An existing time is kept (oldest wins).
- **Cleared** by a committee decision: Action-column move, Action → **✓ Checked: nothing to do**, a Review outcome.
  Not by the Scout's own booking, a status email or a page view. The clear goes into the log.
- **Shown** as an **amber Action cell** (conditional format `=LEN($<col><row>)>0`, made by Setup / repair; works with
  triggers off), a dashboard tile (count, oldest first), "new files" on the Review page list, and the top of the digest.

### Statistics history and timings (`lib/events.js`, `lib/reviewStats.js`, `lib/perf.js`, `metricsActions.js`; 2026-11-17)

- **`_Events` tab** (hidden; Setup / repair creates it): append-only history beside the tracking tab, which stays the
  record. Rows: `stage` (every `Records.move`: From → To), `review_outcome` (Review page: approved / revisions /
  not_approved, with the ESSPPR slot key and members), `intake_outcome` (dashboard actions after a Pre-Review Call:
  ready / changes / not_approved, with the Intake slot). Record IDs and initials only, never names. A failed write
  (or no tab yet) loses only statistics. A Firestore copy is a later proof of concept, not now.
- **Stats page → Proposal Reviews and Pre-Review Calls**: each Scout counted once by the first Proposal Review on the
  schedule; approved at that review vs later (days: median, avg, min–max), reviews per approval, Pre-Review Call →
  Proposal Review gap, results by who ran the Pre-Review Call (shown as "4 of 6"), Pre-Review Call outcomes by member.
  Outcomes come from `_Events` when recorded (from 2026-11-17), otherwise inferred from the Approved Date.
  Days from Proposal Review to approval, with vs without a Pre-Review Call first, by month of the review (tracking-tab
  review dates exist only from mid-2026, so the numbers are small).
  Sessions per member per type were already on the page (Committee sessions held).
- **`Timings` tab**: every response carries `ms` (server time); the page sends the round trip of its previous request
  as `_perf`; samples collect in the script cache per hour and the hourly trigger writes one row per action: calls,
  server p50/p90/max, round trip p50/p90, and start-up + network p50 (round trip − server). Best-effort sampling.

### Life to Eagle Log, Activity, digest

- One Doc per Scout in their folder, newest line on top; the Notes cell shows the latest line and links to it. Typed
  notes are dated and added automatically.
- **Log panel** (`lib/scoutLog.js`, `scoutLogActions.js`): click a Last note on the dashboard (or in the detail
  window). One-line **Add a note** box on top ("10/27 [JW]" goes in front unless the member typed a date or
  [initials]); below, the whole log, read-only and scrollable, with a **Google Doc ↗** link. **✎ Edit** corrects the
  full text (one line per paragraph, plain text: formatting in the Doc is lost); refused if someone added a line
  since the panel opened. The Doc's version history keeps the old text; the Activity tab records "Corrected the
  Life to Eagle Log".
- Every log line also goes to the **Activity** tab; the **digest** (Settings → `digestHours`, default 6 PM) emails
  the group and writes one **Digest Log** row per slot. It opens with **AWAITING ACTION** (repeated until done, most
  urgent first: new files, Outbox drafts, EBoRs short of members, reviews held with no outcome, held web
  submissions, unit requests, Council overdue, sessions with no committee member (30 days, booked first), reserved
  slots with no Scout (14 days), Scouts waiting to book (one heading each: Pre-Review Call, Proposal Review, EBoR) with days, open times), then **Next 7 days**,
  then everything that changed. Sent when something changed **or** something is waiting.

### Hourly nudges and health check (`lib/nudges.js`, `nudgesActions.js`)

Run by `digestHourly`; each fires once (Script Properties `bm:` / `pb:` / `br:`).
- **4.1.h Unit Board Members missing:** EBoR within 7 days, unit not under review, none entered → Outbox draft to the
  unit contacts.
- **6.2.c Please book:** days in a To Book stage of a type booked online, per type: Settings `pleaseBookDays`
  (default `Intake 7,14; ESSPPR 7,14; EBoR 7`: an EBoR may be held up to 24 months after the requirements are done, so one
  reminder; a type with no days = none) → Outbox draft to the Scout. None from a week after the last mark (the digest lists them).
- **6.2.b Session briefing:** the day before (within 24 h) → sent to the members on the slot (folder and log links); a Follow-Up / Consult too.
- **6.9.e Health check** (once a day, also from `syncInvitesHourly`): a missing trigger or a Digest Log silent for
  2 days → adminEmail.

### Dev page (`/committee/dev`, every committee member)

Experimental pages live here until the committee has tried them, then move to their real home (Jim W., 2026-11-12).
Now: the EBoR paperwork page (with signing outside the room).

### Admin page (`/committee/admin`, every committee member)

Sub-tabs (2026-11-12): **Needs attention** (web submissions, comparisons to review, unit requests; count badge),
**Email** (email the units, drafts for several Scouts, template preview), **Year-end** (the two January archives).
`#attention` / `#email` / `#yearend` / `#settings` in the address bar opens that tab. Admin-role tabs: **Settings**,
**People**, **System** (below).

**Admin role (2026-11-12):** Committee tab column **Role** (blank | Admin | Support; Setup / repair adds the column). The
Settings adminEmail always has Admin too. Admin-only tabs are hidden for others and every Admin-only action checks the
role on the server (`adminMe_`, `Access.isAdmin`).

**Support role** (Jim W., 2026-11-12; design note `ebor-remote-signing-design.md`, kept outside the repo (see docs/handover.md)): someone who supports the install without
being a working member (e.g. the maintainer, if other districts adopt the tool). Admin powers and the committee pages
(test, demo, troubleshoot), but **left out of the working committee**: `committee_()` (staffing, Who, suggestions,
calendar guests, choices, "no committee member" checks) drops Support rows; identity checks (sign-in, committee pages,
Admin, the test-mode allow list, Outbox sender) read `committeeAll_()`. Committee email is the Google Group, so Support
just isn't in the group. Only a Support member can give the Support role or change a Support row (People).

**One identity check** (`lib/access.js`, `whoIs_` in `auth.js`): sign-in only proves an email address; what it may see
is worked out on every request: Scout records, units, Committee row (any role), Admin, Support. `onFile` decides
sign-in link vs Start-your-Proposal link.

**Settings** (Admin role; `lib/settingsView.js`, `adminSettings`, `adminSettingsSave`): every setting grouped (District
details, Scheduling, Reminders and email, Web submissions, Sign-in and security, Test mode, Internal wiring), with a help
line, the default when the value differs, and links for folder / Doc / sheet IDs; keys not in a group show under
"Other"; the stage table (Settings D–G) at the end. A test keeps every default key in exactly one group.
**Editable** (2026-11-12): District details, Scheduling, Reminders and email, Web submissions, Sign-in and security.
Inputs by type, Save per group with a confirm listing old → new; the server rejects a value someone changed since the
page loaded and validates with the tool's own parsers (`Booking.parseOnline`, `Digest.parseHours`,
`Nudges.parseBookDays`), number ranges (`SettingsView` RANGES; minutes 5–600), emails (committeeGroupEmail and
adminEmail can't be blank; digestTo a list) and enums (reservedForUnits, linkBrowserCheck). Text is written with a
leading `'` (so "7:00 PM" or a ZIP stays text); each change is logged on Activity. **Not editable on purpose:** Test mode
(a wrong click sends real email), Internal wiring, and the stage table (renaming a stage renames a tracking-tab section
header): those stay on the sheet.

**People** (Admin role; `lib/people.js`, `adminPeople`, `adminPeopleSave`; 2026-11-12): the Committee tab as a table.
Add a member (Name, Initials 2–4 letters, Email, Active, Role) or edit one (Name, Email, Active, Role). Initials are
fixed once a member exists (schedule rows refer to them); nobody is deleted (untick Active). The Support option shows
only to Support (a Support row is read-only for others). Only those five columns are
written, other columns on the tab are left alone; a new row's Active cell gets a checkbox. Unique email and initials;
an Admin can't remove their own role, deactivate themselves or change their own email; a row changed on the sheet since
the page loaded is refused. Each change is logged on Activity; the committee cache is cleared.

**System** (Admin role; `adminSystem`; 2026-11-12): the sheet's Admin menu items most used after a deploy, run from the
page as the deploying (Council) account with the same account check: Self-check, Setup / repair tabs, Templates: add
missing tabs, Digest: send now, Intake Queue: purge old unconfirmed (lists what it would delete, then asks), Install
sheet triggers. Output shows on the page; every run but
Self-check is logged on Activity. The menu items call the same functions (`selfCheckLines_`, `setupRunText_`,
`ensureTemplateDoc_`, `runDigest_`). Folder and staging tools stay in the sheet menu.

- **Web submissions that need a person** (Intake Queue): never confirmed (link expired), possible duplicates, errors,
  stuck. Attach to an existing Scout (likely matches first), add as a new Scout, resend the confirmation link,
  remove (spam / test). Confirmed first; logged on Activity.
- **Unfinished uploads (2026-11-12):** a submission still Uploading after 2 hours. The card says why: the intake page
  reports the error it showed the Scout (`intakeFailed`, Note "Upload failed …"), else "the page was closed or left".
  **Email family…** drafts 1.1.b "Upload did not finish" into the Outbox (To the Scout, Cc parent + committee; how to
  send again, tips) and notes "Emailed <date> (<initials>)"; the button becomes **Email again…**. **Dismiss** takes it
  off the list (Spam/deleted, partial files to the trash). When the same Scout email later finishes a submission, the
  stuck one becomes **Replaced** ("Replaced by Q-…", fields cleared, partial files trashed) and leaves the list by
  itself (`AdminRules.replacedUploads`, run after each finished intake and when the Admin page loads). An emailed one is
  not purged by "Purge old unconfirmed". The intake page also warns before the page is left while files go up.
- **Attach compares first (2026-11-04):** a table *Field / On the sheet / On the form / Use form* (only fields the form
  filled; same values greyed), a switch per differing field, All / None. Ticked fields go through the Scout detail
  Save (validation, folder rename on a name/unit change, Life to Eagle Log line); no "details differ" email then.
- **Attached; form differs:** submissions attached without that choice (e.g. by the tool, or before 0.51) whose form
  differed show "Compare with the sheet…" for 60 days (`AdminRules.toReview`); the Intake Queue Note gets
  "Reviewed <date> by <who>: took … / kept the sheet", which ends it.
- **Unit requests** with Done.
- **Old-way bookings: send calendar invitations**: retired 2026-11-17 (no shadow bookings left; removed from the Dev page,
  with `lib/shadowInvites.js` and `shadowInviteActions.js`). Shadow rows still on the schedule just have no invitation.
- **Email the units** (`lib/unitBroadcast.js`, `broadcastActions.js`): Packs / Troops / Crews / Ships × Committee
  Chairs / Unit Leaders / Unit Contacts (never Chartered Org Reps; "Exclude" honoured) → unique addresses (expand to
  untick), Reply-To (default the committee group), subject, formatted message. **Send me a test** (only to you), then
  **Send…**: To the committee group, the units in **Bcc**, in emails of up to 48 (Apps Script allows 50 recipients per
  email and 1,500 per day on Workspace; the page shows today's allowance). Logged on Activity.
- **Draft an email for several Scouts:** stage → email → tick Scouts (those with it waiting or sent in the last 14
  days start unticked; ones that can't get it say why) → one Outbox draft per Scout (max 40 per run).
- **Email templates: preview and test** (see Emails).
- **January archive of Closed records** (2026-11-10; `lib/closing.js`, `closingActions.js`): Closed rows **closed in a past year**
  are listed first (a dry run: names, closed date, reason; rows with no closed date, moved to Closed by hand, are never
  archived). **Archive** then, for each: the Scout's folder moves to `<Scouts folder>/Archive/Closed` (Settings
  `closedFolder`, created when missing; logged in the Scout's log), a row goes to the **Closed Archive** tab (Record ID,
  Scout, Unit, Closed, Reason, Note, Closed by, Stage before closing, Proposal approved, EBoR date, Folder link, Archived on,
  and (2026-11-28, for the Projects search) Project, Beneficiary, Project location; **no contact details**), and the row is deleted from the tracking tab (same safe delete as below). A record whose folder
  can't be moved stays put and is reported; the tab and its columns are checked before anything moves; the year's numbers
  (closures by reason too) go to Stats History first. Logged on Activity.
- **Closed records, review:** "Close?" tags and the digest's "Exceptions to review (n)" are suggestions for a person
  (see Settings `closeReviewDays`, `closeSnoozeDays`); the dashboard's Exceptions tab hides Closed behind "Show closed (n)".
- **January archive of Eagles** (`lib/eagleArchive.js`, `eagleArchiveActions.js`): a past year's Eagle Earned rows go to the **top of the
  Eagle Archive tab** (Settings `eagleArchiveTab`) of the tracking spreadsheet, as a new **"<year> Eagles"** section (label row,
  hidden key `S:eagles_<year>`) above the older years; an existing label of that year, with the key or just its text, is reused.
  The page lists the Scouts, the label and the columns first (dry run), then **Archive** applies it. The archive's columns are
  matched to the tracking tab's **by hidden machine name** (row 2; case and spaces ignored), so its order and set can differ: a
  tracking column the archive lacks is added at its right end (group heading, machine name, header and formatting copied; hidden
  columns stay hidden), archive-only columns stay blank. Each column is copied with `Range.copyTo` (values, formats, notes, links
  such as the name's folder link), in runs of contiguous rows, rows in EBoR date order (latest first). Formula cells (Age) arrive
  as their displayed values; the Action column is not copied and the rows carry no dropdowns. Folders stay where they are.
  Then the Record IDs are read back from the archive, the year goes to Stats History, and the rows are deleted from the tracking
  tab by Record ID. Nothing leaves the tracking tab unless every row is on the archive; a failure while writing removes the rows
  it inserted. A Record ID already on the archive is not added again. If the tab doesn't exist yet, the first Archive creates it
  from a copy of the tracking tab's header rows and stops (nothing moves) so you can check it. Logged on Activity.

### Units page (`/committee/units`) and unit contacts on the unit page (`lib/unitDirectory.js`, `unitDirectoryActions.js`, `web/js/unitContacts.js`)

Sub-tabs (2026-11-28): **By unit** (the list and one unit's panel, below) | **Unit Info** | **Key 3** | **Unit Contacts**. The three
sheet tabs show as dense tables, as the sheet displays them (`lib/unitTables.js`: hidden `_` columns, columns without a
header, Key 3's machine-name row and empty rows left out; committee only, `unitTables` call). Click a heading to sort
(`web/js/tableSort.js`: dates with times, times of day, weekdays, numbers, units T41 before T964, then text; empty cells
last; again to reverse; "Back to sheet order"); the filter keeps rows with every word typed. Read-only: a click on a unit
opens it under By unit. The tab picked is remembered per browser; a `?u=` link opens By unit.

Key 3 roles that count as unit contacts: **Unit Leader, Cubmaster, Scoutmaster, (Venturing) Crew Advisor** (and Skipper) → the
unit leader; **Committee Chair**. Chartered Org Rep, assistants and associate advisors are ignored (`Units.key3Role`,
Role then Position; Self-check lists which titles were used and ignored). "Pack 910" = P910, "Crew 967" = C967.
**Unit meetings** (Jim W. 2026-11-01): one record per unit, every field always shown (— when empty), **✎ Edit** → Save
(never added or deleted). On the unit page it is its own card at the top ("Your unit's meetings"); on the Units page it
heads the unit's panel. Fields: day, time, how often, location, address
(links to Google Maps) and meeting notes, from the **Unit Info** tab (`Meeting Day`, `Meeting Time`, `Meeting
Frequency`, `Meeting Location`, `Meeting Address`, `Meeting Notes`). The committee and the unit's own contacts can edit
them (`unitMeetingSave`); a unit with no Unit Info row gets one. Saving writes **Last Updated** / **Updated By**
(initials or email; not shown) and logs to Activity. Read as the sheet displays it and written as plain text, so
"7:00 PM" stays as typed. Columns are added on first save or by Setup / repair, matched without regard to case (a
hand-typed "Last updated" is reused). `Unit Notes` stays committee-only (sheet). `UnitDirectory.meetingFor` etc.
**Eagles to Date** (Jim W. 2026-11-01; `lib/eagleCount.js`, `eagleCountActions.js`): Unit Info column, its own ✎ Edit /
Save under the meetings (`unitEaglesSave`; committee or the unit). Blank = unknown (never guessed), 0 is a count.
**Eagle earned** adds 1 for every unit the Scout is listed in that has a count (Activity: old → new), and the "New
Eagle Scout" email gets `{eagleNumberLine}`: "You are the 110th Eagle Scout of Troop 910!" (several units: each; no count:
the line drops out). Before the board, the number to announce (count + 1, + 1 per earlier pending board of the same
unit; a best guess when two boards are pending: the member corrects the email in the Outbox) shows on the dashboard
(EBoR Booked: 🦅 tag; the Eagle earned dialog), the schedule's EBoR info window and the Session briefing
(`{eagleNumber}`). This calendar year's count is computed from the tracking tab (Eagle Earned, EBoR date this year).
**Import Key 3…** (Units page, Admin role; 2026-11-16): pick Council's export as **.xlsx or CSV**. Columns are found by
heading in any order (`Key3.COLS`: `displayname`, `fullname`, `position`, `email`, `phone`, `address`, `citystate` or
`city` + `state`, `zip` …); only a unit and an email column are required, and the preview names the optional columns the
file lacks. Kept: Unit Leaders and Committee Chairs of troops, crews and ships. Left out: packs, Exploring clubs and posts,
Chartered Org Reps and Council Unit Representatives. **Units missing from the file keep their rows** (an export can leave
units out); a unit that folds is removed by hand on the Key 3 tab. The preview lists added and removed contacts, units
kept and Unit Leader addresses; **Replace the Key 3 tab** writes it (the previous import stays on the hidden `_Key 3
previous` tab). The page reads the .xlsx itself (`web/js/xlsx.js`, no library) and sends only the rows: one export marked
a million blank rows as formatted, a 60 MB worksheet that Apps Script (50 MB blob limit) can't open.

Unit Contacts rows with nothing but a unit (placeholders) are not shown and are deleted by Setup / repair
(`UnitDirectory.blankContactRows`, `removeBlankUnitContacts_`). Unit Contacts **Updated By** (2026-11-01): filled with the
member's initials or the unit contact's email on every add/edit from the web, beside **Updated**; added on first use.
A list of units (under review marked; units without a Unit Leader / Committee Chair email flagged) → the unit's
contacts: **one list** (2026-11-01). **Key 3 rows** (Unit Leader, Committee Chair) first, looking like the others: only the
committee can correct them (never add or delete; the next Key 3 import, about once a year, replaces them: these edits only bridge an
early change of leadership). The Unit Leader row also has an optional **address** (Key 3 columns `Leader Address`, `Leader City`, `Leader State`, `Leader Zip`; found by the machine key if the tab has a machine row, else by header text, case and spaces ignored). It fed the Advancement Report (dropped 2026-11-17), is shown and edited here for the committee only, and the Key 3 import carries it over for the same unit and the same Unit Leader name. Not matched automatically beyond that: a renamed header leaves the column empty. **Unit Contacts rows** below: edit, remove, add (role,
name, email, phone, note; `Exclude` stops a Key 3 address from getting unit emails). The **unit page** has the same
panel for the contact's own units, Key 3 rows read-only; a unit contact can't remove themselves. Rows are checked
against what the page showed before a write; every change goes on the Activity tab ("Unit T964"). The Unit Contacts tab is kept
in unit order (T41 before T964), then role, then name, whenever a contact is added and by Setup / repair tabs.

### Stats page (`/committee/stats`)

The web version of the "Eagle Comparisons" tab. **This year is live** (`lib/stats.js`): Eagles by month (+ average and
running total), annual summary (total, female from the Female column, average / youngest / oldest age at the EBoR,
projects approved), right now (stage counts, open approvals by year), coming up (EBoRs by month, Scouts 17½+ not yet
Eagle), how long things take (approval → Eagle, submitted → verified), Eagles by unit, committee sessions held by
month and member. **Past years** come from the **Stats History** tab (seeded from Eagle Comparisons; edit a number
there and the page shows it; the January archive adds each finished year).
**Closed records** (2026-11-10): a card with this year's closures by reason (live, from the Closed rows on the tracking
tab) and, for past years, the Stats History columns `Closed` and `Closed Reasons` (filled by the January archive).

### Speed

Each request reads each tab once (memos, cleared by writes and the script lock); Settings, Committee, unit contacts,
sessions and templates are cached for ~5 minutes and cleared when someone edits those tabs. The committee page shows
the last schedule it saw at once and refreshes it. Every request logs `timing <action> NNN ms` (Apps Script → Executions).

### Staging playground

**Admin → Anonymize this STAGING sheet** (STAGING/Test Copy files only, test mode on): Scouts → `Scout_n`, emails →
plus-addresses of one test inbox, phones → 408-555-1212, notes scrubbed, Drive links removed (never renames Drive
files), schedule names updated, Activity / Intake Queue / Uploads Log emptied. With `testDeliverToCommittee` TRUE,
committee members can sign in on the staging site; everything else they trigger goes to the test inbox.

### Repair tools

Mock folders (staging), start logs, name new columns, key new slots. (The one-time cutover and cleanup tools of
October–November 2026 were removed on 2026-11-29: Migration, the folder report, schedule check, flag new files, fetch
Formsite links, the Eagle Archive folder matcher and the old-drive copy; the letters-of-reference cleanup followed.) Hand-inserted rows get a Record ID the next time the scripts read the tab. If the triggers are
off, the sheet works by hand as before; an Action value that stays in its cell is the visible sign.

### Workbook survey (TEMPORARY; `surveyActions.js`, `lib/workbookSurvey.js`; Jim W., 2026-11-29)

A one-time survey of the past Scout folders (which file is the Proposal or workbook, the project's generic type and a
short description), done outside the tool. Sheet menu **Admin → Workbook survey:** *export inventory* (CSV files of every
file in the year folders and each folder's record, at the top of the Scouts folder; read-only), *pack files for
analysis* (copies picked files into zip packs, a few minutes at a time, then carries on by itself), *import results*
(writes the survey columns, e.g. `survey_type`, `survey_desc`, on the tracking and Eagle Archive tabs by folder; rebuilds
the "Workbook Survey Renames" tab of proposed renames with check boxes), *apply checked renames* (never renames a name the
tracker made; renames can be restored) and *remove packs*. The Projects tab's type column comes from it. **To be removed**
once the survey is no longer needed: these files, the menu items and their tests, after "Workbook survey: remove packs".

## Not committed

`.clasp*.json`, `.firebaserc`, `~/.clasprc.json` (tokens), any real data (`*.xlsx`, `*.csv`).
