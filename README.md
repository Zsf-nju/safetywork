# safetywork

A personal AI safety research workspace, from the first question to the final draft.

Live site: https://zsf-nju.github.io/safetywork/

## Research workspace

Use **EN / 简中** in the top bar to switch between English and Simplified Chinese. The selection persists in the current browser. Interface strings and dates are localized; project names, reading reflections, pseudocode, and experiment cells retain their original content. Existing workspace databases and backup formats remain compatible.

Home opens the last project and milestone visited in this browser. Home and the design studio share a terrain map built from milestones and checklist items in unarchived projects. Each task adds a layer, and each group of twelve forms a peak. After 24 peaks, new tasks add height to the existing peaks. Gold shows completed work. The pause button and the reduced-motion preference stop the pulsing survey marker. Task changes still update the map.

The monthly calendar uses 4–6 week rows and shows the selected month's deadlines beside the grid. Choose the month heading to jump to another month. On a phone, switch between the grid and list or tap a crowded day to see every deadline.

Search across projects, milestones and paper notes from the header, with Ctrl/⌘ + K, or with / outside a text field. In the paper library, filter by project and reading status, sort by year, title or date added, and open the original PDF alongside its reading notes.

Run the additional language and layout acceptance suite with `python tests/test_locale_layout.py`. It verifies language persistence, Chinese forms and reading filters, canonical stored status values, unchanged user content, day-overflow dialogs, mobile layouts, and whole-month visibility.

## Research workflow

- **Home** displays the task map and opens the studio, calendar and paper library. The three links show active projects, upcoming deadlines and collected papers.
- **Design studio**: create projects with goals, direction, start date, expected deadline, and a customizable roadmap. The default six stages get an initial distribution of dates within the project period. Each milestone can be renamed, rescheduled, and given specific deliverables and time arrangements. Statuses: planned, in progress, blocked, done.
- **Literature review**: PDF upload (30 MB per file), title/authors/year, reading status, reflections, findings/questions. Preview, open, download, edit, or remove a paper.
- **Idea planning**: drag cards on a dotted board; edit the kind, title, details, or precise position; connect cards with directed edges. Remove cards/connections and export the board as SVG.
- **Algorithm design**: multiple notebook versions with pseudocode/code flow and reasoning. New versions copy the selected notebook; older versions remain independently editable. Drafts autosave. Explicit Save records an activity, and text download is available.
- **Benchmark testing**: reproducibility checklist plus a configurable evaluation-run table.
- **Experiment validation**: add/remove runs and columns, rename columns, edit results/config/metrics/findings, export CSV. Cells save when focus leaves them. Add multiple experiment milestones if you need separate tables.
- **Final writing**: a validated HTTPS Overleaf link opens the real writing project in a new tab. Writing checklist and revision notes are stored here. This is a link integration, not an embedded Overleaf editor.
- **Custom milestones**: flexible notebook and checklist for steps such as threat modeling, supervision meetings, or ethics/data review.
- **Update journal**: automatic activity history and editable, manually written updates for findings, blockers, and next steps.
- **Calendar**: monthly grid containing project and milestone deadlines, project filters, overdue/completed styling, upcoming agenda, .ics export.
- **Paper library**: all uploaded papers across projects, with project and reading-state filters plus full-text search over titles, authors, reflections, and findings.
- **Extras**: project search, progress indicators, archiving, explicit destructive-action confirmation, optional labelled example project, and complete backup/restore.

## Storage and privacy

This release is a **single-browser, local-first static app**. Records live in IndexedDB; PDFs are stored as Blobs, not in localStorage. Metadata and PDF changes are committed in the same database transaction. App source is public on GitHub; private research records and PDFs are never pushed there by the app.

No account service, automatic cloud synchronization, or shared multi-user workspace is configured. The website can be accessed from different devices, but records do not synchronize automatically. Use **Data & backup → Export full backup**, then **Restore backup** on the destination browser. Backups include the original PDF files and all project data. Restore validates the format, record identifiers, tool structures, and referenced PDFs before replacing the current workspace. Restoring replaces existing data; export first if needed.

Browser data can be cleared or evicted. The app provides a persistent-storage request, but browser permission is not guaranteed. Keep regular backups outside the browser. Private/incognito windows may discard data on exit. All pages on the same `github.io` origin share the browser's origin-level storage quota; this app uses its own named database.

Changing the website domain also changes the storage origin: export before moving. Backups over 300 MB are rejected by the current importer, so split large collections into separate browser workspaces or reduce PDF sizes before reaching that limit.

## Local development

No Node build or package installation is required:

```powershell
cd "G:\vibe coding\safetywork"
python -m http.server 5187 --bind 127.0.0.1
```

Open http://127.0.0.1:5187/. Use a local HTTP server rather than opening `index.html` as a file because the app loads ES modules.

Source layout:

- `index.html`: application shell and accessibility landmarks
- `styles.css`: responsive design
- `typography.css`: readable UI type scale and editorial display headings
- `assets/fonts/`: locally served open-source fonts and their licenses
- `app.js`: routes, editors, project workflows, import/export
- `db.js`: IndexedDB transactions
- `schema.js`: backup validation
- `tests/test_workspace.py`: browser acceptance tests

Typography uses locally hosted Fraunces and DM Sans, with a small Noto Serif SC subset for authored Chinese display headings. Chinese interface text uses the system sans-serif stack. No Google Fonts request, external script, paid API, or credentials are required at runtime.

## Verification

The browser tests use Python Playwright and a local Microsoft Edge installation. The terrain comparison also uses Pillow.

```powershell
python tests/test_workspace.py
python tests/test_locale_layout.py
python tests/test_typography.py
python tests/test_research_flow.py
python tests/test_terrain.py
```

The test starts a temporary HTTP server in-process, uses an isolated browser context, exercises every research tool, checks reload persistence and full PDF backup restoration, and verifies mobile layout. Screenshots/downloads are generated under ignored `artifacts/` (test data is never published).

The locale suite checks language persistence and preservation of user-written data. The typography suite checks loaded fonts, readable sidebar sizes, tablet/mobile width, and a populated six-week calendar at 720px/768px laptop and 844px phone heights, including the final row's overflow dialog.

To exercise the deployed site in an isolated browser instead:

```powershell
$env:SAFETYWORK_TEST_URL = 'https://zsf-nju.github.io/safetywork/'
python tests/test_workspace.py
Remove-Item Env:SAFETYWORK_TEST_URL
```

## Deployment

GitHub Pages publishes the root of `main`. Push changes to `origin/main` and wait for `pages-build-deployment` to finish. Keep `.nojekyll`. No backend configuration or server secrets are needed.

Design reference: [AI Safety Index](https://gabrygao.github.io/ai-safety-index/) for its calm research-oriented structure and organization. This project has its own layout and code; its purpose is recording personal research progress.

The November 2026 typography pass also reviewed [Linear](https://linear.app/), [Notion](https://www.notion.com/product), and [Stripe](https://stripe.com/) in the browser. The resulting direction separates short functional headings from explanatory copy, uses distinctive serif type for display headings and index numerals, and keeps controls and records in readable sans-serif type. Studio sidebar headings are 20px, primary record text 15px, and metadata at least 12px. Full-month calendar visibility remains a layout constraint.
