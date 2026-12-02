# Handover: picking up the Eagle Tracker

For whoever maintains the tool next, whether you are a committee volunteer who inherits it or a developer starting from
this repository. Read this first, then the [overview](overview.md) (what the tool does and why), the
[glossary](glossary.md) (the committee's words) and the README's *Maintainer manual* (every feature in detail).

## The one-minute version

- The **tracking spreadsheet is the record.** If the tool breaks, the committee keeps working in the sheet by hand and
  nothing is lost. There is no database. You can't lose data by redeploying code.
- Everything runs as **one Council-owned Google account** (`cc-advancement@…`). Whoever controls that account controls
  the tool. Ask Council for access before anything else.
- The code is **one Apps Script project** (the back end, attached to the tracking sheet) plus **static pages** on
  Firebase Hosting (the front end). No servers.
- **Test mode** (Settings → `testMode`) sends every email only to a test inbox. It is on by default, and on if the
  setting can't be read. Staging always runs with it on.
- **Records are about minors.** Never put real people's data in this repository: code, tests, docs or commit messages
  (`CLAUDE.md` has the full rule). Use the fictional examples already in the code.

## What you need access to

| What | Who grants it | Used for |
|---|---|---|
| The Council account (`cc-advancement@…`) | Council (the account was set up for the district committee; 2-Step Verification is on) | Owns the Apps Script projects, both Firebase projects for staging and production, the template Doc, the calendar; runs every menu item and job |
| The district's shared drive (Scout folders) and the tracking spreadsheet | Council staff or the District Advancement Chair | Production data |
| The Committee tab: a row for you, with **Role** = Admin (or Support) | An existing Admin, on Admin → People | The committee pages and the Admin page |
| DNS for `ccac.svmbc.org` | Council's technology volunteer | Only if the site moves |
| This GitHub repository | Public (MIT): fork it, or ask the owner to add you | The code |

The dev environment is a developer's own Google account with a test copy of the sheet; create your own (README → First-time setup).

## Your machine

- **Node.js** (22 works) and `npm ci` in the repository.
- **clasp** (`npm i -g @google/clasp`), signed in twice: `clasp login` (your own account, dev) and `clasp -u cc login`
  (the Council account, staging and production). If Google's session control expires it (`invalid_rapt`), run
  `clasp -u cc login --no-localhost` again.
- **Firebase CLI** (`npm i -g firebase-tools`), signed in as the Council account (`firebase login:add`,
  `firebase login:use <the Council account>`).
- Files that are **not in the repository** (each machine makes its own):
  - `.clasp.json` (dev), `.clasp.staging.json`, `.clasp.prod.json`: copy `.clasp.json.example` and paste the Script ID
    from each sheet's **Extensions → Apps Script → Project Settings**.
  - `.firebaserc`: project aliases `dev`, `staging`, `prod` → the Firebase project IDs in the README's Environments table.
- The web app URLs (`/exec`) for each environment are committed in `web/js/config.js`; `tools/deploy-api.mjs` reads
  the deployment IDs from there.

## Making a change

1. Put the rule in `apps-script/src/lib/` (or `web/js/pdf*.js` for PDF work) as a pure function, with a test in
   `test/`. Keep `apps-script/src/*.js` thin: they only call Google (Sheets, Drive, Gmail, Calendar, Docs).
2. `npm test` (a TypeScript check of the PDF modules, then about 820 vitest tests; under a minute).
3. Try it on **staging** (`npm run deploy:staging`): fake Scouts, test mode on.
4. Update the README section for the feature in the same commit. Stage files by name (never `git add -A`).
5. Deploy production: `npm run deploy:prod` (tests, then the web app, then the pages). Then **Admin → Self-check**:
   the API version it shows must match the landing page's. If you added Settings keys, columns or tabs, run
   **Admin → Setup / repair tabs** (it adds, never deletes).

Apps Script has one shared global scope: no file may use another file's globals at load time (a test checks this).
Find rows by Record ID or section key, never by row number or column letter. Every email goes through `sendMail_`.

## What runs by itself

Installed with **Admin → Install sheet triggers** (as the Council account). Self-check says whether the edit trigger
is installed, and a daily health check emails `adminEmail` if a trigger is missing or the digest has gone quiet for 2 days.

| Trigger | When | What |
|---|---|---|
| `onTrackingEdit` | Edits to the tracking sheet | The Action column, notes, name / unit renames, cache clearing |
| `onTrackingChange` | Rows inserted or deleted | Refreshes the Action dropdowns |
| `onScheduleEdit` | Edits to the schedule sheet | Bookings typed on the sheet, invitation sync |
| `syncInvitesHourly`, `digestHourly` | Hourly | Calendar invitations in step with the schedule; the digest at Settings → `digestHours`; nudges and EBoR reminders; Send later; filing Council's emails; request timings; the health check |

## The yearly calendar

| When | What | Where |
|---|---|---|
| First week of January | **January archive of Eagles** (last year's Eagle Earned rows → Eagle Archive tab) and **of Closed records** (→ Closed Archive tab, folders to `Archive/Closed`). Each shows a dry run first. Try both on staging in December. | Admin page → Year-end |
| About once a year, or when Council sends a new export | **Import Key 3…** (unit leaders and committee chairs) | Units page |
| When the committee asks | Email wording: they edit the template Doc themselves. Each tab's `Mode:` says Automatic, Review (Outbox) or Off. | The template Doc; Admin page → preview |
| Before peak season | Check the Google Group's 8 MB limit and Apps Script's daily email quota (1,500 recipients on Workspace) still fit | Outbox warnings; Admin → Email the units shows the allowance |

## When something goes wrong

| Symptom | Likely cause | What to do |
|---|---|---|
| Pages say an action doesn't exist, or the landing page's API version differs from Self-check | The web app runs a frozen version | `npm run deploy:api:prod` |
| Menu items or row moves stopped working | Triggers missing, or the Council account's authorization expired | Self-check; Admin → Install sheet triggers; open the sheet as the Council account and approve |
| An **Action** value stays in its cell | The edit trigger didn't run | Same as above; the committee can move rows by hand meanwhile |
| `clasp` or `firebase` fails with `invalid_rapt` | Google session control | Sign in again with `--no-localhost` |
| An email went to the wrong place, or none went | Check test mode, the template tab's `Mode:`, and the Outbox | Activity tab and the Scout's Life to Eagle Log record every email and action |
| A column "can't be found" | A column was renamed or the hidden machine row was edited | Admin → Name new columns; Self-check shows which columns it found |
| Something is wrong in a single Scout's row | | Fix it in the sheet: the sheet wins. The detail window's *Advanced: move to another stage* moves a row without sending email |

Apps Script → **Executions** shows every run and its errors; every request logs `timing <action> NNN ms`.

## Where the reasoning lives

Design notes were written before and during the build (interview notes, solution options, state model, email review
design, remote signing design, cutover checklist and others). They are kept **outside this repository**, in the
original maintainer's notes, because they name real committee members and early decisions. The decisions that matter
are summarized in [history](history.md#decisions-worth-keeping) and in the README next to each feature (marked with who
decided and when, e.g. "Jim W., 2026-11-19"). If you need a decision explained, ask the District Advancement Chair or
the original maintainer.

## Temporary code

- **Workbook survey** (Admin menu: export inventory, pack files, import results, apply renames; `surveyActions.js`,
  `lib/workbookSurvey.js`): a one-time survey of past Scout folders in November 2026. It added project types and
  descriptions to the tracking and Eagle Archive tabs. It is to be removed once no longer needed, along with its packs
  folder (menu item "Workbook survey: remove packs").

## Who decides

The **District Advancement Committee** decides process and wording; the **District Advancement Chair** speaks for it.
**Council** owns the accounts, the drive and the domain, and decides anything that touches them. The maintainer decides
how the code does what the committee asks.
