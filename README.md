<div align="center">

<img src="./public/assets/hirely-mascot.png" width="88" height="88" alt="Hirely Mascot" />

# Hirely

**Two-Stage Company Discovery, HR Contact Extraction & Sortable CSV Workbench**

Locate official company pages across LinkedIn and web indexes, review company metadata before selecting target organizations, extract HR and recruiter contacts into a sortable spreadsheet interface backed by SQLite WAL storage, and export structured 11-column CSV sheets over live Server-Sent Events (SSE).

![Node.js](https://img.shields.io/badge/node-20%2B-339933)
![Express](https://img.shields.io/badge/backend-Express_4-000000)
![SQLite](https://img.shields.io/badge/database-better--sqlite3-003B57)
![Puppeteer](https://img.shields.io/badge/automation-Puppeteer_24-40B5A4)
![Frontend](https://img.shields.io/badge/ui-Vanilla_JS_%2F_CSS-F7DF1E)
![License](https://img.shields.io/badge/license-MIT-blue)

[Highlights](#highlights) · [Architecture](#architecture) · [Search Strategies](#two-stage-discovery-and-search-strategies) · [SQLite & CSV Schema](#sqlite-schema-and-csv-export) · [Workbench UI](#workbench-interface) · [Getting Started](#getting-started) · [API & SSE](#api-and-sse-reference) · [CLI Diagnostics](#cli-diagnostics)

</div>

---

## Highlights

Direct scraping against single LinkedIn endpoints breaks frequently on login walls, regional redirects, or dynamic DOM hydration. **Hirely** pairs a sequential Puppeteer automation queue with multi-source HTML search fallbacks and a two-step review gate so you verify companies first before spending requests on HR discovery:

* **Two-Step Human-in-the-Loop Pipeline**: **Step 1** discovers candidate company pages (`1–20`), enriches metadata (`industry`, `company_size`, `headquarters`, `follower_count`, `website`), and pauses at `awaiting_selection` so you pick exact target organizations before running **Step 2**.
* **Multi-Source Discovery & Fallbacks**: Chains direct LinkedIn slug probing (`KNOWN_COMPANY_SLUGS` + regional/legal suffix variations), headless Puppeteer slug verification, DuckDuckGo HTML, Bing search (`b_algo`), Google `site:linkedin.com/in`, and Brave Search HTML.
* **HR Role Classification**: Evaluates extracted snippets and headlines against 26 recruiter and talent keywords (`HR_KEYWORDS`, from *HRBP* and *Talent Acquisition* to *CHRO* and *Campus Hiring*) while normalizing `/in/` profile slugs when titles are masked.
* **Optional `li_at` Session Authentication**: Accepts a LinkedIn session cookie either statically via `.env` (`LINKEDIN_LI_AT`) or dynamically per Step 2 dispatch inside the UI to unlock deeper LinkedIn Company `People` tabs.
* **Sortable Sheet & SQLite History**: Persists jobs, companies, contacts, and live logs inside `data/hr-finder.sqlite`, renders a live filterable/sortable spreadsheet view in the browser, and automatically serializes `output/hr-sheet-<jobId>.csv` for Excel or Google Sheets.

---

## Architecture

```mermaid
flowchart LR
    UI["Hirely Web UI<br/>Discover · Saved Runs · HR Sheet"] --> API["Express Server (:3940)<br/>POST /api/discover & /find-hr"]
    API --> QUE["FIFO Task Queue<br/>processQueue()"]
    QUE --> S1["Step 1: Company Discovery<br/>Slugs · Browser Verify · DDG · Bing"]
    S1 --> REV["awaiting_selection<br/>User Picks Target Companies"]
    REV --> S2["Step 2: HR Contact Finder<br/>People Tab · Google · Bing · Brave · DDG"]
    S2 --> DB["SQLite WAL (hr-finder.sqlite)<br/>+ CSV Writer (hr-sheet-*.csv)"]
    DB --> SSE["Live SSE Stream (/api/jobs/:id/stream)<br/>Company Cards · Sortable Table · Activity Dock"]
```

### Execution Mechanics (`server/jobRunner.js` & `server/linkedinScraper.js`)

1. **Sequential Queue Dispatch (`processQueue`)**: Enqueues discovery and HR search tasks against `data/hr-finder.sqlite` (`status: pending`), executing one Puppeteer workflow at a time to reduce IP blocking across shared targets.
2. **Company Discovery & Enrichment (`discoverCompanies` + `scrapeCompanyDetails`)**: Resolves candidate URLs via `fetchCompanyBySlug()` HTTP checks (`companySlugCandidates`), headless Chromium slug verification (`verifyCompanySlug()`), DuckDuckGo HTML queries, and Bing search results (`parseBingResultsFromHtml` avoids mid-redirect `page.evaluate` crashes). Each candidate page is inspected for OpenGraph metadata and structured headquarters, size, industry, follower, and external website fields.
3. **Resilience Helpers (`server/browserHelper.js`)**: Retries `page.content()` and `page.evaluate()` calls up to three times (`1200ms` backoff) when redirects trigger transient `Execution context was destroyed` errors, and throttles DuckDuckGo HTML POST calls (`2200ms` minimum spacing).
4. **Target Selection & HR Extraction (`runHrSearchJob`)**: After Step 1 emits `awaiting_selection`, submitting selected company IDs marks `selected = 1` in SQLite and scans `<companyUrl>/people/`, Google Search, Bing Search, Brave Search, and DuckDuckGo up to the `hr_per_company` cap (`1–50`).
5. **Automatic CSV Generation (`server/export.js`)**: Upon completing Step 2, `exportSheetCsv()` joins selected company metadata with extracted HR rows into `output/hr-sheet-<jobId>.csv` and signals completion over SSE.

---

## Two-Stage Discovery and Search Strategies

| Phase | Target | Source Order & Strategy | Output Caps / Limits |
|---|---|---|---|
| **Step 1 · Companies** | `linkedin.com/company/<slug>/` | Direct HTTP slugs -> Headless Chromium verify -> DuckDuckGo HTML (`site:linkedin.com/company`) -> Bing search fallback | `1–20` companies (`companyLimit`) |
| **Step 2 · HR Contacts** | `linkedin.com/in/<slug>/` | Company `/people/` tab -> Google (`site:linkedin.com/in`) -> Bing (`"human resources"`, `recruiter OR "talent acquisition"`) -> Brave HTML -> DuckDuckGo HTML | `1–50` HR contacts per company (`hrPerCompany`) |

### Session Status Progression

`pending` -> `running` *(Step 1)* -> `awaiting_selection` -> `running` *(Step 2)* -> `completed` *(or `partial` if `0` HR rows found / `failed` on discovery error)*.

---

## SQLite Schema and CSV Export

Hirely initializes four indexed WAL-mode tables inside `data/hr-finder.sqlite` (`server/db.js`):

* `jobs` — Tracks `id`, `company_query`, `company_limit`, `hr_per_company`, `status`, `step` (`1` or `2`), `companies_found`, `hr_contacts_found`, `failure_reason`, and lifecycle timestamps.
* `companies` — Stores enriched company metadata (`name`, `linkedin_url`, `industry`, `company_size`, `headquarters`, `website`, `description`, `follower_count`, `selected`).
* `hr_contacts` — Persists matched recruiter profiles (`company_id`, `company_name`, `person_name`, `job_title`, `profile_url`, `location`, `snippet`, `match_reason`).
* `activity_logs` — Stores structured execution logs (`level`, `message`, `detail`, `created_at`) replayed onto `/api/jobs/:id/stream`.

### CSV Column Order (`output/hr-sheet-<jobId>.csv`)

Exported spreadsheets strictly include 11 RFC-4180 quoted columns:
`Company`, `Industry`, `Company Size`, `Headquarters`, `Company LinkedIn`, `Website`, `Person Name`, `Job Title`, `Profile URL`, `Location`, `Match Reason`.

---

## Workbench Interface

* **Top Application Bar (`54px`)**: Houses the Hirely mascot emblem, live `/api/health` connection pill (`Server online` / `Server offline`), collapsible `Logs` drawer toggle with live badge counter, and contextual `Export CSV` trigger once HR contacts are ready.
* **Left Discovery & History Rail (`312px`, `<= 1024px` drawer)**: Combines the Step 1 company search input (`/` keyboard shortcut to focus, `Esc` to blur/close), `1–20` company count slider + presets (`3`, `5`, `10`, `20`), and client-searchable `Saved runs` SQLite history list.
* **Overview & Step 2 Panel**: Shows hairline 4-cell KPI counters (`Companies`, `Selected`, `HR contacts`, `HR / co`), visual 2-step progress strip, and the inline Step 2 bar (`1–50` HR slider + optional `li_at` cookie visibility toggle) during `awaiting_selection`.
* **Companies Grid & Accessible Sortable HR Sheet**: Switch cleanly between selectable Company cards (`Select all` / `Clear`) and the sticky-first-column `HR Sheet` featuring keyboard-accessible column sorting (`Intl.Collator` numeric-aware ordering with `aria-sort` announcements) and instant table row filtering.
* **Activity Console Dock (`#15142E`)**: Collapsible terminal panel streaming real-time backend SSE logs with level filters (`All`, `Info`, `Success`, `Warn`, `Error`) and one-click clipboard copy.

---

## Getting Started

### Installation

```bash
git clone https://github.com/abhinavv-13/Hirely.git
cd Hirely
npm install
npx puppeteer browsers install chrome
```

### Running the Application

```bash
# Production server (http://127.0.0.1:3940 or PORT from .env)
npm start

# Development watch mode
npm run dev
```

### Environment Variables (`.env`)

Copy `.env.example` to `.env` to set an optional LinkedIn cookie, browser visibility, or server port:

| Variable | Default | Purpose |
|---|---|---|
| `LINKEDIN_LI_AT` | — | Optional LinkedIn `li_at` session cookie attached automatically in `setupPage()` |
| `HEADLESS` | `true` | Set `false` to launch visible Chromium windows during scraping |
| `PORT` | `3940` | Express HTTP + SSE port |
| `HOST` | `127.0.0.1` *(or `0.0.0.0` in `production`)* | HTTP bind interface |
| `NODE_ENV` | — | Set `production` to trust proxy headers and bind `0.0.0.0` |

---

## API and SSE Reference

### HTTP Endpoints (`server/index.js`)

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Returns `{ ok, time }` indicating Express server readiness. |
| `POST` | `/api/discover` | Queues Step 1 company discovery (`{ companyQuery, companyLimit, hrPerCompany }`); returns `201` with initial job payload. |
| `POST` | `/api/jobs` | Alias forwarding directly to Step 1 `enqueueDiscoverJob()`. |
| `POST` | `/api/jobs/:id/find-hr` | Saves selected `companyIds`, sets `hrPerCompany` + optional `linkedinCookie`, and queues Step 2 extraction (`awaiting_selection` required). |
| `GET` | `/api/jobs` | Lists up to `100` most recent sessions from SQLite newest first. |
| `GET` | `/api/jobs/:id` | Returns complete job row joined with `logs`, `companies`, and `hr_contacts`. |
| `GET` | `/api/jobs/:id/stream` | Opens an `EventSource` SSE connection, replays existing `logs` and `status`, then emits live updates. |
| `GET` | `/api/jobs/:id/export.csv` | Downloads generated `output/hr-sheet-<jobId>.csv` as `hr-contacts-<id8>.csv`. |

### Live SSE Events (`/api/jobs/:id/stream`)

| Event `type` | Payload Contents |
|---|---|
| `log` | New activity log entry (`id`, `level`, `message`, `detail`, `created_at`) |
| `status` | Updated job status (`running`) |
| `company` | Newly discovered and enriched company record during Step 1 |
| `hr_contacts` | Batch of HR profiles extracted for a selected company (`contacts`, `total`) |
| `done` | Terminal step state (`awaiting_selection` after Step 1; `completed`, `partial`, or `failed` + `csvPath` after Step 2) |

---

## CLI Diagnostics

Standalone helper scripts under `scripts/` allow testing discovery and search parsers independently:

| Script | Command | Purpose |
|---|---|---|
| [`scripts/test-discover.js`](./scripts/test-discover.js) | `node scripts/test-discover.js Razorpay` | Runs `runCompanyDiscoveryJob()` directly for up to `3` companies and prints log + JSON output. |
| [`scripts/test-fetch.js`](./scripts/test-fetch.js) | `node scripts/test-fetch.js Infosys` | Tests HTTP `fetchCompanyBySlug()`, DuckDuckGo HTML company/profile extraction, and Brave profile search. |

---

## Project Structure

```text
Hirely/
├── server/
│   ├── index.js                   # Express API routes, static serving & SSE stream setup
│   ├── db.js                      # SQLite WAL initialization (jobs, companies, hr_contacts, activity_logs)
│   ├── jobRunner.js               # FIFO queue processor, Step 1/Step 2 orchestration & SSE broadcaster
│   ├── linkedinScraper.js         # Company discovery, page enrichment & HR profile matching logic
│   ├── searchProviders.js         # HTTP slug probe, Chromium verify, DDG, Bing, Google & Brave parsers
│   ├── browserHelper.js           # Puppeteer launcher, UA/webdriver config, li_at cookie & safe wrappers
│   └── export.js                  # 11-column RFC-4180 CSV spreadsheet generator
├── public/
│   ├── assets/hirely-mascot.png   # HIRELY purple bunny mascot emblem & favicon
│   ├── index.html                 # Topbar, Discover/History rail, Step 2 controls, Sheet table & Activity dock
│   ├── hirely-tokens.css          # Brand, neutral surface, typography & semantic status tokens
│   ├── styles.css                 # Responsive workbench layout, sortable sticky sheet & reduced-motion styles
│   └── app.js                     # Client controller, SSE sync, keyboard shortcuts, sort & filters
├── scripts/                       # Standalone discovery & HTML search diagnostics
├── data/                          # SQLite WAL database directory (gitignored)
├── output/                        # Exported CSV sheets directory (gitignored, keeps .gitkeep)
├── .env.example                   # Environment template for LINKEDIN_LI_AT, HEADLESS & PORT
├── .gitignore
├── LICENSE
├── package.json
└── README.md
```

---

## Author

**Abhinav** ([@abhinavv-13](https://github.com/abhinavv-13))

## License

MIT. See [LICENSE](LICENSE).
