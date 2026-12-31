# PySQA Web — Project Memory

Web version of PySQA (Python Sound Quality Analyser, desktop, PySide6): same layout and features, in the browser. Four modules: Post-Processing
(the main workbench), System Analysis (FRF), Data Acquisition (recording) and Audio Preparation (auralization), plus a Documentation page.
Deployed on Render as one FastAPI service that also serves the built frontend. `PROJECT_MAP.md` says what every folder is;
`README.md` is the user-facing description (keep its metric table and feature checklist in step with the code).

## Working rules (read first)

- **Language.** Henrique writes in Portuguese (pt-BR): answer in Portuguese. The interface and the Documentation exist in PT and EN (both must be
  updated together); code, comments and this file are in English.
- **Terminology in Portuguese.** *Sharpness* is **agudeza**, *roughness* is **flutuação rápida** and *fluctuation strength* is **flutuação lenta**
  (never "aspereza" nor "rugosidade"); the interface may also keep the English names. This holds for answers to Henrique, the PT interface and the
  PT Documentation; `dev-tests/test_glossary.js` fails on the banned words. **Glossary** (#110, epic #109 "intuitive and educational platform"):
  Documentation > Glossário, data in `pages/Docs/glossary.ts` (a new term goes there, PT and EN, with its doc section and reference sound).
- **Files on the OneDrive folder.** The Edit tool and `cat >>` have truncated files here. Change existing files with a Python read-modify-write that
  replaces an exact, unique string and aborts when it does not match exactly once (`dev-tests/edits.py` is the helper); write whole new files with a
  heredoc or a file commit. Keep each file's line endings (most are LF; `frontend/src/i18n/locales/*/plot.ts` and part of `refs.ts` have CRLF).
  Afterwards check `git diff --stat`: a file that lost lines was truncated.
- **Paths.** On the maintainer's computer the checkout is a folder named `PySQA web` (note the space) inside OneDrive; folders above it are old, ignore them.
- **Running things.** `backend/.venv` is a Windows virtualenv: use `.venv\Scripts\python.exe` on Windows. In a Linux shell install the requirements
  (`pip install -r backend/requirements.txt`) and run from `backend/`. `requirements.txt` pins the **direct** dependencies with `==` (what Render installs); `requirements-lock.txt` is the full
  transitive environment the tests and `validation.json` were produced with (reproduce a result: `pip install -r requirements-lock.txt`). Bump a pin on purpose, run all tests, regenerate `validation.json`, update the lock (Python 3.12 like Render and CI: `uv pip compile requirements.txt --python-version 3.12 --python-platform x86_64-manylinux_2_28 --no-annotate`; a pin that needs Python 3.13 breaks CI). Tests also need `requirements-dev.txt` (`httpx2`). Start locally with `start_backend.ps1` and `start_frontend.ps1`; the Vite dev server
  proxies `/api` to `localhost:8000`.
- **Checks before saying "done".** Backend: the `dev-tests` below. Frontend: `npm run typecheck` (`tsc --noEmit -p tsconfig.json`), which must exit **0** (no known errors
  any more; Plotly `title` is always given as `{ text: ... }`). `vite build` does not type-check. All of this runs in CI (`.github/workflows/ci.yml`; `dev-tests/run_all.sh` runs every backend check).

## Stack

- **Frontend** (`frontend/src/`): React + TypeScript + Vite + Tailwind, Plotly (react-plotly.js), Zustand (`store/useStore.ts`). `pages/` (PostProcessing,
  SystemAnalysis, DataAcquisition, Auralization, Docs), `components/` (`PlotPanel.tsx` is only the dispatcher; one file per view in `components/plot/`: `NormalView`, `MetricView` (with `ResultCard.tsx`), `SpectrogramView`, `OctaveView`, `EnvelopeView`, shared colours/layout/helpers in `common.ts`, small pieces in `parts.tsx`; also `MetricSelector.tsx`, `ProcessPanel.tsx`, `CalibrationSection.tsx`...), `api/`, `utils/`,
  `i18n/locales/{en,pt}/*.ts` (loaded with `import.meta.glob`; metric names in the selector are plain English, group labels use keys).
- **Backend** (`backend/`): FastAPI. `routers/` (audio, processing, export, frf, feedback, auralization), `services/` (`audio_service.py`, `session_store.py`,
  `frf_service.py`), `psychoacoustics/`, `processing/` (filters, windows), `auralization/`, `utils/` (`limits.py`, `lang.py`, `series_stats.py`, `reference_sounds.py`).
- **Library of reference sounds** (Phase 3A): `utils/reference_sounds.py` generates 8 sounds in Pa (1 sone, 1 acum, 1 asper, 1 vacil, 1 t.u. Aures, 1 Pa calibrator, 4 kHz 100 ms bursts, pink noise 20 Hz–20 kHz), each with its expected values (definitions only); `routers/reference_sounds.py` serves `GET /api/reference-sounds` (catalogue, texts in the request language) and `/{id}.wav` (32-bit float, full scale = 10 Pa, so 100 mV/Pa at 1 V). `components/ReferenceSounds.tsx` (in Documentation > Validation) plays, downloads, or uploads one to Post-Processing with that calibration and the metric selected. `validation.py` group "Reference sounds" runs the same WAV bytes: a new sound gets its expectation there automatically.
  **Example sounds** (#116): `utils/example_sounds.py` (same calibration) has scales (three files where one quantity grows; `dev-tests/test_example_sounds.py` requires low < mid < high in the scale's metric, no published values) and synthetic scenes; `GET /api/example-sounds` and `/{id}.wav`; `components/ExampleSounds.tsx` opens a scale as A + two compared files with the metric chosen (Documentation > Sons de exemplo, and a dialog on the empty Post-Processing page); glossary entries link to their `scale`.
  **Example measurements of System Analysis** (#137): `utils/example_frf.py` simulates one three-mass chain (`processing.modal.chain_system`, exact modes by `exact_modes`) as CSV records (time column, `;`): `shaker` (armature mass makes the force drop at resonances), `shaker_noisy` (H1 low at the peaks), `hammer`; `GET /api/example-frf` (catalogue with the exact modes) and `/{id}.csv`, `/{id}.uff` (#170: the time records as UFF 58 type 1 with nodes 1, 1, 2, 3 +Z, and `frf_set`, UFF only: the shaker test's H1 accelerances as UFF 58 type 4 with response/reference nodes, opened in the `mdof` view with no excitation; a UFF time step within its 6-digit precision of a whole rate is rounded to it in `read_uff`); `read_uff` (#172) takes time records (function types 0, 1) and FRFs (type 4) only, names the sets it leaves out (spectra, PSD, coherence) in `notes` (returned as `errors` by `/load`, or in the error when nothing is left), reads Latin-1 header labels again from the file's bytes (`_uff_label`, m/s²) and sorts FRF lines out of order together with their values; `dev-tests/test_uff_files.py` runs it on pyuff's test files (`pyuff_file` in `external_files.py`, pinned commit, SHA-256); `components/ExampleFrf.tsx` + `api/exampleFrf.ts` (`openFrfExample`: force -> Acel. 1 or all, 10-250 Hz, the example's averaging), in Documentation > Examples and a dialog of the empty System Analysis page; `dev-tests/test_example_frf.py` (frequencies, damping, H1/H2 bias, MAC against the exact modes). The chart of System Analysis is `useFrfStore.view` (was page state) so the learning path `frf` can check it (`Check`/`Action` kind `frf`, snapshot `frf` = channels as file name + column).
  Libraries: MoSQITo (Apache-2.0), `sottek-hearing-model==0.1.13`, scipy, numpy, soundfile, h5py (SOFA), openpyxl, pyuff.
- **File formats:** the upload reads WAV (8/16/24/32-bit int, 32/64-bit float, A-law ...), FLAC and AIFF with **one reader** (`utils/audio_io.py`: libsndfile through `soundfile`, scipy only as a fallback for 64-bit PCM WAV), always to float64 with full scale 1.0 (bit-identical to the old scipy path, `dev-tests/test_formats.py`), then **kept in RAM as float32** (`AudioEntry.__post_init__`, #41: half the memory; exact for any file up to 24 bits). Calculations read their channel as float64: `_mono()`, `_section()` (a one-channel view or section becomes float64, only the part analysed), `_as64()` for processing; `_derive` stores float32; the upload budget counts 4 bytes per sample. `dev-tests/test_float32_storage.py`. The original bytes are kept on disk when a browser plays them (WAV of 8/16/24/32-bit or 32-bit float, FLAC); AIFF, double precision and the like are rewritten as float WAV. MP3/Ogg are refused (lossy); the content decides, not the name. Header-only limit checks (`audio_io.describe`) come before decoding.
- **Channels:** a file has any number of channels (numbered from 0 in the API, named L/R for stereo and 1..N otherwise on screen). Store field `channelSel[audio_id] = {metric, view[]}` (absent = metric channel 0, charts show the first two): `utils/channels.ts` (pure) and `utils/channelState.ts` (reads the store; `api/audioApi.ts` adds `channel`/`channel2` to every view request and `channel` to metrics and Batch, so every caller follows). Backend: `channel` on `/metrics` (cache key suffix `_ch{n}` only when n > 0), `/spectrogram`, `/calibrator`; `channel`+`channel2` on `/waveform`, `/spectrum`, `/octave`, `/envelope` and `/stream` (more than 2 channels is streamed as a float WAV of the chosen ones); invalid channel = `ChannelError` = 400. The choice is saved in the setup file (`files[].channels`), in the IndexedDB copy (`recordChannels`) and written to the export metadata (`channels` in `MetaRequest`). Memory counts every channel (`data.nbytes`).
- **Keyboard shortcuts** (Post-Processing only): `hooks/useShortcuts.ts` applies the pure decision in `utils/shortcuts.ts` (tested by `dev-tests/test_shortcuts.js`): Space, ←/→, V, M, C, Esc, `?`, Ctrl+Z / Ctrl+Shift+Z (#57, the only Ctrl keys) (help window `components/ShortcutsHelp.tsx`, list = `SHORTCUT_GROUPS`, PT/EN keys `sc.*`). Rules: nothing while typing, with a dialog open or with Ctrl/Alt/Cmd; A, B and 1-8 belong to the player. A new shortcut goes in `actionFor`, `SHORTCUT_GROUPS`, the `sc.*` texts and the Documentation table.
- **Sessions** live in memory and in `tmp_sessions/` (ephemeral on Render: lost on restart; the browser keeps a copy of the uploaded files and restores them).
- **Address** (#385): https://pysqa.com (www redirects). `pysqa-web.onrender.com` serves the same app with **no redirect** (IndexedDB and
  localStorage are bound to the address): `components/MovedNotice.tsx` shows there only; the canonical link is set per route on the public hosts
  by `Layout`. Pure rules in `utils/siteAddress.ts` (`dev-tests/test_site_address.js`).
- **Phones** (#97): Post-Processing and Audio Preparation scroll as one column on a phone (the player `sticky bottom-0`); from sm up each panel
  fills the window as before. A chart's phone height comes from `.plot-box` / `.plot-fill` (`index.css`), never from what is left over: a view with
  a controls row puts them above a `plot-box`. `components/Plot.tsx` adapts every chart under 640 px (`forPhone`: at most 6
  ticks on a numeric x axis; named categories untouched) and wraps it in `PhonePlot` (#341): touches reach Plotly only after the button under the
  chart (Plotly cancels every touch otherwise and the page does not scroll), the mode bar sits in that row; **a view is never a scroll area of its own on a phone**. Check a layout change at 390 × 664 (iPhone 13) as well as at 1440.
  **Recording on iOS** (#104): every iPhone browser is WebKit; `RecordingPage.armStream` creates and resumes the `AudioContext` inside the tap,
  before awaiting `getUserMedia`, and uses the hardware rate there (`utils/micAccess.ts`, `dev-tests/test_mic.js`); each step goes to the event log.
  **Multichannel recording** (#148): channel mode mono / mix / multi (2-8); the worklet takes `processorOptions.channels` and sends `{data, more[]}`
  chunks and `peaks[]`; `utils/multichannel.ts` (pure: join, WAV, average, `bakeCalibration` = one file calibration C = max c_k, channel k × c_k/C,
  uncalibrated channels untouched; calibration of channel k > 1 kept under `channelKeys`); the wizard measures one channel through a splitter and,
  while monitoring, uses the page's stream (`stream` prop, not stopped on close). `dev-tests/test_multichannel.js`, `test_worklet.js`. Plan for hardware: #158, #159.
  **What a phone is** (#347): narrower than 640 px, or on its side (under 1024 × 480); `utils/phone.ts` (`PHONE`, `isPhone()`), the raw `sm` screen of
  `tailwind.config.js` and two media queries of `index.css` hold the same limits (`dev-tests/test_pp_usability.js`): never write `max-width: 639px` elsewhere.
- **Charts that hide lines** (#344): `peak_freqs` of a reduced spectrum = the line of each maximum (draw and read with it, not `freqs`); the
  spectrogram draws `utils/poolRows.ts` (loudest line per pixel row). `Plot.tsx` gives each figure a new `datarevision` (#343: without it Plotly
  redraws markers over a placeholder axis range).
- **Font.** Inter is served by the site (`src/fonts.css`, files in `assets/fonts/`, OFL licence there): no Google Fonts or other font CDN
  (the privacy policy says so; `test_home.js` checks it).
- **Font sizes.** The root font is 13px (`index.css`), so Tailwind's rem sizes shrink: `text-xs` is fixed at 11px in `tailwind.config.js` (it was 9.75px). Use nothing below 11px for text (10px only for the equalizer band labels, 28px columns); Plotly fonts in the app ≥ 10. Report charts are drawn at the report's column width (`CHART_WIDTH` 720 in `api/report.ts`) so their fonts are not scaled down.
- **Shared UI pieces** (`components/ui/`, #84): `Card` (rounded-xl, border, `bg-surface`, title and a right slot; every chart area uses it), `Chip` (status pill: neutral/ok/fail/warn/accent), `InfoTip` (the "i" button; popover in a portal so a scrolling panel never clips it). Section labels use the `.eyebrow` class (`index.css`). `EmptyState` (the "Start here" card of an empty page: title, three steps, actions, note, drop; `components/ImportCallout.tsx` wraps it with a file picker). Rule: an explanation longer than about one line goes in an `InfoTip`, not as fixed text; a new panel uses `Card`; a page with nothing loaded uses `EmptyState`. **Waiting (#103):** an action the user must wait for (upload, processing, project, report, export...) calls `useBusyWhile(busy, t('busy.*'))` (`store/useBusy.ts`), which dims and blurs the page with the working cube (`components/BusyOverlay.tsx`, once in `Layout`, after 250 ms, a modal dialog so shortcuts stay off); a calculation in a panel (metric, chart) shows `BusyPanel` / the cube in `MetricProgress` and registers with `{ blocking: false }` (page stays usable, Cancel works; the header cube works for any task). Texts `busy.*` in `locales/*/busy.ts`. Texts `ui.*`, `plot.card.*` in `locales/*/ui.ts`.
- **Light and dark theme** (#56): every Tailwind colour is a token, `rgb(var(--c-x) / <alpha-value>)` in `tailwind.config.js`, with the dark
  values on `:root` and the light ones on `html[data-theme=light]` in `index.css` (RGB channels). Preference System/Light/Dark in `store/usePrefs.ts`
  (`useTheme()` = the theme drawn now), applied before the first paint by the script in `index.html`; `components/ThemeSwitch.tsx` in Settings
  and the phone menu only. Text is `text-fg` / `text-fg-soft` / `text-muted` (never `text-white`; on a coloured fill `text-dark`); tints
  `bg-fg/5`. Charts keep the dark-theme colours in code: `components/Plot.tsx` maps every figure with `utils/chartTheme.ts` (`LIGHT` table,
  `FILE_COLORS_LIGHT`, `themeColor`), HTML that repeats a curve colour uses `useThemeColor()` (`hooks/`; `useCompare` colours are already
  themed), canvases call `themeColor` at draw time, SVG uses `rgb(var(--c-x))`. A new chart colour goes in the `LIGHT` table (>= 4.5:1 on white).
  `dev-tests/test_theme.js` fails on `text-white`, untokened Tailwind palettes, `-[#hex]` classes and hex outside the chart/canvas files;
  `test_chart_theme.js` checks the table and the light file palette. Check a screen in both themes.
- Colours: teal `#50b89e` time domain / primary, orange `#ed693b` frequency domain, amber `#ffa94d` envelope. These are the dark-theme values; the light theme deepens them (`#267461`, `#c4511f`, `#a8650f`). `tailwind.config.js` lists every `amber` shade in use as a token (DEFAULT is the envelope colour); a shade not listed falls back to Tailwind's own and ignores the theme (`test_theme.js` fails).

## Accounts database (#377, #378)

Optional sign-in; **no analysis may ever depend on it** (no `DATABASE_URL` = off, as in a local install; database down = analyses
work, `/api/health` ok and quick, startup never waits). `backend/accounts/`: `db.py` (psycopg 3 + a pool of 4; `start()` connects and
migrates in a background thread that retries; `available()`; `connection()` = one transaction with a statement timeout, raising
`DatabaseUnavailable` at once while not ready; psycopg is imported only with `DATABASE_URL`), `migrate.py` + `migrations/NNNN_name.sql`
(plain SQL, no ORM, no BEGIN/COMMIT; advisory transaction lock; **never edit a released file, add the next number**), `contract.py`
(the pydantic models, error codes and the documented paths of `/api/auth/*`, `/api/me`, `/api/me/items`; change
it there first). Tables: `users`, `identities` (key provider + subject; **never find or merge accounts by e-mail**), `auth_sessions`
(SHA-256 of the token only), `consents`, `saved_items`; deleting a user cascades. **Never store audio, results, passwords or IP
addresses**, and never log `DATABASE_URL`. `/api/health` → `accounts {configured, state}` (last known, no query). Steps for the host:
`docs/DEPLOYMENT.md`. `dev-tests/test_accounts_db.py` needs `PYSQA_TEST_DATABASE_URL` for the migration and reconnection checks
(skipped locally without it, required in CI, which runs a Postgres service).

## Accounts (#377, #380; optional)

`backend/accounts/` (`contract.py` = the API specification: change it first) with `routers/auth.py` and `routers/me.py`. Off without
`DATABASE_URL`; **no analysis depends on it**. Rules for any account route: `APIRouter(route_class=web.AccountRoute)` (no-store,
503/401/403 codes, crashes logged without their message), `Depends(web.require_same_origin)` on every change, plain `def` (DB work off
the event loop), the user from `signed_in(request)` and every query filtered by it; psycopg only imported inside functions; never log
tokens, codes, e-mails or names. An account is (provider, subject), never an e-mail. **Only Google exists** (`accounts/google.py`:
OpenID Connect, code + PKCE, registered in the lifespan only with `PYSQA_GOOGLE_CLIENT_ID` and `_SECRET`; without them
`configured()` is empty and the site shows no sign-in; Microsoft is not built, and its subject must be `tid` + `oid`, never `sub`).
A provider says where it works (`serves(host)`: `PYSQA_CANONICAL_HOST`, default pysqa.com, and this machine, because only that
callback is registered; elsewhere no sign-in and tools open) and whether it answers (`reachable()`); use
`providers.offered(host)`, not `configured()`, for anything a person sees. Cookies are `__Host-pysqa_session` / `__Host-pysqa_login`
(unprefixed only on this machine over http). The simulated provider is `dev-tests/fake_provider.py`, registered only by the tests
and by `dev-tests/dev_accounts_server.py`: never load it from `backend/`; `dev-tests/fake_google.py` is the local stand-in for
Google's endpoints (`dev-tests/test_google_signin.py`: every check of the ID token has a case there).
`accounts/policy.py` `PRIVACY_VERSION` = the one of `frontend/src/utils/privacy.ts`. Test: `dev-tests/test_accounts_api.py` (real
Postgres). An unknown `GET /api/...` is a JSON 404 (before the SPA fallback in `main.py`).

**Tools that need a free account** (#382): the one list is `ACCOUNT_TOOLS` in `accounts/gating.py` (Batch flow, modal analysis,
Vold-Kalman); a route names its tool (`gating.require(tool, request, only_examples)`, or `gating.Gate` for several inputs) before any
calculation, on the very object it computes. Refusal = 401 `account_required` (contract.py). **Fail open**: no provider at this
address or Google not answering, no database,
database down/slow/erroring => allowed; the database is only asked when the answer is not already "allowed". Example files need no
account, recognised **by content** (`utils/example_content.py`: sounds by their decoded samples, since libsndfile stamps the time into
float WAVs; measurement records by their bytes). `AudioEntry.sources` (fingerprints of the uploads a file was made from) and
`frf_service.Channel.source` are set by the server only; **a new way of making a file from others passes their `sources` in
`_derive(..., mixed_with=)`** (also anything the person uploaded, like an Audio Preparation response), and a new System Analysis
calculation reads its data through `get_channel`. A new example goes in the modules those fingerprints come from (a sound: `samples()`).
A new route that runs a gated calculation calls the gate. Test: `dev-tests/test_accounts_gating.py`.

## Listening test (Phase 3C)

Page `/listening-test` (`pages/Jury/`, side menu below Audio Preparation, Documentation page `listening-test`). **Nothing goes to the server**: tests (with the stimuli, base64) and answers live in IndexedDB (`storage.ts`, database `pysqa-jury`); the test file is `.pysqa-teste` (JSON, `JURY_FORMAT_VERSION`); XLSX is written in the browser by `utils/xlsxLite.ts` (stored ZIP), CSV by `csvFromColumns`. Pure parts: `model.ts` (seeded trial order, validation, ear level = fs_db_spl + RMS dBFS + 3.01) and `juryStats.ts` (Bradley–Terry by MM, bootstrap CI over listeners with ≥ 3, Kendall ζ/u on first presentations, W with ties, Student CI cut at the ends of the scale; #331: `agreementP` = p of u, exact by convolution or chi-square, Friedman from W, `side` = binomial test of the first sound), tested by `dev-tests/test_jury.js` against scipy. Decisions are in issue #25 (lab only, flag ζ < 0.5 without excluding, level shown but not required). A test with answers is locked (copy to edit). **Batch > Jury and regression** (#27): `pages/Batch/jury.ts` (pure: scores from a test or a CSV, ln π by default for paired, name matching) puts a `jury` column in `useBatchTable` (store `batchJury`, this session only); `useJuryRegression` + `utils/regression.ts` (OLS with p, CI, VIF, PRESS/Q², checked against statsmodels in `test_stats.js`, reference script `dev-tests/ref_regression.py`) feed `JuryPanel.tsx` and the XLSX sheet; *Save as a model* writes a `BatchModel` whose `stats` keep each metric's statistic (`modelInput` in `utils/batchModels.ts`).

**Levels and order of the test** (#329, #330): `stimulusLevels.ts` (pure) measures each sound when it is added (`rmsDbfsA`, `maxDbfsA` = A-weighted maximum in 125 ms, `edgeDb`; absent in older files);
`levelRisk` uses the maximum, `referenceDbfs` = the 1 kHz tone as loud in dB(A) as the loudest sound, used by the volume page (now before the headphone check) and by the
check. `Player` fades 15 ms on stop or replace, never at the natural end. `familiarize` (on in new tests, off in older files): `FamiliarStep`, order `familiarOrder(n, seed)`; practice draws without replacement.

## Buttons and tips (#114)

An icon-only button (or link/label) carries both `title` (the tip) and `aria-label` (its name); `dev-tests/test_touch_tips.js`
fails otherwise. On touch screens `components/TouchTips.tsx` (once in `Layout`) shows the `title` after a ~0.45 s rest of the finger and
swallows the click that ends it. Portuguese texts use the Portuguese page names of the menu (checked by the same test).

## Errors say the next step (#117)

An error shown on screen goes through `messageOf(e)` (`api/errors.ts`), never `e.message` (`dev-tests/test_error_help.js` scans for it;
logs and the browser's microphone reason are the exceptions). `errorText(res)` keeps the server's sentence for 4xx and adds the next step
for a crash, a proxy page or invalid values (`utils/errorHelp.ts`). A new backend message names the problem **and** what to do
(`msg(pt, en)`); a file filter reports what it leaves out (`reportRejectedFiles`). Texts `err.*` in `locales/*/errors.ts`.

## Notices and event log (#82)

Every notice box goes through `components/Notice.tsx` (`id`, `signature` = what it says now, `tone`, `hideable` for informative ones): × closes it
for the tab (`store/useNotices.ts`, sessionStorage; back when the signature changes), *Don't show again* hides it in this browser, Settings bring
them back. **A new notice uses `<Notice>`, not an amber box** (`test_event_log.js` checks the Batch page). Not converted: action panels
(`FitNotice`, `FitPlan`), `StatusBanner`, form validation. The event log is `store/useEventLog.ts` (localStorage `pysqa.log`, 500 events;
pure part `utils/eventLog.ts`): `errorText` logs every server error, `useToast.add` every toast, `fetchMetric` every calculation (value and
time), `useBatchRun` the Batch summary, `http.ts` the cold start, and `window` error/unhandledrejection. Window:
`components/EventLog.tsx` (opened from the menu, whose button carries the unseen badge; rendered once in `Layout`; `useEventLog.setOpen` opens it from a notice). A bug report attaches it while its box is
checked (`log` in `routers/feedback.py`, max 20 000). Texts `notice.*`, `log.*` in `locales/*/eventlog.ts`.

## Tutorial cards (#112)

The first visit to each tool page opens a short animated deck (`components/TourCards.tsx`, opened by `TourHost` in `Layout` once no modal
dialog or blocking task is on screen; *Tutorial of this page* in the menu opens it again). Steps are data in `utils/tours.ts`
(pure; `dev-tests/test_tours.js`: every tool page has 3-6 cards, PT/EN texts, title ≤ 40 and text ≤ 200 characters); memory in
`store/useTours.ts` (localStorage `pysqa.tours`: seen ids, `off`), Settings turn them off or reset them. Texts `tour.*`, `set.tours*`
in `locales/*/tours.ts`. **A new tool page gets a tour there.** Playwright checks of a page must set `pysqa.tours` to `{"off":true}` first or
close the deck.

## Tabs of Post-Processing (#336, #337)

Three tabs above the chart (`PostProcessingPage`, `.main-tabs`): View (the views, `ChipRow`), Metrics and Process. The open tab is derived
from the store by `onMetricsTab` (`utils/ppTabs.ts`, pure: the transitions too), so whatever sets a view or a metric (examples, paths,
set-up files) moves the tab by itself; `openViews` / `openMetrics` come back to `lastView` / `lastMetric`. `utils/metricCatalog.ts` (pure) =
groups and recent metrics (localStorage `pysqa.recentMetrics`); `components/MetricPicker.tsx` = the rows of the tab and the catalogue shown
while no metric is chosen; `MetricOptions.tsx` = field type, precision and binaural of the metric that uses them (also in the Orders charts, whose
drop-down is still `MetricSelector`). Names and descriptions `mc.*` in `locales/*/metrics.ts`. **A new metric goes in a group there**, with its
three texts (`dev-tests/test_metric_tabs.js`). **Process**: `processOpen` covers the tab under it (`currentTab`); `components/ProcessPanel.tsx`
(tools `PROC_TOOLS`, settings kept for the visit) with the before/after preview of `utils/processPreview.ts`, which repeats the server's formulas and is
checked against them by `dev-tests/test_process_preview.py`: **a change in `processing/filtering.py` or `windowing.py` goes there too**. Tool `fade` (#372): `POST /api/processing/fade`, ramps in ms at the ends of a stretch (`fade_window`, shared with the flow's Tukey block). The files
carry `history` (`_derive`'s `step`, returned by the processing endpoints and `/audio/list`), shown in `AudioList`. **Phones** (#338):
`components/FileSwitcher.tsx` (button with file A, bottom sheet) replaces the button of the side panel, which opens from the sheet.

## Learning paths (#118)

Documentation > Learning paths (`/docs/trilhas`, `pages/Docs/TrailsDoc.tsx`; also a button on the empty Post-Processing page). Paths are
data in `utils/trails.ts` (pure, PT/EN texts inline like the glossary): each step has a `check` read from the store (files of a site
sound open, calibrated, view, metric on screen, compared, Δ, a Batch run), an optional `action` for *Do it for me* (`api/trailActions.ts`,
the same calls as the buttons; a sound already open is reused) and optional questions (`quiz`, the first answer counts, explained).
The panel `components/TrailPanel.tsx` (once in `Layout`, not modal; folded on phones) keeps a step ticked once seen done
(`store/useTrails.ts`, localStorage `pysqa.trails`); tours stay closed while a path runs. Sounds are named by their served file names
(`soundFiles`). `dev-tests/test_trails.js` follows every path with *Do it for me* on a simulated store and checks sounds, metrics,
glossary ids, texts and the banned words. Texts `trail.*` in `locales/*/trails.ts`. **A new path step needs a check the site can see**
(or `manual`).

## Audio Preparation chain (#31)

*Save chain* / *Open chain* (`pages/Auralization/ChainMenu.tsx`) write a JSON `pysqa-aural-chain` (pure part `utils/auralChain.ts`: uploaded assets by
name, synthetic room by its parameters, `RANGES` = the server schema, `AURAL_CHAIN_FORMAT_VERSION`); `chainIO.ts` applies it and keeps the last chain
in localStorage `pysqa.auralChain`. A render with a level is calibrated at the ear: `calibration_pa = full_scale_pa(fs_db_spl)` (`auralization/level.py`),
returned as `calibration` and listed by `/audio/list` (`sensitivity_mv_pa`, `fs_voltage`, which `syncFiles` prefers). `dev-tests/test_aural_chain.js`.
The room in use is `synthUsed` (store), `synth` is only the form (#351). **Room + HRTF** (`_environment_filters`): direct part of the response convolved with
the HRIR, tail through `hrtf.diffuse_filters` (diffuse-field magnitude of a measured set, minimum phase, #367) or × `hrtf.free_field_gain` for the head model and sets under 12 directions (#349), arrival = first sample within 20 dB of the peak. `rir.decorrelate` = exact Schroeder
all-passes per ear (#361). A synthetic room is sent as `environment.synth` (`envInUse` in `synthRoom.ts`), made at the audio's rate and recoverable (#362, #365). With
*compensate* the level is measured before the inverse filter (#363); `ear_levels` = left, right (#364). Number inputs use
`components/ui/NumField.tsx` (never clamp on every key, #350). `dev-tests/test_aural_truth.py`: a review finding becomes a case there.

## Accounts in the browser (#381)

Everything depends on `store/useAccount.ts` `status`: `GET /api/auth/providers` is asked once, without blocking, and only an exact enabled
answer turns it `on` (`parseProviders`); anything else (disabled, 503, 404, not JSON, no network) is `off`: **no account UI, no message, no
log entry**, `/account` redirects. New account UI must check `status`. Pure part `utils/account.ts` (`dev-tests/test_account.js`, which holds
the error codes and limits to `backend/accounts/contract.py`); `api/accountApi.ts` (`SignedOutError` on 401); `components/account/`
(`SignInDialog` + `BrandPanel`, `AccountHost` = dialogs and the `?login_error` notice, `ProviderButton`: brand colours, logos
never faded or altered); `pages/Account/`. The hero background of the home page is shared in `components/HeroArt.tsx`.
**Round trip**: signing in reloads the page. `api/resume.ts` writes the stores to IndexedDB `pysqa-resume` before leaving and puts them back
before the first render (`main.tsx` → `prepareAccount`). Snapshots older than
`RESUME_MAX_MS` (nobody came back) are deleted at each start and before saving (`pruneResume`). **A new store with the person's work goes into `Snapshot` there**; component state
is lost, and the dialog's sentence (`acc.dialog.keep*`, chosen by page) only promises what was checked. A recording not accepted
(`daqUnsaved`) blocks signing in. `requireAccount({reason, intent})` + `onResume(kind, fn)` open the dialog and resume after it (#383).

## Saved items of the account (#384)

Batch models, processing flows and preferences (theme, language, start page). Server: `accounts/items.py` + routes in `routers/me.py`
(every statement by the session's user; another's item = `item_not_found`; the user row locked for `MAX_ITEMS`; `revision` conflicts;
the body read by `body_of` with a cap, never whole when too large; depth 32, no NaN/NUL). Browser: `utils/accountItems.ts` (pure:
payload formats, read with `parseModel` / `parseFlow`, sameness, what to offer), `api/itemsApi.ts`, `components/account/`
(`ItemsDialog` from the Flow toolbar, the model editor and the column picker; `SavedList` and `PreferencesCard` in My account;
`OfferDialog`, once per account and browser: localStorage `pysqa.accountAsked` = creation times). **The browser is the default**:
nothing goes or is replaced without the person saying so, nothing local is deleted, and a failure of the account never stops local
saving. Signed out or accounts off: no element. A flow is stored as its file, so it can hold file names (golden part, groups): the
dialogs say so. Tests: `test_accounts_items.py` (Postgres), `test_account_items.js`. **What is stored changes the privacy policy.**

## Privacy policy (#379)

Documentation > Privacidade (`/docs/privacidade`, `pages/Docs/PrivacyDoc.tsx` + `PrivacyDocEn.tsx`, linked from the footer). `utils/privacy.ts`:
`PRIVACY_VERSION` (accepted and recorded by the accounts), controller and contact (an empty one makes the page show itself as a draft). **A change in what is stored,
sent or shared** (server, browser, third party, accounts) **goes into both texts and raises the version.** The accounts section says "not yet";
rewrite it when the login ships.

## Tools with a free account, on screen (#383)

The server decides (`ACCOUNT_TOOLS`); the browser asks and reads the answer. `serverError` (`api/errors.ts`) turns the 401 with
`code: account_required` into `AccountRequiredError` (no log, no error toast); `api/accountGate.ts` (`askForAccount`, refreshes `me` first)
shows `GateDialog`; `auto` keys make a calculation that starts by itself ask once, then `AccountNeeded` stays in its place. What goes on after
the sign-in is a `Resume` (`store/useGate.ts`, plain data through `onResume('gate', ...)`), taken by the component that owns the tool. Restore
and projects mark refused files `account` (records kept; `LockedNotice`). Texts `gate.*`; site texts change only when `status === 'on'`
(`AccountNote`, `home.lead.account`, AboutDoc). **A new gated tool**: add it to `GatedTool`, `EXAMPLES_OF`, the texts and a resume.

## Home page and header (#65)

`/` is `pages/Home/HomePage.tsx` (lazy; `Start` in `App.tsx` sends the first page of a visit to Post-Processing when Settings say so). Cards, steps and quantities are data in `pages/Home/content.ts`; `Art.tsx` draws SVG placeholders until real screenshots (`image` field, `public/home/`). `ValidationShowcase.tsx` (#166) is the validation infographic: counts by area (`AREAS` maps validation groups: **a new validation group goes in an area there**), the DIN 45692 chart and the ISO 532-1 Annex B card, read lazily from `validation.json`. `components/AppHeader.tsx` (tablet/desktop; phones keep their top bar) reads `components/pageInfo.ts` (one entry per page: label, `hdr.desc.*`, documentation link): **a new page goes there and in the side menu**. Settings live in `store/usePrefs.ts` (`html[data-motion=reduce]` stops decorative animation, rules in `index.css`).
**One menu** (#391): the header keeps where you are, the session chips, the page documentation, PT/EN (lg and up) and `components/AppMenu.tsx`
(`HeaderMenu`: gear, or the avatar when signed in, with *Sign in* beside it; `PhoneMenu` = the same entries): My account,
`SettingsPanel.tsx`, shortcuts, tutorial, event log, sign out. A new global action is an entry there, not a header button. Texts in `locales/*/home.ts`. `dev-tests/test_home.js` checks routes, doc anchors, reference sounds and keys.

## Order and RPM analysis (#45, stage 1)

View `orders` of Post-Processing (`components/plot/OrderView.tsx`, settings `OrderSettings` in `plot/Settings.tsx`, store `orderParams`,
texts `ord.*` in `locales/*/orders.ts`), one file (A) on its metric channel. `GET /api/audio/{s}/{a}/orders` (`services/order_service.py`)
on `processing/order_analysis.py`: RPM from a tachometer channel (Schmitt trigger, one value per revolution, intervals > 20 % off the
running median dropped) or from the sound (Viterbi ridge of a named order in [rpm_min, rpm_max]); RPM × frequency (Hann STFT binned
by RPM step); RPM × order by angle resampling (spr up to 4096, low-pass at 0.45·spr·rpm_min/60 before it, cells above it left empty),
blocks of 1/Δorder revolutions; a cut = its line and the two next / ENBW (exact on a line), so cut orders must sit on a line and
pairs < 3 lines apart are flagged (`close_cuts`). A cut above `max_order` raises it for that run (`max_order_raised`, #144); with the RPM from the sound, a pulse-train channel (`oa.looks_like_tacho`) comes back as `rpm_info.tacho_suggest` and the summary offers it. Levels dB SPL or dBFS (0 dBFS = full-scale sine). `dev-tests/test_orders.py`,
validation group "Order analysis". Stage 2 (metric × RPM): a fifth chart of the view with its own metric selector (store `orderMetric`: choosing
the sidebar metric opens the metric view), its `time_data` (`fetchMetric`, same section and channel)
grouped by the RPM steps in `utils/orderMetric.ts` (pure; energy mean for dB units; `dev-tests/test_order_metric.js`), also an export sheet.
Stage 3 (Vold-Kalman): `processing/vold_kalman.py` (one order's complex envelope, (I + r²DᵀD)z = y·e^{-jθ} solved banded after
demodulating and decimating to ~40·B samples/s; r from the -3 dB bandwidth B; 1 or 2 poles; orders one at a time, not jointly),
`compute_vold_kalman` (levels every 10 ms and per RPM step, the first and last 1/B s and the span before the first tacho pulse
left out of the steps) on `GET .../orders/vk`, and `vold_kalman_data` on `POST /api/processing/order-filter` (a derived file with
only the cut orders or without them, every channel but the tachometer's). Chart `vk` of `OrderView`, settings `vk_bandwidth`,
`vk_poles` in `orderParams`; `dev-tests/test_vold_kalman.py`, five validation cases. Stage 4: joint extraction (default, `vk_joint`):
`vk.joint` = block Gauss-Seidel over the single-order solver (each order on the signal minus the others, stop at a change of 0.5 % of
the signal RMS, at most `VK_MAX_SWEEPS` = 12; order signals kept as float32, envelopes handed to a callback in the last sweep); time
checked as orders x 12 solves (`TIME["vold_kalman"]` is per solve), memory x (1 + 0.25 per order). Two more validation cases.
Stage 5 (metrics of the orders): `vold_kalman_split` on `POST /api/processing/order-split` (one derived file per order and
one with the rest, from one extraction; `_vk_parts` is shared with `vold_kalman_data`, which takes `vk_keep` so a part is recorded
for recovery as an `order-filter` step and remade bit for bit); chart `parts` of `OrderView` (`components/plot/OrderParts.tsx`:
the metric `orderMetric` on the whole file and each part, bars or × RPM; store `orderSplits` keyed by `splitKey`). The seven
chart buttons become a `<select>` on phones.

## MDOF modal analysis (#50)

System Analysis view `mdof` (`pages/SystemAnalysis/ModalPanel.tsx`, lazy; pure part `utils/modal.ts`, `dev-tests/test_modal_ui.js`; texts
`md.*` in `locales/*/modal.ts`). Backend `processing/modal.py` (NumPy only): pLSCF (right matrix-fraction, z-domain basis, reduced
normal equations, block companion), stabilization codes o/f/d/v/s against the previous order (1 % frequency, 5 % damping, MAC 0.98 of
the participation vector; one reference: f+d = s), `suggest` (columns stable in ≥ 4 orders), LSFD with upper/lower residuals and
tied conjugate residues, rank-one SVD for shapes and participation, MPC, MAC, and the simulated chains (`chain_system`,
`exact_modes`, `receptance`) the tests and validation use. `services/frf_service.py`: `_curves` (every FRF with its (row, reference)
pair; several `excitations` = multiple-input H1 by `_mimo_spectra`, multiple coherence, H1 only, impact refused), `_matrix` (rows ×
refs × lines as receptance when the response type is known; UFF FRFs pair by `node`/`ref`), `modal_stabilization`, `modal_fit`
(exponential window: the diagram shows λ + k, the fit runs with λ − k on the windowed FRFs), `export_uff` (pyuff 58 + 55; points
without a node 1, 2, … +Z, references 1001, …). Caps: 64 rows, 8 refs, order 80, 4000 lines in the diagram. Store
`useFrfStore.excitations[]` (was `excitation`) and `modal {maxOrder, stab, picked, fit}`. `dev-tests/test_modal.py`, validation
group "Modal analysis (pLSCF)".

## Undo / redo of processing (#57)

Every processing request goes through `remember` in `api/processingApi.ts` (`post` and `splitOrders`), which pushes a step (files with the
path and body that remake them) on `store/useUndo.ts` (tab memory; pure part `utils/undoStack.ts`: push, afterUndo/afterRedo, prune,
describe; `dev-tests/test_undo.js`). `api/undoActions.ts` deletes the files on undo and re-posts them with the same `new_audio_id` on redo,
restoring calibration and channels; `components/UndoBar.tsx` (toolbar) and Ctrl+Z / Ctrl+Shift+Z in `utils/shortcuts.ts`. **A new processing
endpoint must go through `post()` (or call `remember`) to be undoable.**

## Spectrogram cursors (#55)

A click on the spectrogram places cursor 1, then 2, alternately (`utils/tfCursor.ts`, pure: nearest cell, log snapping on a log axis,
Δ in s, Hz, octaves and dB; `dev-tests/test_tf_cursor.js`); `components/plot/TfCursorBar.tsx` is the readout under the chart. With
compared files the other files' spectrograms are fetched one at a time once a cursor exists, and the table reads each at the same point.

## Comparison of files

The store keeps `selectedId` (A, the reference) and `compareIds` (up to 7 others: `MAX_COMPARED_FILES = 8` counts A), `deltaMode` ("Δ vs A") and `resultCardOpen` (card fold, folded on phones by default). `hooks/useCompare.ts` gives
the list with letter, colour and dash per file (`utils/compare.ts`: palette `FILE_COLORS`, CVD-checked; resampling and delta helpers; `listenIndexForKey`); `hooks/useMultiFetch.ts` fetches one request per file
(metrics: at most 2 at once, the server has one compute slot); each view overlays the files, `components/plot/compareParts.tsx` has the legend row. Delta: dB difference for levels; for metrics, the time curve
resampled on A's time axis and specific curves on the Bark axis (no delta for stem plots). Exports merge one column per file (`utils/mergeSheets.ts`); the saved configuration has `compare {reference, others, delta}` (old
`compareName` becomes a list of one). `AudioPlayer` has one button per file (keys A, B, 1-8). Tests: `dev-tests/test_compare.js`, `test_config.js`, `test_stats.js` (Node, bundled with esbuild by `dev-tests/ts_load.js`).

## Report (#52)

*Export > Report* (Post-Processing) and *Report* (Batch) make one self-contained HTML file in the browser, or a PDF file (#101: `utils/reportPdf.ts` lays the same `ReportDoc` out with jsPDF + jspdf-autotable, MIT, A4, real text, tables continued with their header, "Page x / y"; font DejaVu Sans cut to Latin/Greek/symbols in `assets/fonts/` with its licence; loaded lazily, `test_report_pdf.js`); *Print* is still the browser's print dialog of a hidden iframe. `utils/report.ts` is pure (HTML with inline CSS, `lightFigure` redraws a Plotly figure for white paper, `isSafeImage` lets only PNG/JPEG/GIF/WebP data URLs in: no SVG, no links), tested by `dev-tests/test_report.js`; `api/report.ts` collects the data (`buildExport`, `fetchMetric`, `fetchMetadata`; Batch: `batchTable`/`batchMeta` of `exportBatch.ts`, the same values as the XLSX) and captures the charts under `[data-report-root]`; `components/ReportModal.tsx` is the dialog (author, organisation, logo kept in localStorage `pysqa.report`). Texts `rep.*` in `locales/*/report.ts`.

## Sensor library (#401)

One saved item per account (kind `sensors`, name `default`, migration 0002; `accounts/sensors.py` validates what is stored), read and written by
`store/useSensors.ts`; pure part `utils/sensors.ts` (`dev-tests/test_sensors.js` compares the server limits). **A sensor only fills the fields**:
the calculation takes the number as if typed. A calibrated file keeps a copy (`sensorUses`; `currentUses` drops it when the calibration differs;
calibrations change through `setCalibration`, and processing copies with `copySensorUses`), saved in the recovery record, the project
(`files[].sensors`) and, through `withSensors` (`api/sensorMeta.ts`), the export metadata and report. System Analysis: `params.calibration` per
channel, applied by `frf_service._calibrated` (time records without unit or in V only, and
never a channel whose name ends in a physical unit, "Força (N)": `nameHasPhysicalUnit` = `_name_has_physical_unit`, same list). UI: `components/sensors/`.

## Project file (#53)

*Save project* / *Open project* (`components/ProjectMenu.tsx`, in *Analysis setup* and on the empty Post-Processing screen). A `.pysqa` is a stored ZIP: `project.json` + `audio/<id>.<ext>` (optional). `project.json` = the set-up of `buildConfig`, the files as recovery records (uploads; processed files as their endpoint + body, remade from the parent), calibration/section/channels, `selected`/`compare` by id, the metric results of the view cache (`cachedMetricResults`, key `detail` of `fetchMetric`) and `batchResult`/`batchJury`. **File ids are kept**, so results and Batch rows stay attached. Opening (`api/project.ts`) deletes the session's other files, writes the records into IndexedDB (`importRecords`), uploads with `restoreRecords(..., blobOf)`, `syncFiles()`, `applyConfig(cfg, {calibrate: false})` (`api/applyConfig.ts`, shared with the `.json`), then seeds the cache (`seedMetricResult`). Everything read is checked in `utils/project.ts` (`parseProject`: safe ids, derived paths only `/api/processing|auralization/...`, result keys, parents first, archive paths), tested by `dev-tests/test_project.js`. `PROJECT_FORMAT` goes up when the format changes; a newer file is refused.

## Version and provenance

- **One version, one source:** `backend/version.py` (`__version__`). `GET /api/version` (and `/api/health`) return it with the library versions (`utils/provenance.py`);
  the frontend reads it from there (footer, Documentation "About"). `frontend/package.json` and `package-lock.json` carry the same number: `dev-tests/test_provenance.py` fails when they differ. Bump all together.
- **Every export carries provenance:** XLSX gets a "Metadata" sheet (`routers/export.py`, `meta` in the request), CSV starts with `# label: value` lines (`POST /api/export/metadata` for Post-Processing; `provenanceLines` in `api/provenance.ts`
  for the FRF and Recording CSV). The server writes versions, UTC date, file, fs, channels, calibration and the standard of each metric (`METRIC_STANDARDS`: **add the new metric there**); the browser adds section, field type, statistic, spectrum parameters.

## Metrics (keys of `_dispatch_metric` in `services/audio_service.py`)

| Key | What | Where it comes from | Field type |
|---|---|---|---|
| `loudness_zwk` | Loudness ISO 532-1 (stationary global + time-varying curve at 48 kHz) | MoSQITo | yes |
| `loudness_ecma` | Loudness ECMA-418-2 | Sottek Hearing Model: `ecma_fast/` lean copy, then the package, then MoSQITo | yes |
| `sharpness_din` | Sharpness DIN 45692 (own specific curve, global from MoSQITo) | `psychoacoustics/sharpness_din.py` | yes |
| `sharpness_aures`, `sharpness_bismarck`, `sharpness_fastl` | Same, other weighting g(z) | `psychoacoustics/extra_metrics.py` (MoSQITo) | yes |
| `roughness_dw` | Roughness Daniel & Weber; global is the 90th percentile | MoSQITo | no |
| `roughness_ecma` | Roughness ECMA-418-2 | `ecma_fast/roughness_exact.py` (same results as the package, ~6 MB instead of ~110 MB per second of audio and 2.4x faster, #46), then the package | yes |
| `fluctuation_ecma` | **The only fluctuation strength** (the in-house model `fluctuation_strength` was removed in 0.3.0, see below). ECMA-418-2 clause 9 (vacil), global = 90th percentile; NumPy port of ecma418-torch (MIT, keep the notice in the file header); uses the reference-code parameters (newton_cap 0.2, require_fundamental), not the printed ones; needs ≥ 1 s; on Render ~10 MB and ~2 s per second of audio (about 30 s fit on the site) | `psychoacoustics/fluctuation_ecma.py` | yes |
| `tonality_ecma` | Tonality ECMA-418-2, Exact and Fast precision | `ecma_fast/tonality_exact.py` (same results as the package, a sixth of the memory) | yes |
| `ipm` | Impulsive Prominence Metric: Henrique's own work (thesis, 2024), rewritten in October 2026; the previous version is `mpi_legacy.py` | `psychoacoustics/mpi.py` | no |
| `tnr_ecma`, `pr_ecma` | Tone-to-noise and prominence ratio, ECMA-74 Annex D, stem plot. MoSQITo's method with two fixes (tone level = sum of its peak lines; bands summed over the whole spectrum, not cut at 89.1 Hz); validated against tones in white noise (#35); `global` = the largest tone, prominent or not (None with no tone; #145), `max_tone_hz`, `prominent_any`, `total_prominent` = the energy sum of the prominent tones (the former global), `criterion` = the Annex D limit drawn as a dashed line; the PR neighbour-band edges (D.10) are not yet checked in the standard's text | `ecma74_tonal.py` via `extra_metrics.py` | no |
| `sii_ansi` | Speech Intelligibility Index, ANSI S3.5-1997 one-third octave procedure (written from the standard; MoSQITo's mixed band and spectrum levels, #36), noise = the recording (spectrum level = mean Welch PSD per band), speech = "normal" standard spectrum, normal hearing; checked against the ASA reference program cases; needs a **calibrated** file and fs ≥ 16 kHz | `sii.py` via `extra_metrics.py` | no |
| `level_laf`, `level_las` | (uncalibrated: dBFS by `level_to_dbfs` in `compute_metric`, #345) Sound level meter IEC 61672-1: A weighting (exact, zero phase) + exponential time weighting F (125 ms) / S (1 s). `global` = LAeq; `time_data` = LAF(t)/LAS(t) every 10 ms (so the series statistics are L5…L95); `x_axis`/`y_axis` = statistical distribution (L1…L99, `plot_type: line`); `interval` = LAeq per 1 s (0.125 s under 5 s), drawn as steps; `levels` = laeq, lceq, lzeq, lmax, lmin, l5…l95, lcpeak, lzpeak, sel. Max from every sample; min and LN skip the first 5τ; curve, min and LN floor at −20 dB (digital silence). The stats table hides the arithmetic mean of dB | `psychoacoustics/levels.py` | no |
| `tonality_aures` | Aures (1985) tonality, t.u. (1 kHz 60 dB = 1); 250 ms Hann frames, Terhardt tones + Aures/Hastings narrow-band regions, w_Gr from MoSQITo's ISO 532-1 stationary loudness of each frame with and without its tones (computed 32 frames at a time); global = mean of K(t); stem plot = components of the most tonal frame with their level excess (`y_unit` dB). NumPy port of SQAT `Tonality_Aures1985.m` (GPL-3.0: keep the header notice); resampled to 48 kHz | `psychoacoustics/tonality_aures.py` | yes |
| `tonal_audibility` | Audibility of tones in noise ISO/TS 20065 (written from the standard): 3 s Welch spectra (Hann, 2.93 Hz), iterated masking level L_S, L_G, a_v = −2 − lg(1+(f/502)^2.5), ΔL per tone (stem), global = energy mean of the decisive ΔL of the spectra that have a tone (`None` when none); `decisive`, `n_spectra(_tonal)`. Distinctness criterion (Δf_R) and clause 6 uncertainty not applied; a_v not checked in the full text | `psychoacoustics/tonal_audibility.py` | no |
| `modulation_spectrum` | Modulation depth m per Zwicker critical band (complex demodulation, 4th-order low-pass at CB/2, streamed in blocks) against fm 0.5–300 Hz (flat-top, 4 s blocks). `plot_type: heatmap` with `map {x, y (Bark), y_hz, z}`; `global` = peak of the power-weighted mean over bands (a band at a tone's skirt reads too deep: `band_peak_m` keeps the single-band peak). Not standardized; needs ≥ 1 s; bands 40 dB below the strongest are null. With compared files MetricView draws each file's weighted curve instead of the map | `psychoacoustics/modulation.py` | no |

- **Binaural** (ECMA-418-2 loudness and roughness only, `BINAURAL_METRICS`): `binaural: true` on `/metrics` (and Batch) uses channels 0 and 1 as the ears, combined by Formulas 118 / 112 (`psychoacoustics/binaural.py`, outputs `*_bin` of the reference code); cache suffix `_bin`, time and memory checks count two ears, the result has `ears {L, R}` and `channel_name` "L+R". Store `binaural`, `components/BinauralToggle.tsx`, `binauralFor` in `utils/channelState.ts`. Not saved in the setup file yet.
- **Field type** (free / diffuse) is an option of the Metrics tab passed to the metrics marked "yes"; the list its help prints is `FIELD_TYPE_METRICS` (`utils/fieldType.ts`), checked against the backend by `dev-tests/test_field_type_metrics.py`.
- **Microphone calibration:** the user gives mV/Pa and the full-scale voltage (default 1 V), typed, for all files (and files added later: `calibrateNew` in the store, this session only) or measured from a calibrator recording (`services/calibrator_service.py`, `POST /api/audio/{session}/{audio}/calibrator`: band-pass around the tone, steadiest stretch, sensitivity = V_rms·1000/p_rms; it only measures, `/calibrate` stores). The store keeps `calibrations` (mV/Pa) and `fsVoltages` per file; `api/recovery.ts` keeps both for the restore. Calibrator recordings are files with `role: 'calibrator'` (`utils/fileRoles.ts`): not analysis files, so they never appear in the list, Batch, comparison or exports. Every file in the list shows a `cal X mV/Pa` / `uncal` chip; with several files the panel's main button is *All files* and *This file only* then offers the values to the uncalibrated others (`utils/calibrationMix.ts`, #146; Batch warns on a mix, `test_cal_mix.js`); the result card (`components/plot/ResultCard.tsx`) shows the state, the standard (`/api/version` → `standards`, from `METRIC_STANDARDS`), secondary values and A/B/Δ. Rule: `calibration_pa = (fs_voltage × 1000) / sensitivity_mv_pa`, applied in
  `_calibrated_mono()` before every metric and kept per file in `AudioEntry.calibration_pa` (cached metrics are keyed by it).
- **Statistics** (N5 … N95, `utils/series_stats.py`): only for metrics that return `time_data`.
- **Batch** (own page, route `/batch`, `pages/Batch/`; files, calibrations, sections and options come from the shared store, the last run is kept in `batchResult`): `BatchPage` (layout, selection, sort/rank), `Controls` (the *Columns* row) with `ColumnPicker` (the *Add column* panel; groups, presets and search in `columnGroups.ts`, a new Batch metric must go in a group: `test_batch_picker.js` checks it), `ResultsTable`, `useBatchRun` (the calculations), `useBatchTable` (the table values: the charts, the correlation and the XLSX read them, so they always agree), `exportBatch.ts` (XLSX + `Correlation` sheet), `charts/` (bars, scatter with fit, correlation matrix; lazy, Plotly), maths in `utils/stats.ts` (also the two-sided p-value of r and ρ by Student's t, own incomplete-beta CDF, and the Fisher 95 % interval of Pearson's r, none for Spearman; the scatter line and the matrix hover show them, matrix cells with p ≥ 0.05 are faded, the XLSX Correlation sheet has p and CI blocks) (tested by `dev-tests/test_stats.js` against scipy constants). Any metric, several files, XLSX export, pass/fail limits, and amber annoyance columns:
  More (2010) and Di et al. (2016) (`computeMore`, `computeDi` in `pages/Batch/config.ts`, test `dev-tests/test_annoyance.js`): Zwicker-Fastl plus a tonality term from `tonality_aures`, with N5, R5, F5, K5 (S global); More falls back to Zwicker-Fastl when its root argument is negative; the needs of every model are `ANNOYANCE_NEEDS`.
  `SIL = −25.95 + 10.24·N + 13.29·S + 7.75·R + 0.13·IPM` (thesis regression, fitted on refrigerator sounds; N loudness ZWK, S sharpness DIN, R roughness D&W) and
  `ZWK = N·[1 + √(wS² + wFR²)]`, the Zwicker–Fastl psychoacoustic annoyance with `wS = (S−1.75)·0.25·log10(N+10)` for S > 1.75 and
  `wFR = 2.18/N^0.4 · (0.4·F + 0.6·R)` with F = the **global value of `fluctuation_ecma`** (90th percentile, ECMA-418-2 clause 9; it needs ≥ 1 s of audio and is slower, so for a shorter file or section the ZWK cell stays empty and the panel says why); it uses N5 of the loudness (from the N(t) curve), whatever statistic the loudness column shows. Each Batch column can show the global value, N5, N10 or the maximum (default: global; N5 for `loudness_zwk`; ISO 532-1 recommends N5 for time-varying sounds). **SIL always uses the global values** (`row.raw.<metric>.global`: stationary N, S, R, IPM), whatever the columns show (confirmed by the author: the thesis regression was fitted on stationary loudness N, sharpness DIN, roughness D&W global and IPM); the result header of `loudness_zwk` shows stationary N, N5 and Nmax, with the method (stationary / time-varying N5, default time-varying) in the store and the saved configuration. User-defined weighted models (`ModelEditor.tsx`, `utils/batchModels.ts`) also become columns.

## Uncalibrated files and table limits (#409)

**One guard**, `guardRow` in `utils/targetSets.ts`, for typed limits and an applied set; whatever judges a table value reads its
result (`useBatchTable.judged`: table, chips, bar chart, XLSX, report), never the plain row. An absolute limit does not judge an
uncalibrated value: verdict `unjudged` ("Not judged", reason + how to calibrate), apart from `missing` ("No value", nothing was
computed). A typed limit has no unit: it takes the scale of its column (`dbfsColumn`: a level or flow column whose values are all
in dBFS is judged in dBFS; a mixed batch is not, nor a bound above full scale, `aboveFullScale`, which was meant in dB SPL). Judged without calibration: `LEVEL_INDEPENDENT_METRICS` (`utils/batchLimits.ts`),
measured by `dev-tests/test_level_independent.py` (**a new metric goes there only if it passes; hearing thresholds rule it out**), own
models that only use them, the jury column, flow frequencies / rpm / %; flow columns follow the `calibrated` flag of their own cell
and flow limit columns are the flow's own verdicts (`need_cal`).

## Target sets (#402)

A product's limits, kept as **one saved item per set** (kind `targets`: names unique per kind, per-set revisions, long masks fit
in 256 KB) or a `.pysqa-metas` file (format `pysqa-targets`). Pure part `utils/targetSets.ts` (`dev-tests/test_target_sets.js`),
checked again on the server (`accounts/targets.py`, migration `0003_target_sets.sql`); UI in `pages/Batch/targets/`. A set is
only a source of limits: applying fills `batchLimits` / `batchStats` and `limit` blocks of the flow; verdicts come from
`judgeRow` / `evalLimit`. With a set, every limit of it counts (`fileVerdicts(..., pending)`), also one with no column, of another
scale or of a statistic the metric does not have. Sets hold absolute limits only. The applied set is a copy (store `batchTargets`, set-up and project file; flow blocks
carry `set_*`, `unit`, `x_unit` params); a hand edit shows as modified (`setModified`, `blockModified`).

## Batch processing flow (#174)

Batch > *Processing flow* (`pages/Batch/flow/`, store `store/useBatchFlow.ts` with the flow in localStorage `pysqa.batchFlow`, texts `flow.*` in
`locales/*/batchflow.ts`). Pure part `utils/batchFlow.ts` (`dev-tests/test_batch_flow.js`): a flow = `tacho` + `trunk` (processing blocks) +
`branches` (blocks; an analysis gets the trunk and the processing blocks above it in its branch: `flowJobs`), `jobRequest`, `validateFlow`,
`jobSeconds`, `flowCharts` / `deltaSeries` (overlay, Δ on A's axis), `flowColumns` (single values as Batch columns `flow:<job>:<scalar>`,
kind `flow` in `useBatchTable`), `serializeFlow` / `parseFlow` (`.pysqa-fluxo`, format `pysqa-batch-flow`). Backend: `POST /api/flow/run`
(`routers/flow.py`, `services/flow_service.py`; `dev-tests/test_flow.py`) runs one file, a chain and one analysis in memory on the analysed
channel (the tachometer channel only goes through `trim`), with the functions of the views/metrics on a transient `AudioEntry`, inside
`heavy_slot`; answer = `curves` + `scalars` in one shape; an LRU cache (`_CACHE_MB`) keeps the processed signal per (file, channel,
section, chain). **A new block**: `STEP_TYPES`/`ANALYSIS_TYPES` + `apply_step`/`_analyse_*` in `flow_service.py`, `FLOW_BLOCKS` in
`utils/batchFlow.ts`, texts `flow.block.*`, `flow.desc.*`, `flow.f.*`, and a case in both tests.
Stage 2 (#176): `FlowCanvas.tsx` (lg and up; `FlowEditor.tsx` is the phone list and the *List* choice, localStorage `pysqa.batchFlowLayout`):
`layout()` places the source and trunk on the top row and one row per branch fed by a bus; drag data `application/x-pysqa-flow`
(`{type}` from the palette or `{move: id}`); the inspector reuses `BlockFields` of `BlockDialog.tsx`. The project file carries
`batch.flow` and `batch.flowResult` (read back through `parseFlow` / `parseFlowResult`; absent in older files, `PROJECT_FORMAT` unchanged).
Stage 3 (#177): step `vk` (`_vold_kalman_step` on `order_service.vold_kalman_data`; `step_needs_tacho` makes the router carry the
tachometer for it; `needsTacho` in the browser), `exportFlow.ts` (`flowSheets`, `sheetName`, `flowMeta`, CSV), `flowReportBlocks` /
`buildFlowReport` in `api/report.ts` (also appended by `buildBatchReport` when a flow ran). Shared display helpers (`chartTitle`,
`fileStyle`) live in `flow/labels.ts`, so the report does not load the lazy result view.
**Units and calibration per file** (#180-#182, NVH review wave 1): `weighted_unit` puts the chain's weightings in the level unit
(dB(A), dBFS(A)); every series keeps its `unit` and `calibrated` (`FlowSeries`), `chart.mixed` flags several scales and `deltaSeries`
gives no Δ across scales (reference file selectable); metric scalars keep keys `global`/`n5`/`max` with the metric's symbol as label
(`_STAT_SYMBOL`: LAF5, K5...; `Stationary N`); `rpm_warnings` (tachometer RPM outside the block's range or above 20 000 rpm) and the
analysed-channel = tacho check come back as `warnings` of the answer. Branch names go into the job label (`jobLabel`).
Wave 2 (#183, #186, #187): `_analyse_orders` adds `maps` (`_map`: z[y][rpm], at most `MAX_MAP_ROWS` rows keeping each bucket's loudest
cell) and `info.cut_orders`; `flowMaps` (one colour range per job and map key), `FlowMaps.tsx` + `mapFigure.ts` (shared with the report);
metric block `x_rpm` (+ rpm_source, ppr, ref_order, rpm_min/max, rpm_step) → `_metric_by_rpm` adds a curve `rpm` and `rpm_of_max`;
`flowFit.ts` (`flowMisfits`, `fittedSection`, trims counted) and `sectionFor` in `useFlowRun`; `flow_limit_text` rewrites the limits' hint.
**Batch blocks** (wave 3, #188, #189): block types `stats` and `limit` (group `batch`, `batch: true` in `FLOW_BLOCKS`) sit after an analysis
in a branch (`batchTarget` = the nearest analysis above; `branchOnly`), are skipped by `flowJobs` and computed in the browser by
`utils/flowBatch.ts` (pure: `fileGroups` from `flow.groups` + store `groupEdits` (project `batch.flowGroups`), `seriesStats` /
`chartStats` on the chart's main scale, `deltaToCurve`, `evalLimit` (mask from `parseMaskPoints`, mean ± tol, golden ± tol), `limitColumns`
= `flow:<block>:pass|margin|worst`); the editor's flow is used, so `runSignature` keeps a result current while only those change.
Drawn by `flow/statFigure.ts` (screen and report), verdicts in `FlowLimits.tsx`, columns through `tableColumns` in `labels.ts`.
**Verdict** (wave 5, #198-#208): `fileVerdicts` joins every limit (failed if one failed, passed only if all checked and passed, else
not evaluated); limit mode `value` (`evalValueLimit`, `on_value` + `v_up`/`v_lo` text bounds, `valueOptions`); fail-safe `settle`: a job's
answer `warnings` (all configuration warnings: RPM out of range, also from the VK block through `process(notes)`; analysed channel = tacho)
give not evaluated (`on_warning: fail` = failed), `need_cal` leaves absolute limits on uncalibrated files open, `uncovered` / `outside_fail`
for points outside a mask; a mean limit leaves the file out (`refN`); golden by exact name (`findGolden`, else `ambiguousGolden`). Curves
above `MAX_CURVE_POINTS` carry `full` (up to `FULL_CURVE_POINTS`, bucket energy means beyond) read through `seriesData` by statistics,
limits, Excel and CSV; the drawing keeps bucket maxima. The envelope block is a modulation depth in % (`envelope_depth`). `answer.fitted`
(set by `useFlowRun`) marks cells on the first stretch that fits.
**Robust reference** (wave 6, #212-#215, #205): a mean limit's reference is `ref_stat` (median by default, arith, energy) with
`ref_reject` (3 scaled MADs, `refValue`), leave-one-out on columns computed once (`refColumns`/`refCurveOf`); warned files are out of
references (`refWarned`) and of `chartStats` (`StatSet.warned`); `settle` blanks margin/worst for not-evaluated files (`raw_margin`), the
golden is `reason: 'golden'`, a warned golden is `problem: 'goldenWarn'`. RPM from sound: `rpm_from_sound` returns `at_edge`, `jumps`,
`sub` (`ridge_plausibility`), turned into warnings by `flow_service.sound_rpm_warnings` (orders, metric × RPM, VK via `info_out`).
Uncalibrated 1/3-octave levels are dBFS of a full-scale sine (`DBFS_SINE_DB`) everywhere. Envelope block: `mod_max_hz` (was `lpf_hz`).
**No weighting before a metric**: `flowWarnings` (advice, the flow still runs) flags a weighting block before any metric (they model the ear or
weight themselves) or before a weighted 1/3 octave; the example flow (`defaultFlow`) never does it.
**Parts that stand apart** (wave 7, #201, #216, #219-#223): uncalibrated A-weighted levels are in dBFS from the metric itself (`level_to_dbfs`, −`DBFS_LEVEL_SHIFT`);
`signal_check` gives the answer's `signal {rms_dbfs, peak_dbfs, clipped}` (clipping = warning); answer `notes` are information (the 1/m
line of `sound_rpm_notes`), never in `warnedFiles`. In the browser `batchFlags` (dead channel −30 dB, RPM max/min ±20 % of the group
median, ≥ 3 files) joins the warned set of `flowBatch` (`flags`); `evalLimit` checks `coverage` (`min_cover`, reason `cover`), `min_ref`
(problem `smallRef`), `tol_kind: 'sigma'` (`k_sigma` · `madSigma`, `tol_min`); `evalValueLimit` takes `v_ref` median/golden; stats
`mean: 'median'` and `band: 'pct'` (p10/p90 in `StatSet`) are the defaults. `fileWarnings` / `fileNotes` (labels) feed the notices,
`verdictWhy`, Excel (`flowParamsRows` = sheet *Flow*) and the report. The order analysis' automatic RPM step is `auto_rpm_step`.
**Variants and ground truth** (wave 8, #226-#230): `limitScope` (`apply_group`; '' = the reference group of a mean/median limit, '*' =
all) gives reason `scope`, which `fileVerdicts` skips (a file with no applicable limit is not passed); golden per group (`goldensOf`,
comma list); value limits take `groups` (median of `ref_group`); `smooth_pts` (`smoothCurve`) and `fail_points` (`runMargin`);
`fewSigma` under `SIGMA_MIN_FILES`. Server `RecWarning` → answer `recording_warnings`, applied to every job of the file with the batch
flags (`FlowBatch.warned`). `fieldShown` (batchFlow.ts) decides the dialog's fields and the Flow sheet; `advanced` fields fold.
`dev-tests/test_flow_truth.py` (+ `flow_truth_verdicts.js`, Node) is a synthetic batch with the known verdict of each part, the
defect's limit and the variant's scope: **a review finding becomes a case there**; CI installs Node in the backend job for it.

## Adding a metric (checklist; the six metrics of December 2026 are the model)

1. **Compute.** A pure function in `backend/psychoacoustics/` returning the result dictionary: `global`, `unit`, `x_axis`, `x_label`, `y_axis`, `y_label`,
   `plot_type` (`bar_or_line`, `bar`, `line` or `stem`) and optionally `time_data {t, values}`, `threshold`, `x_scale: "log"`, `prominent`, or `error`. Wrap it in a
   `_metric_*` function in `audio_service.py` (catch exceptions into `{"error": ...}`, translate messages with `msg(pt, en)`) and add the key to `_dispatch_metric`.
2. **Limits** (`utils/limits.py`): `COST` (base MB, MB per second of 48 kHz audio, **measured**; say in the comment whether on Render or not), `TIME` if it is slow, `LABELS` (pt, en).
   A computation holds the single compute slot (`heavy_slot`); the ones expected to exceed `MAX_COMPUTE_S` are refused with the length that fits.
3. **Frontend:** `types/index.ts` (`MetricKey`), `utils/metricCatalog.ts` (the Metrics tab, with `mc.<key>.n/full/d` in PT and EN), `MetricSelector.tsx` (`GROUPS`), `utils/analysisConfig.ts` (`METRICS`, so saved configurations stay valid),
   `utils/batchModels.ts` (`MODEL_METRICS`), `pages/Batch/config.ts` (`BATCH_METRICS` with its unit). `PlotPanel.tsx` only for a new `plot_type`.
4. **Documentation, PT and EN:** a `<Section id="m-…">` in `pages/Docs/PostProcessingDoc.tsx` and `PostProcessingDocEn.tsx`, the field-type sentence and the
   summary row; `<Cite ids>` must exist in `pages/Docs/refs.ts`. Then `README.md` (metric table and feature checklist) and `PROJECT_MAP.md`.
5. **Test:** `dev-tests/test_extra_metrics.py` is the template (no server: module, dispatch, limits). Compare with a reference value or with the library's own function.
6. Run the checks listed under "Working rules".

## Tests (`dev-tests/`, see its README)

`dev-tests/run_all.sh` runs every backend check (what CI runs). **Validation:** `dev-tests/validation.py` (reference signals of the standards, expected values and tolerances, 339 cases; groups "Time-weighted levels", "Modulation spectrum" and "Reference sounds" came with Phase 3A, "Aures tonality", "Tonal audibility" and "Binaural ECMA-418-2" with Phase 3B, "TNR and PR (ECMA-74)" and "Speech Intelligibility Index (ANSI S3.5)" with #35/#36 (TNR/PR widened in #162: 100 Hz–10 kHz, prominence decision, two close tones, noise alone, MoSQITo's 442 Hz file for detection only), "Order analysis" with #45, "ISO 532-1 Annex B files" and "DIN 45692 test signals" (sharpness, expected values as MoSQITo lists them, `source_checked: false`) and "Roughness of AM tones" (D&W against the digitized Zwicker & Fastl Fig. 11.2 curves, ±0.1 asper) with #162: the official Annex B.4/B.5 signals and workbooks and the DIN 45692 noises, downloaded by `dev-tests/external_files.py` from a pinned commit with SHA-256 checks into the git-ignored `dev-tests/.cache/`; **third-party test files are never committed**; a case outside its tolerance because of a property of the model itself, confirmed by independent implementations, takes `known=(pt, en, limit)`: it is reported as a known limitation (`known`, `n_known`; the Validation page and the home infographic show it) and fails only beyond `limit`; so far only the 2 kHz carrier of D&W roughness, which the revised implementation of Dik Hermes and SQAT 2026 show too) writes `frontend/src/pages/Docs/validation.json`,
rendered by `pages/Docs/ValidationDoc.tsx` (Documentation > Validation, loaded lazily). A new metric with a published reference value gets a case there (reference values must be definitions from the standard, never numbers copied from
the code's own output; a doubtful reference is left out or marked `source_checked: false`). Commit the regenerated JSON whenever a metric, filter or pinned library changes.

Run from `backend/` with the virtualenv's Python. Server tests start their own server on a port 83xx (they need the whole backend, including `auralization/catalog.json`):
`test_jobs`, `test_fidelity`, `test_section`, `test_limits`, `test_ids`, `test_export` (149 checks, all must end `FAILS: 0 []`), plus `test_lang` and `test_aural` (needs `h5py`).
No server: `test_modal` (#50, TestClient), `test_tonality_aures`, `test_tonal_audibility`, `test_binaural` (Phase 3B), `test_roughness_lean` (#46), `test_frf`, `test_extra_metrics`, `test_batch_limits`, `test_static_paths`, `test_channels`, `test_octave_iec`, `test_spectrum_welch`, `test_spectrogram_cal`, `test_loudness_n5`, `test_calibrator` (TestClient), `test_removed_metric` (TestClient), `test_levels_modulation` (TestClient: levels, modulation, reference sounds router and an upload round trip). `test_aweight.js`, `test_worklet.js` and `test_annoyance.js` run under Node. `measure_cost.py` measures `COST`/`TIME` on the machine it runs on (meant for the Render Shell). `bench_ecma.py` benchmarks the ECMA-418-2 code against the
package. When a new metric touches `limits.py`, run at least `test_limits`, `test_section` and `test_extra_metrics`.

## Hosting limits (Render Standard: 2 GB, 1 CPU, ephemeral disk)

**Chart calculations** (octave, envelope, spectrogram, orders, Vold-Kalman) go through `_view` in `routers/audio.py` (#135): they hold `heavy_slot` like metrics and identical concurrent requests share one result (`utils/single_flight.py`, `dev-tests/test_view_slot.py`). A new heavy view endpoint goes through `_view`.

`render.yaml` sets `PYSQA_MEMORY_MB=2048`; the limits are read in `utils/limits.py` (`PYSQA_*` variables). ECMA-418-2 loudness and tonality accept about 25 s of audio on the
site (memory) and roughness about 60 s (the 75 s compute time since the lean copy, #46) (see `COST` and `TIME`; running locally removes the limit). **What fits is said before computing:** `GET /api/limits/table` (cost/time model per metric and the longest 48 kHz audio that fits now) and `GET /api/limits/estimate?metric&duration&fs&precision` (`routers/limits_info.py`, built on `limits.fit_table` / `fit_report`, which `check_time` and `check_budget` share with it); the browser applies the table in `utils/fits.ts` (`api/limitsApi.ts` caches it 15 s): `components/FitHint.tsx` (under the metric selector), `components/FitNotice.tsx` (replaces the metric view when the file or section is too long: select the first X s or try anyway) and `pages/Batch/FitPlanPanel.tsx` + `fitPlan.ts` (cells that will not fit, option to calculate on the first stretch that fits, time estimate beside Compute). Add a metric to `COST`/`TIME` and all of this follows. Tests: `test_limits_estimate.py` (estimate = compute decision), `test_fits.js`. Bug reports go through `routers/feedback.py` (webhook / e-mail variables set in the Render dashboard; rate limit by the X-Forwarded-For entry of the trusted proxy, `PYSQA_TRUSTED_PROXY_HOPS`, default 1). CORS allows only the dev servers and `PYSQA_CORS_ORIGINS` (the site is same-origin); `dev-tests/test_security.py` (#40).

## Licence and reuse of code

PySQA Web is **AGPL-3.0-only** (`LICENSE`); the IPM files carry Henrique's copyright. `psychoacoustics/ecma_fast/` are modified copies of `sottek-hearing-model` (the headers say so).
Code can be brought in from MIT, BSD, Apache-2.0 and GPL-3.0(-or-later) projects. **Do not copy** code with no licence (e.g. `fluctuation-strength-TUe`), code free only for
research (Moore et al. `tv2018.m`, ISO 532-3: commercial use needs their permission) or CC-BY-NC (SQAT up to v1.3 at repository level). Read the `LICENSE` file at the exact
tag before porting: the LISQM page and SQAT's GitHub page disagreed about v2.0 (GPL-3.0-or-later, with BSD/MIT exceptions, according to LISQM). Writing a model again from its paper is not copying code.

## Registry, roadmap and deploys (read `CONTRIBUTING.md`)

- **Every task is a GitHub issue** with labels `type:`, `area:`, `priority:`, `status:` and a milestone (the phase). Before starting, check open PRs and issues labelled `status: in-progress` (the Roadmap page shows them): another agent may be on it. Label the issue `status: in-progress` when you start; a decision only Henrique can take gets `status: needs-decision` and a comment.
- **Roadmap page** (`/roadmap`, side navigation above Documentation): content in `frontend/src/pages/Roadmap/roadmap.ts` (features per module, phases, one issue per item), live state from the GitHub API (`live.ts`). Two views (localStorage `pysqa.roadmapView`): **by page** (default; `byArea` in `live.ts` groups every item by its `area`, in the order of the side navigation: next items in work first, delivered folded, the module's features folded) and **by phase**. Items of the independent reviews go in phase `rev`; a title starting with the page name loses it inside that page's card. When a phase ends or starts, update it there; `dev-tests/test_roadmap.js` requires the newest `done` phase to carry the current version.
- **Every PR** fills `.github/pull_request_template.md`, says `Closes #n` and adds a line to `CHANGELOG.md` under *Unreleased*. A new version needs a `## [X.Y.Z] - date` section (checked by `dev-tests/changelog_section.py` in `run_all.sh`); after CI passes on `main`, `.github/workflows/release.yml` tags `vX.Y.Z` and publishes the release.
- **Merge into `main` = deploy**: `render.yaml` has `autoDeployTrigger: checksPass` (Render deploys only after the GitHub checks pass). Roll back in the Render dashboard.

## Roadmap (from the LISQM review, https://zhenxianli.github.io/LISQM/index.html)

The open items below are GitHub issues now (milestones "Fase 3B", "Contínuo", "Fase 4"); the Roadmap page is the current view.

- **Done:** sharpness Aures / von Bismarck / Fastl, TNR, PR, SII, fluctuation strength ECMA-418-2. **Removed in 0.3.0:** the in-house `fluctuation_strength` (an evaluation showed it level-independent, 4-30x too large for noise/FM/clicks, nonzero for stationary noise, Pearson 0.41 with ECMA over 36 cases). A request for the old key gets HTTP 410 with a message naming `fluctuation_ecma` (`REMOVED_METRICS` in `audio_service.py`, `test_removed_metric.py`); saved configurations and user batch models are migrated to `fluctuation_ecma` on load (`REMOVED_METRICS` in `utils/analysisConfig.ts`, with a notice), and cached results of the old key are dropped when a session is restored.
- **Done in 0.5.0 (Phase 3B):** Aures tonality, annoyance of More (2010) and Di et al. (2016), tonal audibility ISO/TS 20065 (partial, see the metric table), binaural ECMA-418-2 loudness and roughness.
- **Done in 0.6.0 (Phase 3C):** listening test page (#26), jury scores and regression in Batch (#27); also the home page and header (#65) and the Roadmap page.
- **Next:** the distinctness criterion and uncertainty of ISO/TS 20065 (needs the full text); binaural option in the setup file; IPM alignment with the thesis.
- **Pending checks:** the ECMA-74 D.10 band edges of PR in the standard's text. The `COST`/`TIME` of the metrics of 0.3.0-0.5.0 were measured on Render in December 2026 (#37).
- **Not planned:** PyTorch-based libraries (memory), MATLAB-only toolboxes, ISO 532-3 (licence), EPNL (aircraft noise).
- Product ideas from the old list, not checked since (some may already exist): PDF report, theme toggle.
