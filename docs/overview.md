# Overview: Coyote Creek Eagle Tracker

A tool for the **Coyote Creek District Advancement Committee** (Silicon Valley Monterey Bay Council) to follow each Life
Scout from the first Eagle Project Proposal through the Eagle Board of Review (EBoR). It runs on the committee's own
Google Sheet and the district's Google Drive. Terms in this document are defined in the [glossary](glossary.md). To
take over maintenance, read the [handover guide](handover.md).

**Status (2026-12-01, API 0.102.0):** live in production at **https://ccac.svmbc.org** since 2026-10-22, running as the
Council account (`cc-advancement@…`) on the real tracking sheet. Proposals come in only through the website, and Scouts
book every session online (Pre-Review Call, Proposal Review, EBoR) since 2026-10-26. The maintainer considers it
feature complete for now (2026-11-30): fixes and small requests only. A staging copy with anonymized Scouts is the
committee's practice site.

The work happened in two parts. **First, parity with the spreadsheet:** everything the committee used to do by hand in
the tracking spreadsheet, the signup sheet and email, done through the app instead, with the rules applied the same
way every time. **Then, work beyond the spreadsheet:** features the spreadsheet alone never offered, or never made easy.
Both are described below.

## Where it started: tracking Scouts in a spreadsheet

Before the tool, the committee tracked every Life Scout in a shared tracking spreadsheet. A row's **section** (its
position under a section heading) was its status, and reviews were scheduled on a separate signup sheet. The work
was manual:

- **One volunteer was the bottleneck.** Proposals arrived by email. One person read each one, saved the attachments
  into the district drive, created and moved rows, typed dates and answered the Scout.
- **Rules lived in people's heads.** Which columns to fill at which stage, what a file should be called, when a Scout
  may book a review: all by habit, so the results varied.
- **Typing errors and drift.** Rows in the wrong section, dates typed several ways (`10/6 - 7:00 - Virtual`),
  duplicate rows, broken formulas, a filtered view hiding an existing row. Finding out who changed what meant digging
  through the sheet's version history.
- **Scheduling was open to the world.** The signup sheet was link-editable by anyone and showed Scout names next to
  adult contact information. Scouts signed up for the wrong kind of slot.
- **History got lost.** Notes lived in one growing spreadsheet cell, updated "not always".
- **Files arrived with inconsistent names** and in several copies.
- **Slow to reach.** Every answer meant opening the right spreadsheet, finding the row and reading across a wide sheet.

The tracking spreadsheet is still the record and still works by hand. The tool works on that same sheet: it does the
filing, emailing, scheduling and checking, and adds web pages for Scouts, units and the committee.

## Part 1: the spreadsheet work, done through the app

The first goal was parity: anything the committee did by hand in the spreadsheet, the signup sheet or email can be
done through the app, the same way every time, and faster than finding the spreadsheet.

| Task | In the spreadsheet era (by hand) | Through the app | What the app keeps consistent |
|---|---|---|---|
| **Receive a Proposal** | Scout emails it; the chair makes a folder, saves the attachments, adds a row, writes back | The Scout submits on the website after proving their email address. The tool makes the folder, files and renames the documents, adds the row at the top of Proposal Received and sends a receipt listing everything entered | Required fields (including phone, BSA ID, Life Board of Review date and a parent address that differs from the Scout's), unit codes (T/C/S + number), the four Proposal signatures confirmed, file types and sizes, standard file names `<Name>-<Unit>_ESSPP-V<n>`, duplicates held for a person |
| **Take updated files** | Another email; another copy in the folder | The Scout's own page: new files become the next version, older versions go to `Archive/`, the Scout says what changed | Versions numbered, one current file per type, "new files" flagged until a member acts |
| **Move a Scout to the next stage** | Cut and paste the row under another heading; type the dates | The row's **Action** dropdown in the sheet, or the dashboard's row actions | Only the moves that make sense for the stage; dates filled in the right columns (never in the future; odd orders warned); every move logged; the matching email drafted |
| **Keep notes** | One cell per Scout, growing | A **Life to Eagle Log** (Google Doc) per Scout, newest line on top, each line dated with the member's initials; the Notes cell shows the latest line | Nothing overwritten; every action and email is logged automatically; an Activity tab across all Scouts |
| **Schedule reviews and boards** | A public signup sheet; Scouts typed their names into slots | Members create sessions on a calendar page; Scouts book on their own page, only the session type their stage allows | Booking cutoffs, an adult 21+ confirmation, no booking of a session with no committee member, Calendar invitations, Date/Who columns copied from the schedule |
| **Send the form letters** | The chair writes or copies each one | Wording kept in one Google Doc the committee edits, one tab per email; emails a member's action causes can wait in an **Outbox** for review | To the Scout, Cc the parent/guardian and the committee every time; sign-in links never copied to the group |
| **File Council's emails** | Save the application and verification emails into the folder; type the dates | Filed by the tool every hour, matched to the Scout, renamed; a confident match moves the row | Graded matching (never a guess between two Scouts); anything unsure is listed for a person |
| **Prepare an EBoR** | Find the Scout's email on one sheet and the board on another; send reminders by hand | Unit contacts are told at booking and enter their board members on the unit page; a reminder is drafted 3 days before | Board size 3 to 6 checked; restricted units can't add board members |
| **After the board** | Scan the signed application, email Council, send congratulations, move the folder to the year | One step ("Eagle earned…"): files the signed application and photos, drafts the Council email and the congratulations, moves the folder to the EBoR year, paints the EBoR date | File names, photo sizes that fit in one email, the Council email can't be skipped silently |
| **Watch ages** | Cell colours | Age on the dashboard (amber from 17.0, red from 17.5); Scouts 17½ and over on the Stats page | Computed the same way everywhere |
| **Year-end and statistics** | Move rows to an archive tab by hand; an "Eagle Comparisons" tab | A January archive with a dry run first; a Stats page (this year live, past years from a history tab) | Nothing leaves the tracking tab unless it landed on the archive |
| **Find a Scout** | Open the sheet, scroll, read across | A dashboard of Scouts by stage, on any device, with a detail window and a link to the folder | One read of the sheet; edits validated and logged |
| **Keep unit contacts** | Look up Council's exports | Council's Key 3 export imported on the Units page, plus contacts the units maintain themselves | One list per unit; who changed a contact is recorded |

**Behind all of these:** rows are found by a hidden Record ID, never by row position, so sorting or inserting rows
can't send an update to the wrong Scout; concurrent edits are serialized with a lock; a hidden machine-readable header
row lets columns be added or moved; *Setup / repair* adds what is missing and never deletes. When a name or unit
changes, the folder, the log and the tool's files are renamed to match.

## Part 2: beyond the spreadsheet

With parity reached, the tool went further. None of this was part of the spreadsheet process, or the spreadsheet made it
impractical.

**For Scouts and families**
- **The Scout's own page:** status, files sent, what the committee asked for, the booking for their stage (list or
  calendar), **Change time** in one step, follow-up meetings, and a note when other times are open.
- **No passwords:** one-time sign-in links sent to the address on file. Parents are copied on every email.
- **Large PDFs shrink in the browser** at upload, so a Proposal full of phone photos still goes through.

**For units**
- **The unit page:** the unit's Eagle candidates (stage, age, approval date), their sessions on a calendar, open times to
  advise Scouts, Unit Board Members, a request to host a board at the unit, the unit's meeting details and its
  Eagles to Date count.

**For the committee: sessions**
- **Pre-Review Call:** a short online call (Google Meet) before the in-person review, a step that didn't exist before.
- **The schedule page:** create several sessions at once, lead time per session, reserved and blocked times,
  Follow-Up / Consult meetings, drag a session to move it (one "Moved" email instead of cancel and rebook), highlight my
  sessions, **Ask what times work…** before opening sessions, and an **open-times email** to every Scout ready to book.

**For the committee: Proposals and boards**
- **Submission Check:** every Proposal the website receives is checked against the Submission Checklist (contact page,
  something written in every section, four dated signatures, the beneficiary's "Yes"): a 🟢 / 🟡 / 🔴 tag on the
  dashboard, the list in the Log, and a "Proposal incomplete" draft waiting in the Outbox. A member decides.
- **Review outcome page and Sign Workshop:** sign the Proposal in the browser (typed, drawn or pen-tablet signature,
  stamps); the other members present sign on the same device; or pass the copy to the next signer ("Signatures
  pending").
- **EBoR night on a phone:** "Today's boards", the Eagle earned page with a 10-minute Undo, the **EBoR paperwork page**
  to sign the Verified Eagle Application, a **photo of the signed page** for boards that sign on paper, and **signing
  outside the room** with a request to each signer. The application can't reach Council unsigned, and the
  congratulations wait until the Council email has gone.
- **Session briefing** the day before, to the members on it, with the Eagle number to announce.

**For the committee: email and follow-up**
- **Outbox:** edit, Save for another member to check, Send, **Send later**, attach files (with size warnings), Restore,
  Draft again. **Email…** re-drafts any stage's email. **Email the units** in Bcc batches; drafts for several Scouts at once.
- **Daily digest:** what is awaiting action, the next 7 days, everything that changed.
- **Hourly nudges:** "please book", missing Unit Board Members, EBoR reminders, Waiting on Council, a health check.
- **Closed records:** "Close?" suggestions (and a hand-set "Close?" with a reason), Close / Reopen, a yearly archive.
- **Council emails:** a red tag until a member marks the Council email checked, naming any file the tool couldn't identify.

**For the committee: insight**
- **Stats page:** this year live, past years, sessions per member, how long each stage takes, and whether Scouts who
  had a Pre-Review Call are approved sooner.
- **Projects tab:** every project (current, past Eagles, closed records) searchable, to spot a project a unit already
  did or one borrowed from another Scout; project type, Lien Doan filter.
- **Shrink PDFs** on a Scout's folder, and the folder kept in the right place by stage automatically.

**For whoever runs it**
- **Admin page:** web submissions that need a person (with a field-by-field compare), unfinished uploads, Settings and
  committee members editable with validation, system tools, template preview and test sends.
- **Roles:** committee member, Admin, Support (maintains the install without being on the working committee).
- **Test mode** that fails safe, a **staging playground** with an anonymizer, Self-check, Setup / repair, and over 800
  automated tests.

## Who uses what

| Who | Where | What |
|---|---|---|
| Scout (parent copied) | Website: submit, sign in, the Scout's page | Submit a Proposal, send updates, book and move sessions, see status and requests |
| Unit contacts (Key 3 and others) | The unit page | See the unit's Scouts and sessions, enter Unit Board Members, ask to host a board, keep contacts and meeting details |
| Committee members | Dashboard, Schedule, Outbox, Review outcome, Units, Stats; the tracking sheet | Everything in Parts 1 and 2 |
| Admin / Support | Admin page; the sheet's **Eagle Tracker** menu (signed in as the Council account) | Settings, people, held submissions, year-end archives, repairs |
| Anyone asked to sign | `/sign` | Sign their own boxes on an EBoR application, nothing else |

## How it is built

```
 Scouts, parents, unit adults,           Committee members
 committee members (web browser)         (Google Sheets, as before)
        │                                       │
        ▼                                       ▼
 Firebase Hosting                      Tracking spreadsheet ──── Apps Script project
 static pages                          (sections = status)        (one project)
 no data, no server ── JSON calls ──►  Schedule sheet               │
                                       District Google Drive ◄──────┤ files, logs, template Doc
                                       Gmail / Google Calendar ◄────┘ emails, invites (Meet)
```

- **One Google Apps Script project**, attached to the tracking spreadsheet, reads and writes the sheets, files
  documents, sends email, creates Calendar invites, runs hourly jobs and adds the **Eagle Tracker** menu. It runs as the
  Council account.
- **Static web pages** on Firebase Hosting: landing, submit, confirm, proposal guide, sign in, the Scout's page, the
  unit page, the signer's page and the committee pages. They hold no data and no credentials.
- **No database, no servers to run, no passwords.** The spreadsheets, the drive and the template Doc remain the record.
- **PDF work happens in the browser** (pdf.js and pdf-lib, loaded only when needed): signing, flattening and shrinking.
  A Proposal never goes to a third-party service; only the result is uploaded.
- The logic that matters is plain JavaScript in `apps-script/src/lib/` and `web/js/pdf*.js`, with **over 800 automated
  tests** that run without Google.

## Data, privacy and safety

Records are about minors, so the design keeps data where it already lives and shows each person the least possible.

**Where data lives**

| Data | Where |
|---|---|
| Scout records, schedule, unit contacts, committee list | The committee's Google Sheets (tabs the tool adds are listed in the README) |
| Proposals and other files, Life to Eagle Logs | The district Google Drive, in each Scout's folder |
| Email wording | A Google Doc, one tab per email |
| Sign-in sessions | A hidden sheet tab, stored only as salted hashes |
| Short-lived tokens, cached settings | Apps Script cache (expire automatically) |
| Web pages | Firebase Hosting: static files only, no Scout data |
| A member's saved signature (optional) | That member's own browser (local storage), never the server |

**Who sees what**

- **Scouts** sign in with a one-time link emailed to their own address on file and see only their own status, file
  names and bookings. Parents are copied on every email. The sign-in page gives the same answer whether or not an
  address is on file.
- **Unit contacts** see only their units' Scouts (name, stage, age, approval date; never notes) and sessions, and
  enter board members. Units under review get the notice without the ability to add board members.
- **Committee members** (on the Committee tab) get the committee pages and the Scout's files. Internal notes are never
  shown to Scouts or units.
- **A signer asked from outside the room** sees only that Scout's application copies, and only while the request is open.

**Safeguards**

- **No passwords.** Sign-in links work once and expire in about an hour; sessions expire after 14 days (30 for
  committee members) and can be signed out.
- **Rate limits and spam guards:** one sign-in request per address per 5 minutes, a cap on intake submissions per hour,
  a bot trap field, file type and size limits.
- **Email first:** the form opens only from a link emailed to the Scout's address, so every submission comes from a
  proven address.
- **Test mode** (on by default, and on if the setting is unreadable): every email and invite goes only to a test
  address, marked `[TEST]`, listing who would have received it.
- **Sign-in links are never copied to the committee's group mailbox.** All mail comes from the Council account with
  replies going to the committee group.
- **Youth protection:** booking a Pre-Review Call or Proposal Review requires confirming that a parent or another adult
  21+ will be present.
- **Concurrent edits** are serialized with a script lock; rows are found by a hidden ID, never by row number.
- **Menu items need the Council account**, so mail and invites never come from a volunteer's personal account.
- **The staging playground** uses fake Scouts (`Scout_1`…) and never touches production files.

**Web app access.** The script's web endpoint is deployed with access *Anyone*, because Scouts and parents don't have
Council accounts. Every request is checked against the sign-in session and role, and only returns or changes what
that page is allowed to.

## If the tool stops

The committee keeps working exactly as before the tool: edit cells, insert rows, drag rows between sections. Nothing is
lost. Switching off the pages returns Scouts to emailing the committee.

## What it needs from Council

1. **The Council account** (`cc-advancement@…`), with 2-Step Verification on. It owns the scripts, the Firebase
   projects, the calendar and the template Doc.
2. **DNS:** `ccac.svmbc.org → cc-eagle-tracker.web.app` (in place since 2026-10-23).

## Decisions and alternatives

Options considered: hardening the sheets only; a Google-only Apps Script web app; a thin Firebase front end with the
sheet as the record (**chosen**); a full Firebase app with its own database; and AppSheet. The chosen option keeps the
spreadsheet as the source of truth, keeps all data in Council's Google Workspace, adds no servers, and stays
maintainable by one volunteer. A real backend (database) is a later option once adoption is proven. Scoutbook remains
the official advancement record; the tracker neither reads nor writes it. More in [history](history.md#decisions-worth-keeping).

## Later

- Classify each new Proposal submission by project type (as the Projects tab's type column does for past projects).
- Sign Workshop page tools: insert supporting pages before the approval page, keep/delete, reorder, merge PDFs and photos.
- Review checklists: a copy of the committee's checklist template in the Scout's folder for each review step.
- Proposal precheck (missing signatures, contact page, approval representative), human in the loop.
- Age alerts for Scouts nearing 18 (on hold); whether EBoR reminders may send automatically (committee to decide).
- Repeating sessions (weekly × N) on the committee page; search on the dashboard's stage tabs.
- A database backend (Firestore as the record, Apps Script kept for Gmail / Drive / Calendar), to be decided with
  timing measurements (the Timings tab collects them).
- Other districts: whether and how the tool could serve them.
