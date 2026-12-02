# History

How the Coyote Creek Eagle Tracker was built, from the first commit on 2026-10-10 to 2026-11-30.

**Why this repository has no history.** The tool was built in a private repository. Its records are about minors, and
the work followed a hard rule: no real people's data in code, tests, docs or commit messages. Despite a conscious and
deliberate effort, a few real names, including from the author's own family, slipped into that repository's commit
history. History can't be cleaned reliably once it exists, so to protect personal information the code was published
as a new repository starting from a single commit. This file records what the earlier log showed: the dates, the
phases and the decisions.

Terms are in the [glossary](glossary.md). What the tool does today is in the [overview](overview.md), and how to take it
over is in the [handover guide](handover.md).

In short: the early sections below are mostly about parity, doing through the app what the committee had done by hand in
its tracking spreadsheet, signup sheet and email. The later sections mostly go beyond what the spreadsheet offered. The
[overview](overview.md) lists both.

## At a glance

| | Private repository (2026-10-10 to 2026-11-10) | This repository (2026-11-10 to 2026-11-30) |
|---|---|---|
| Commits | 205 | 110, plus 22 pull-request merges |
| Days with commits | 29 of 32 | 16 of 21 |
| Busiest day | 2026-10-24, 23 commits | 2026-11-12, 30 commits |
| API version | 0.1.0 to 0.61.0 | 0.61.0 to 0.102.0 |
| Automated tests | about 24 at the first commit, about 430 on 2026-11-10 | about 820 on 2026-11-30 |
| Tracked files | 185 | 256 |

Production: https://ccac.svmbc.org, live since 2026-10-22.

Lines of code on 2026-11-30 (about, by `wc -l` over tracked files):

| Area | Lines |
|---|---|
| Apps Script adapters (`apps-script/src/*.js`) | 11,000 |
| Apps Script pure logic (`apps-script/src/lib/`) | 9,100 |
| Web pages and scripts (`web/`: HTML, CSS, JavaScript) | 14,000 |
| Tests (`test/`) | 9,000 |
| README and docs | 2,100 |

Nearly all rules sit in `lib/`. The adapters are larger because they hold the Google calls (Sheets, Drive, Calendar, Gmail, Docs).

## How it was built

One volunteer developer, Jim W., built it for the Coyote Creek District Advancement Committee. He directed AI coding agents:

- **Claude Code** wrote most of the Apps Script, the web pages and the tests.
- **Gemini (in Antigravity)** worked on the PDF Sign Workshop.
- **A claude.ai Advisor session** reviewed designs and diffs, wrote briefs for the coding agents and kept the docs current.

Working rules that held through the whole period:

- **Tests first for logic.** Rules are pure functions in `apps-script/src/lib/` with vitest tests. Adapters stay thin.
  `npm test` runs before every deploy.
- **Fake data only for development.** Development and staging use fictional Scouts. A staging sheet can be re-anonymized
  from the Admin menu. Test mode cannot be bypassed: every email goes through one send function.
- **Human review of mail.** Emails that a committee action would send can wait in the Outbox until a member reads them.
- **Small steps.** Most commits are one feature or one fix, with the README updated in the same change.
- **Design notes kept outside the repo.** Interview notes, options, state models and the cutover checklist were written
  before and during the build. Decisions that matter are summarized below.

## Timeline

### 1. Design (before 2026-10-10)

The current process was mapped first. The result was a list of what breaks (one person as the bottleneck, an open
signup sheet, lost notes, inconsistent file names) and five candidate designs. The chosen one keeps the committee's
tracking sheet as the record and puts web pages in front of it.

### 2. Proof of concept, 2026-10-10 to 2026-10-13 (API 0.1.0 to about 0.10)

- Scaffold: Apps Script back end, Firebase Hosting front end, test mode, a records layer.
- Hidden `_key` column so rows are found by Record ID, never by row number. Record IDs look like `R-yymmddhhmm-XXX`.
- Emailed sign-in links and sessions.
- Web intake, Intake Queue, confirm, promotion to the tracking sheet. Duplicate handling.
- Scout Update page, Archive versions, unit type picker.
- Booking for Pre-Review Call, Proposal Review and EBoR, with calendar invitations. The Action column, a Notes document.
- `npm run deploy`: push, new version, update the deployment, publish pages.
- First README rewrite, overview and glossary for reviewers (2026-10-13).

### 3. Staging and cutover preparation, 2026-10-16 to 2026-10-20

- Separate dev, staging and production environments. A staging copy of the Council workspace with a test sheet and folders.
- Setup and repair tools that add missing columns and Settings keys.
- Unit contacts imported from a Council export, plus the Proposal guide page and landing page.
- Committee digest email and an Activity tab.
- Phased scheduling: a Settings key says which session types Scouts may book online. Booking cutoffs per type.
- New sections for stages (New Submissions, Eagle Rank Not Awarded, EBoR Paused). Section keys follow stage names.
- Committee actions run as the Council-owned account. The menu requires that account.
- Production tracking sheet migrated on 2026-10-20.
- Process-flow docs for the current implementation.

### 4. Production go-live, 2026-10-21 to 2026-10-23

- Committee demo on 2026-10-21. **Phase 1 live on 2026-10-22**: web submission and Pre-Review Call booking.
- Committee schedule page: month and week calendar, create, edit and delete slots, blocked times, booked sessions with
  two-way invite sync, create-and-book.
- Shadow bookings: session types not yet booked online are recorded without invites, mirroring the old schedule.
- Email templates from a Google Doc, one tab per email. Fallback to built-in wording.
- Outbox page with Outbox, Sent and Discarded tabs.
- Speed work: one read per tab per request, a short cache for Settings and lists. Later fixes never cache a failed read.
- Schedule check against the tracking sheet.
- Committee dashboard, Review outcome page, row actions for every stage. Production domain ccac.svmbc.org.

### 5. All session types online, 2026-10-24 to 2026-10-26 (API 0.25.0 to 0.35.0)

- 2026-10-24 was the busiest day (23 commits). Dashboard tabs by stage, sort and date bands, Scout detail window with
  history, "Eagle earned" in one step (scans, photos, emails to Council and the Scout), a derived "Waiting on Council" flag.
- Permanent email IDs (phase.state.letter) and a generated email catalog.
- EBoR reminders drafted three days ahead. Outbox "Send later".
- Admin page: held submissions, unit requests, the January 1 Eagle archive, email preview with test sends only to the user.
- Stats page: this year live, earlier years from a history tab.
- Scout emails go **To the Scout, Cc the parent or guardian** and the committee. Board size 3 to 6 on the dashboard and digest.
- **2026-10-26: Scouts book every session type online.** Council addresses moved into Settings.
- Outbox restore, "Email..." to draft a stage-appropriate email again, bulk drafts from the Admin page.
- Units page, unit contact editing, Key 3 role matching, "Email the units" in Bcc batches.
- Old-way bookings turned into real calendar invitations from the next day on.

### 6. Email-first intake, 2026-10-27 to 2026-10-31 (API 0.36.0 to 0.42.0)

- Online (Google Meet) option for In-Person Reviews and EBoRs. Life to Eagle Log panel on the dashboard.
- **Email-first intake (0.38.0):** one front door. A Scout enters an email address. If it is on file, a sign-in link is sent.
  If not, a "Start your Proposal" link is sent. Only the Scout's own address signs in. Duplicate submissions with the
  same name and unit are held for the committee. Same-name Scouts with different BSA IDs are not held.
- Reserved slots, and "staffed before bookable": a session with no committee member is not offered (0.37.0).
- EBoR emails go in one message to Scout and unit. Moved sessions say what changed.
- Sign-in hardening: same-browser check, links used up under a lock, a fresh-link button (0.40.0).
  A six-digit code option, off by default (0.41.0).
- Several sessions created at once, lead time per session, an open-times email to Scouts ready to book (0.42.0).

### 7. Committee and unit pages, 2026-11-01 to 2026-11-05 (API 0.43.0 to 0.55.0)

- Unit meetings (day, time, place) on the unit page. One contact list, with only the committee editing Unit Leader and
  Committee Chair. "Updated By" on every edit from the web.
- A Scout in several units (0.44.0). Eagles to Date per unit, with a count that rises when an Eagle is earned (0.45.0).
- Scout emails with no parent address on file Cc the committee group, so an adult is always copied.
- Outbox attachments, up to about 18 MB per email, with a warning near the Google Groups limit.
- Dashboard: Session column, links to the booked session, a "Formsite" tag.
- **Council Eagle applications from Formsite (0.49.0 to 0.50.0):** the hourly job files the uploads into the Scout's
  folder, matches the Scout on a best-effort basis, records it on a Council Applications tab and moves a matched Scout to
  Application Submitted. Filed and no-match emails are archived.
- Admin: compare a web submission with the tracking row field by field and take what the user ticks (0.51.0).
- Renames: a new name or unit also renames the Scout's folder, log and tool files (0.53.0 to 0.54.0).
- Preferred Name, optional, used in greetings and matching (0.55.0).
- One menu bar for views on committee pages.

### 8. Privacy work, 2026-11-07 and 2026-11-10

Records are about minors. Before publishing, real people's data was removed from tests, comments, docs and fixtures.

- 2026-11-07: fictional names and test addresses in tests, comments and docs.
- 2026-11-10: fictional unit numbers and test addresses in code and tests. A local script that held private details was
  removed from tracking and ignored. Docs use fictional unit examples.
- A hard rule in `CLAUDE.md`: no real person's data in this repo, including in commit messages.
- The public repository starts from one clean commit, because the earlier commits cannot be fully cleaned.

### 9. Approval and the Sign Workshop, 2026-11-05 to 2026-11-10 (API 0.56.0 to 0.61.0)

- "Please book" reminders: days per session type in Settings (0.56.0).
- The parent or guardian address is never the Scout's own. The Scout Update page asks for it when it is missing (0.57.0).
- **Multi-signer approval (0.58.0):** approving a Proposal can leave "Signatures pending". The signed copy passes to the next
  signer, and the approval email is drafted after the last one. A Setup step adds the column (0.58.1).
- Review page lists and opens files in the Scout's folder (0.59.0).
- **Sign Workshop:** the committee signs and flattens a Proposal PDF in the browser, with no upload to a third party.
  It decrypts the BSA workbook PDF, places a typed or drawn signature, and flattens form fields.
  Libraries are pinned to exact versions, with known-answer tests for the crypto. Ten script fonts, resize, and a target
  on the last approval page. Later fixes made field flatten safe, parsed hex `/Encrypt` entries, and made the code limits
  match the UI ranges (signature 50 to 140%, text 7 to 16 pt).
- Committee members can add files to a Scout's folder (0.60.0).
- Council applications now fetch files that Formsite links instead of attaching them (0.61.0).
- Staging anonymizer extended to Preferred Name, folders, logs and newer tabs.
- Subresource Integrity on every CDN script; a test checks the two PDF libraries' hashes against the installed packages.
- Docs brought up to 0.61.0.

The public repository starts here (2026-11-10). From then on, most changes came in as pull requests.

### 10. Closed records and the January archives, 2026-11-10 (API 0.62.0 to 0.63.0)

- A **Closed** side section for records that will not come back (withdrew, aged out, extension denied, moved, duplicate),
  with Close record / Reopen row actions and a reason kept on the row.
- **"Close?" suggestions** for rows that look finished (idle, or 18 or older) and "Keep open". A person always decides.
- **January archives:** last year's Eagles to the top of the Eagle Archive tab, and Closed records to a Closed Archive
  tab, both with a dry run first. Closures by reason on the Stats page.

### 11. Signing, the EBoR paperwork and the Admin page, 2026-11-11 to 2026-11-13 (API 0.64.0 to 0.76.1)

- **Sign Workshop v2:** scroll every page, Place buttons, nothing applied until Sign & Attach, stamps from a Drive folder,
  scanned approval pages found anywhere, rotated pages, flatten only the pages that were signed.
- **Signing with a pen:** a full-screen pad for pen tablets and touchscreens, pressure, an ink palette, strokes kept as data.
- **Follow-Up / Consult** sessions: made by the committee for one Scout, never open for booking (0.65.0).
- **EBoR paperwork page** (0.66.0): the board signs the Verified Eagle Application on one device. A Demo Scout to show it
  safely. Experimental pages live on a **Dev** tab until the committee has tried them.
- **Admin page:** sub-tabs, unfinished uploads, an Admin role, editable Settings and People, System tools (0.69.0 to 0.74.0).
- **One identity check** for every request, and a **Support** role for someone who maintains the install without being on
  the working committee (0.75.0).
- **Signing outside the room** (0.76.0): when the board can't all sign at the table, each missing signer gets a request
  and signs only their own boxes on `/sign`.

### 12. Board night and Council's emails, 2026-11-16 to 2026-11-20 (API 0.77.0 to 0.95.0)

- **Import Key 3…** from Council's .xlsx or CSV export on the Units page; units missing from a file are kept (0.77.0).
- **Finishing the EBoR paperwork moves the row to Eagle Earned;** the congratulations became their own step (0.78.0).
  Council stopped using the Advancement Report, so the paperwork is the Verified Application alone (0.80.0).
- **Statistics history** (an `_Events` tab), Proposal Review statistics (do Scouts with a Pre-Review Call get approved
  sooner?) and request timings (0.79.0).
- **On a phone at the board:** the Eagle earned page with the member's own boards first and a 10-minute Undo, a photo of
  the signed page for boards that sign on paper, My sessions, a Tonight banner (0.81.0 to 0.83.0).
- **Council's "Ready for EBOR" emails** filed automatically: the Verified Application named, the submitted one archived,
  the row moved (0.84.0). A dashboard action marks a Council email checked and names files the tool couldn't identify
  (0.86.0 to 0.88.0).
- At an in-person Proposal Review the members present **sign together on one device**.
- A Proposal Not Approved returns to Proposal Received on **any** new submission (0.85.0).
- Scouts see the **names of the committee members** on a booked Proposal Review or EBoR (0.89.0).
- The submission form **requires** phone, BSA ID and the Life Board of Review date, and the Scout confirms the four
  Proposal signatures (0.90.0).
- **Outbox Save** for another member to review before sending; stale edits refused (0.91.0).
- After an unsigned application reached Council: **every box must be signed before Finish, no override**; remote signing
  finishes itself on the last signature; the congratulations wait until the Council email has gone (0.92.0 to 0.95.0).

### 13. Scheduling, units and the Projects search, 2026-11-21 to 2026-11-30 (API 0.96.0 to 0.102.0)

- **Ask what times work…** before opening sessions (0.96.0). A booked Scout sees that other times are open, and Change
  time confirms the swap (0.97.0).
- Dashboard EBoRs tab: the day of the week and the unit's meeting information (0.98.0). **Mark "Close?"** by hand, with a
  reason, on any open stage (0.99.0).
- **Units page** sub-tabs: Unit Info, Key 3 and Unit Contacts as sortable tables (0.100.0).
- **Projects tab** (0.101.0): every project, current and archived, searchable to spot repeats and borrowing; later a
  project type column, a Lien Doan filter and movable columns.
- One-time cleanup tools for the move to the Council drive (matching archive folders, copying from the previous chair's
  shared folders, letters of reference) were used and then **removed** (0.102.0). A temporary workbook survey added
  project types and descriptions to past records.
- **Shrink PDFs:** an oversized PDF shrinks in the browser at upload, a dashboard action makes a smaller copy of a big
  file already in a Scout's folder, and `tools/shrink_pdf.py` does the same on a computer.

## Decisions worth keeping

- **The sheet stays the record.** The committee still works in the tracking sheet. The tool files, emails and schedules
  around it. See the [overview](overview.md).
- **Firebase pages in front, Apps Script behind.** No server to run and no passwords. Hosting is static. Data stays in the
  committee's Google workspace.
- **A database later, if needed.** A move to Firestore as master, with Apps Script as the Google worker, was written up
  as a possible later step. It was not started.
- **Scoutbook stays the official record.** The tracker does not read or write it.
- **The Scout signs in; the parent is copied.** Emails go To the Scout, Cc the parent or guardian. If no parent address
  exists, the committee group is copied.
- **Outbox review.** Mail from committee actions can wait for a human to read it. Sign-in links are never copied to the
  committee group.
- **Staffed before bookable.** A session is offered to Scouts only when a committee member is on it.
- **Phased rollout.** Submissions and Pre-Review Calls first, other session types later, controlled by one Settings key.
  Old-way bookings were mirrored as shadow bookings until the cutover.
- **Rows by key.** Rows are found by Record ID or section key, never by row number or column letter.
- **Pure logic with tests.** Rules go in `lib/`. Adapters stay thin.
- **A person closes a record.** The tool suggests "Close?"; it never closes or archives a record by itself.
- **Signatures stay where they were made.** A signature is never moved from one copy of a page onto another, and the
  tool only places the signed-in member's own signature (or those of members signing beside them on the same device).
- **Nothing unsigned reaches Council.** Every signature box must be signed before the paperwork is finished, with no
  override, and the Scout hears "congratulations" only after the Council email has gone.
- **New pages start on Dev.** Experimental pages stay on the Dev tab until the committee has tried them.

## Where it stands (2026-11-30)

- API 0.102.0, live in production, test mode off, all session types bookable online.
- The maintainer considers the tool feature complete for now: fixes and small requests only.
- Staging with anonymized Scouts is open to committee members for practice.
- Open: classifying each new submission by project type; removing the temporary workbook survey; committee-shaped
  review checklists; page tools for the Sign Workshop. The January archives run for the first time in January 2027.
