# PySQA Web

**Sound quality analysis in your browser, with no programming needed.**

PySQA Web is the web version of [PySQA](https://github.com/henriquealende/PySQA) (Python Sound Quality Analyser). You give it sound recordings (WAV or FLAC files, or a microphone) and it shows you what they look like and how they are *perceived*: how loud, how sharp, how rough, how tonal. It also helps you measure how a structure vibrates and prepare listening-test sounds.

You do not need to write code, install audio tools or know signal processing. Open the page, drop a file, click a metric.

> The pictures below were taken with two synthetic test sounds (an engine-like hum with harmonics and a fan-like noise) and a simulated vibrating structure, so you can see the screens without any personal data.

---

## What is it for?

| If you want to... | Use this module |
|---|---|
| Record a sound with your microphone, check its level in dB SPL and send it to analysis | **Data Acquisition** |
| See a sound as a waveform, spectrum or spectrogram, and compute loudness, sharpness, roughness, tonality... | **Post-Processing** |
| Find the resonances (natural frequencies) of a structure from a hammer or shaker test | **System Analysis** |
| Place a sound in a room, around a head and on headphones to prepare a listening test | **Audio Preparation** |
| Learn what each control and metric means, with worked examples | **Documentation** (button at the top right of the app) |
| Run a listening test (paired comparison, 0–10 annoyance scale, semantic differential) with one listener at a time on the lab computer and read the Bradley–Terry scale and Kendall's ζ, u, W | **Listening test** |
| See what comes next and what is being worked on now | **Roadmap** (side menu, above Documentation) |

The four modules sit in the bar at the top of the page. The **PT / EN** buttons switch the language of the whole interface.

---

## A typical session in 60 seconds

1. Open **Post-Processing** and drop one or more `.wav` files on the box at the top left.
2. Click a file in the list: you see its waveform (top) and spectrum (bottom).
3. Switch the view (Spectrogram, 1/3 Octave, Envelope, Orders) with the buttons above the plot.
4. Pick a metric in the **Metric** menu (for example *Loudness ISO 532-1*). A progress bar shows the calculation.
5. Open **Batch** (menu, or the button in Post-Processing) to compute several metrics for several files at once, see them in charts and export the table to Excel.

If something goes wrong, every page has a **Report a bug** button at the bottom of the left column.

---

## The modules

### Home page and header

The address `/` opens a home page: what PySQA does, one card per page, the steps of a sound quality study and the quantities
(loudness, sharpness, roughness, fluctuation strength, tonality, level), each with its reference sound to play. Every page has a header
with where you are, the files open and calibrated, the microphone and server state, the documentation of the page, the language and
**Settings** (reduced animations, open straight in Post-Processing, side menu width, show closed notices again).

Every notice can be closed (×, for this tab; it comes back when its content changes), and informative ones hidden for good in this browser.
The **Event log** button in the header keeps what the app said: notifications (also the ones that fade), server and browser errors, each
metric calculation with its value and time, the Batch summary and the closed notices. Filter, copy, download as .txt, clear; it lives only
in this browser (last 500 events, localStorage `pysqa.log`).

### Post-Processing

The main workbench. Load WAV or FLAC files, look at them in four ways, compute psychoacoustic metrics, clean the sound with filters and compare files.

![Post-Processing, start screen](docs/img/post-start.png)

**Normal view: waveform and spectrum.** The top plot is the pressure over time; the bottom plot is how the energy is spread over frequency (log scale; a Welch average of blocks, in dBFS or dB SPL once the microphone is calibrated, or as a power spectral density in dBFS/Hz or dB re (20 µPa)²/Hz; block size, overlap and window are chosen above the plot and the Δf and number of averages are shown below the controls). Drag on the waveform to select a section and analyse only that part.

![Waveform and spectrum](docs/img/post-normal.png)

**Other views.** Each one has a small gear icon for its settings.

| View | What it shows | Good for |
|---|---|---|
| **Spectrogram** | Frequency (vertical) against time (horizontal), colour = level | Seeing how a sound changes: engine run-up, whistles, clicks. Click to place two cursors: time, frequency, level and their difference, for every compared file |
| **1/3 Octave** | Level in 31 bands, IEC 61260-1 class 1 filters (base 10), with optional A- or C-weighting | Comparing with standards, noise reports |
| **Envelope** | The slow "outline" of the signal's amplitude | Beating, modulation, impulsive events |
| **Orders** | RPM (from a tachometer channel or from the sound itself), RPM × order and RPM × frequency maps, order cuts, Vold-Kalman order tracking, joint by default (level, file with only / without the orders), any metric with a time curve against RPM, any metric of each order and of the rest | Rotating machines: engines, compressors, fans, gears in a run-up or coast-down |

![Spectrogram](docs/img/post-spectrogram.png)

![1/3-octave bands](docs/img/post-octave.png)

![Envelope](docs/img/post-envelope.png)

**Psychoacoustic metrics.** These numbers try to describe what a person hears rather than what a microphone measures. Choose one in the **Metric** menu; the plot shows how it evolves over time (top) and how it is spread over frequency (bottom), with the global value above the plot.

![Loudness ISO 532-1 of the engine sound](docs/img/post-metric.png)

| Metric | In plain words | Unit |
|---|---|---|
| Loudness (ISO 532-1 Zwicker, ECMA-418-2; ECMA-418-2 also binaural) | How loud it sounds | sone |
| Sharpness (DIN 45692; also Aures, von Bismarck, Fastl) | How "shrill" or bright it sounds | acum |
| Roughness (Daniel & Weber, ECMA-418-2; ECMA-418-2 also binaural) | The harsh, rattling feeling of fast modulation | asper |
| Fluctuation Strength (ECMA-418-2) | The slow wobble of modulation | vacil |
| Tonality (ECMA-418-2, Aures 1985) | How much a pure tone stands out of the noise | tu / t.u. |
| Tonal audibility (ISO/TS 20065) | How many dB a tone stands above the masking threshold of the noise in its critical band | dB |
| IPM (Impulsive Prominence Metric) | How much impulsive events (clicks, bangs) stand out | dB |
| TNR and PR (ECMA-74) | How far each tone stands above the noise, or above the neighbouring bands | dB |
| SII (ANSI S3.5) | How much of normal speech stays audible over the recording taken as noise (needs a calibrated file) | 0 to 1 |
| Sound level LAF / LAS (IEC 61672-1) | What a sound level meter shows: LAF(t) or LAS(t), LAeq per interval, LAmax/min, L10/L50/L90, LCpeak, SEL, and the statistical distribution | dB |
| Modulation spectrum (critical bands) | Which band is modulated, at what rate and how deeply: the map behind roughness and fluctuation strength (an analysis, not a standardized metric) | m (0 to 1) |

**Library of reference sounds** (Documentation > Validation): the sounds that define 1 sone, 1 acum, 1 asper, 1 vacil, 1 t.u. (Aures), a 1 Pa calibrator tone, 4 kHz tone bursts for the time weighting and pink noise, generated by the server. Each one can be heard, downloaded (32-bit float WAV, full scale 10 Pa) or opened in Post-Processing already calibrated (100 mV/Pa) with the metric it defines selected; the validation suite runs the same files.

Two options matter for these numbers: **Field type** (*Free-field* or *Diffuse*) tells the loudness, sharpness and tonality models how the sound reached the listener, and **Mic calibration** (mV/Pa, with the full-scale voltage of the recording chain) turns the file from relative units into real pascals so levels read in dB SPL. The sensitivity can be typed, applied to all files (and to files added later), or measured from a recording of an acoustic calibrator (94 or 114 dB SPL) already loaded; each file in the list shows a *cal X mV/Pa* or *uncal* badge. Annoyance indices (SIL, Zwicker-Fastl, and the tonal extensions of More 2010 and Di et al. 2016, each with the kind of sound it was fitted on) combine several metrics into one number in the Batch panel. For a binaural recording, ECMA-418-2 loudness and roughness can combine channels 1 and 2 as the two ears (Formulas 118 and 112). Each Batch column can show the global value, N5, N10 or the maximum of the metric (N5 by default for the ISO 532-1 loudness, as the standard recommends for time-varying sounds, and always N5 in the Zwicker-Fastl annoyance, whose F is the ECMA-418-2 fluctuation strength: it needs at least 1 s of audio, and a shorter file or section leaves that cell empty); the result card on top of a metric shows the main value in large type, the standard, the secondary values (mean, N5, N10, N50, maximum; for the ISO 532-1 loudness N5, stationary N and Nmax with the method selector), the calibration, the field type and the section, with a *Copy* button (tab-separated text); with files under *Compare with*, it becomes a table (one row per file with its value, the difference to A and the difference in %). On phones the card starts folded to leave room for the chart.

**Processing.** The *Process* tab works on the selected file, with a before/after preview: *Filter* (band-pass, low-pass, high-pass, band-reject, harmonic notch), *Equaliser* (1/3 octave), *Weighting* (A or C), *Trim*, *Ramps* (fade-in and fade-out), *Window* and *Loudness adjustment* (scale a sound to a target loudness). The result is a new file in the list; the original is never changed.

![Processing window](docs/img/post-processing.png)

**Batch** (its own page, `/batch`; files, calibrations and sections are shared with Post-Processing). Tick the files, choose the columns with **Add column** (metrics by group, annoyance indices and your own models, with a search and ready-made sets such as classic psychoacoustics N, S, R, F), press **Compute**, and get one table you can sort (with a rank column), give pass/fail limits and export to Excel (XLSX) or to a report (HTML / PDF: the table, pass/fail summary per limit, ranking, a bar chart per column, the correlation table with p and 95 % CI, the jury regression, the formulas of the computed columns and the calculations that were skipped). Under the table, the **Charts** area has a bar chart per column (limits coloured), a metric × metric scatter plot with a least-squares line (equation, R², Pearson r, Spearman ρ) and a Pearson/Spearman correlation matrix (with a warning below 5 files); the XLSX then also has a *Correlation* sheet.

**Batch > Processing flow** chains processing blocks and analyses for every ticked file, the way node-based acquisition suites do: a common trunk (trim, gain, A/C weighting, zero-phase Butterworth filters, Tukey/Hann windows) and branches with their own blocks and analyses (narrow-band and 1/3-octave spectra, envelope spectrum, order cuts × RPM from a tachometer or the sound, any metric with its time and specific curves). The curves of every file are overlaid with Δ against the first, downloadable as CSV, and the single values (total level, peak, maximum of each order cut, global/N5/max of a metric) become Batch columns. Nothing is written to the file list; the server runs one file at a time, and the same chain on a file is processed once (`POST /api/flow/run`). On a computer the flow is edited as a canvas of linked boxes (drag blocks from a palette); a Vold-Kalman block keeps or removes orders before the analyses; the flow is saved as a `.pysqa-fluxo` file and inside the project, and its results export to Excel (one sheet per chart) and to the HTML/PDF report.

![Batch table](docs/img/post-batch.png)

Other things you can do here: play a file, compare it with up to seven others (every view overlays them in fixed colours; *Δ vs A* shows the difference to the reference; the A/B player and keys A, B, 1-8 switch between them without stopping), analyse only a section, export the processed sound as WAV or the data as XLSX / CSV, or make a report (HTML, or PDF through the browser's print dialog) with the results, the charts on white, the provenance and your logo.

---

### Data Acquisition

Record straight from a microphone connected to your computer. Nothing is uploaded until you choose to send the recording to Post-Processing.

![Data Acquisition with the live level meter](docs/img/acquisition.png)

- Pick the **input device**, **sample rate**, **channels** (mono, stereo mixed to mono, or 2 to 8 separate channels, each with its own calibration) and **bit depth** on the left.
- Press **Monitor** to see the live waveform, spectrum and spectrogram and a level meter (current level, Leq, Max, with a CLIP warning). Nothing is recorded yet.
- Press **Record**, then **Stop**, then **Accept** (keep it) or **Discard**.
- Capture modes: free run, **fixed duration** (exact to the sample), **level trigger** (starts when the sound rises above a threshold, and keeps a short pre-roll), plus optional **overload abort** and **auto-stop on silence**.
- **Calibrate...** starts a wizard: use an acoustic calibrator or type the sensitivity from the microphone data sheet. After that the meter reads **dB SPL** (or dB(A)) and the recording carries its calibration into Post-Processing.

The browser asks for permission to use the microphone. Lossless capture needs HTTPS or `localhost`. (The screenshot above used a fake test microphone.)

---

### System Analysis

Measures how a structure (a plate, a car door, a machine frame) responds to a force and finds its resonances. This is the **Frequency Response Function (FRF)**.

![System Analysis, start screen](docs/img/analysis-start.png)

1. Load the measurement: **UFF/UNV**, **WAV** or **CSV** files (a CSV without a time column asks for the sample rate).
2. In the **Channels** table mark one channel as **Input** (the force, from the hammer or shaker) and one or more as **Output** (what responds, e.g. an accelerometer).
3. Choose the **estimator**: **H1** (best when the noise is on the response), **H2** (noise on the force) or **Hv** (noise on both), and the averaging: *Welch* for noise or sweep excitation, *Impact* for hammer tests (it finds each hit and averages them).
4. Read the plots: **Bode** (magnitude, phase and *coherence*, which tells how much you can trust each frequency), **Real / Imag**, **Nyquist** and **Modes**.

![FRF with magnitude, phase and coherence](docs/img/analysis-bode.png)

Turn on **Detect modes and damping** to list each resonance with its frequency, damping ratio, Q, bandwidth and coherence, together with plain-language warnings (for example "coherence is low here, the estimate is noisy"). Export the FRF or the modes table as CSV.

For close modes and several measurement points, the **Modal (MDOF)** view fits every FRF at once (pLSCF, the method behind PolyMAX): a **stabilization diagram** where physical modes line up as columns, poles chosen with a click (a suggestion comes ready), **mode shapes** with their MPC, the **MAC** between modes, the measured FRF against the one rebuilt from the modes, and a **UFF** export (FRFs and mode shapes) for other modal analysis software. Mark two or more force channels as inputs for a **multi-reference** test (multiple-input H1 with the multiple coherence).

![Detected modes and damping](docs/img/analysis-modes.png)

The example is a simulated system with three known resonances (about 87, 214 and 390 Hz). Peaks at very low frequency, where coherence is near zero, are flagged as unreliable by the app itself.

---

### Audio Preparation

Prepares a **stimulus for a listening test**: take a dry sound and make it sound as if it were in a room, heard by a person, on a given pair of headphones. The result is a stereo file you can analyse in Post-Processing.

![Audio Preparation with the "Car cabin" quick scene](docs/img/preparation.png)

The work is a chain of six steps, shown as cards at the top:

1. **Source**: the sound you uploaded.
2. **Environment**: a room impulse response (the "sound" of the room). Use a ready scene, build a synthetic room, or upload a measured response (1 channel or binaural). The panel shows reverberation times (T20, T30, EDT) and clarity (C50, C80, D50).
3. **HRTF**: the direction the sound comes from, using a head model (azimuth and elevation).
4. **Noise**: background noise to add, at a chosen level.
5. **Headphone**: a correction curve for the headphones, from a built-in library or your own CSV.
6. **Level**: the final listening level.

**Quick scenes** (Kitchen, Living room, Car cabin, Aircraft cabin) set the whole chain in one click with typical starting values. They are *orders of magnitude, not measurements of a real place*, so adjust them or use a measured response. An **A/B player** lets you compare before and after. **Save chain** / **Open chain** keep the whole set-up in a JSON file (the browser also remembers the last one), and **Open in Post-Processing** takes the generated file there, already calibrated at the ear when a level was set.

---

### Listening test

Runs a **listening test** with the stimuli you prepared, one listener at a time, on the lab computer. Everything stays in the browser: the test, the sounds and the answers are never sent to the server.

1. **Build**: pick the stimuli (from Post-Processing or the computer; they play as they are, with their level at the ear when the playback is calibrated), the method (paired comparison, 0–10 annoyance scale per ISO/TS 15666, or semantic differential), the question, the order (drawn per listener), practice trials, breaks, the consent form and the optional questions (age band, known hearing problems). Save it as a `.pysqa-teste` file to run the same test on another computer.
2. **Run**: full screen, without the app's menu: consent, reference sound (as loud as the loudest sound), headphone check (Woods et al., 2017), every sound once before starting (optional), practice, trials (the answer opens only after the sounds played to the end; response times are recorded), breaks and "Thank you". Answers are saved after every trial; an interrupted test can be resumed.
3. **Results**: Bradley–Terry scale with a bootstrap 95 % interval, each listener's Kendall ζ (flagged below 0.5, never excluded without you), the group's agreement (Kendall's u or W) with its significance (exact test, Friedman), the tendency to pick the first sound (binomial test), mean ratings with Student intervals, and XLSX / CSV exports with the metadata, made in the browser.
4. **Relate to the metrics** (Batch > *Jury and regression*): the scores become a *Jury* column (ln π of Bradley–Terry, mean rating, or a `name;score` CSV from a test run elsewhere), matched to the files by name; a multiple linear regression on the chosen metric columns gives coefficients with p and 95 % intervals, R², F, VIF and leave-one-out Q², and the equation can be saved as your own Batch model.

---

### Documentation

A full help section inside the app, in Portuguese and English, with the theory, guided examples and the references behind every module. Open it with the **Documentation** button at the top right. Its **Examples** page has scales to hear a sensation low, medium and high (opened together and compared in Post-Processing), two synthetic scenes to try the views and three simulated vibration tests for System Analysis, with the exact modes they should give. Its **Glossary** explains every term in plain words, with what a high or a low value means, a small drawing where a picture helps and, where there is one, the reference sound to listen to.

![Documentation page](docs/img/documentation.png)

---

## Glossary

| Term | Meaning |
|---|---|
| **WAV**, **FLAC** | An uncompressed audio file, and its lossless compressed relative; the formats this app reads (AIFF too) |
| **dBFS** | Level relative to the largest value the file can hold. Always negative; without calibration this is all the app can say |
| **dB SPL** | Real sound pressure level (re 20 µPa). Needs a calibrated microphone |
| **dB(A)** | A level weighted to follow human hearing; the usual choice for noise |
| **Leq** | The average level over the measurement (equivalent continuous level) |
| **Spectrum** | How the energy is spread over frequency |
| **Spectrogram** | A spectrum that evolves with time |
| **1/3 octave** | A standard way of grouping frequencies into bands |
| **Sone, acum, asper, vacil, tu** | Units of the psychoacoustic metrics (see the table above) |
| **Free-field / Diffuse** | Sound arriving from one direction / from all around |
| **FRF** | Frequency Response Function: how strongly a structure responds at each frequency |
| **Coherence** | From 0 to 1: how reliable an FRF value is (near 1 is good) |
| **Mode** | A natural vibration pattern of a structure, with its own frequency and damping |
| **RIR / BRIR** | Room impulse response / the same measured at each ear of a head |
| **HRTF** | How the head and ears change a sound depending on its direction |

---

## Running it on your computer

PySQA Web can run locally so your files never leave your machine. The easy way is the two start scripts below; you only need Python and Node.js installed once.


## Requirements

| Tool | Minimum version |
|------|----------------|
| Python | 3.10 |
| Node.js | 18 |
| npm | 9 |

> On Windows, running scripts requires PowerShell execution policy to allow local scripts:
> ```powershell
> Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
> ```

---

## Quick Start

Open **two terminals** in the project root folder (`PySQA web/`).

### Terminal 1 -- Backend (FastAPI)

**Windows (PowerShell):**
```powershell
.\start_backend.ps1
```

**Linux / macOS:**
```bash
./start_backend.sh
```

What the script does on first run:
1. Creates a Python virtual environment in `backend/.venv`
2. Installs all dependencies from `backend/requirements.txt`
3. Starts the FastAPI server on **http://localhost:8000**

Interactive API docs available at **http://localhost:8000/api/docs**

---

### Terminal 2 -- Frontend (Vite + React)

**Windows (PowerShell):**
```powershell
.\start_frontend.ps1
```

**Linux / macOS:**
```bash
./start_frontend.sh
```

What the script does on first run:
1. Runs `npm install --legacy-peer-deps` to install all Node dependencies
2. Starts the Vite dev server on **http://localhost:5173**

The frontend proxies all `/api` requests to `http://localhost:8000`.

---

## Manual Setup (without scripts)

### Backend
```bash
cd backend
python -m venv .venv

# Windows
.venv\Scripts\activate
# Linux / macOS
source .venv/bin/activate

pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

**Reproducible versions.** `backend/requirements.txt` pins every direct dependency to an exact version (`==`), so a new deploy cannot bring a SciPy or MoSQITo that changes the numbers.
`backend/requirements-lock.txt` is the full environment, transitive dependencies included, that the tests and the validation page were run with: to reproduce a result exactly, run
`pip install -r requirements-lock.txt` instead. Both are resolved for Python 3.12 (the version in `.python-version`, used by Render and CI); regenerate the lock with `uv pip compile requirements.txt --python-version 3.12 --python-platform x86_64-manylinux_2_28 --no-annotate`. `backend/requirements-dev.txt` adds what only the tests need (`httpx2`, for the FastAPI test client); CI installs it, Render does not. `GET /api/version` and every export say which versions produced a number. The frontend is pinned by `frontend/package-lock.json` (`npm ci`).

### Frontend
```bash
cd frontend
npm install --legacy-peer-deps
npm run dev
```

---

## ECMA-418-2 metrics (`sottek-hearing-model`)

Loudness, Roughness and Tonality ECMA-418-2 use the `sottek-hearing-model` package, which is pinned in
`backend/requirements.txt` and installed with the other dependencies. If the import fails in some environment,
those three metrics are disabled and all other features keep working.

Tonality runs on `backend/psychoacoustics/ecma_fast/tonality_exact.py`, a reorganised copy of the package's function
(AGPL-3.0, see License) that gives the same results (to about 1e-6) with about a sixth of the memory and a third of the time; if it fails
for an unexpected reason, the package's own function answers instead. The same file has an approximate `shm_tonality_ecma_fast`
(about twice as fast again; global tonality within 0.2%, tonal frequency within about 1 Hz), chosen with the "Tonality precision"
selector (Exact is the default; the API takes `precision: "exact" | "fast"`).
`dev-tests/bench_ecma.py` (`tonality`, `roughness`) records a
reference from the package and compares any candidate with it (time, peak memory, relative difference).

---

## Hosted deployment: resource limits

On a small container (the project runs on the Render Standard plan, 2 GiB and 1 CPU; it used to run on Starter, 512 MiB) the server protects itself instead of
running out of memory. The limits switch on automatically when a memory limit is detected (the
container's cgroup limit, `PYSQA_MEMORY_MB`, or the `RENDER` variable) and stay off on a local
machine. `GET /api/health` reports the limits in force.

| Variable | Hosted default (512 MiB; ×4 on 2 GiB) | Meaning |
|----------|--------------------------|---------|
| `PYSQA_MEMORY_MB` | detected | Memory budget of the process |
| `PYSQA_MAX_UPLOAD_MB` | 30 | Largest upload |
| `PYSQA_MAX_AUDIO_SECONDS` | 60 | Longest file |
| `PYSQA_MAX_FILES_PER_SESSION` | 20 | Uploads plus processed copies in one session |
| `PYSQA_MAX_AUDIO_RAM_MB` | 120 | audio held in RAM across all sessions (float32: about 10 min of mono 48 kHz audio per 110 MB) |
| `PYSQA_SESSION_IDLE_MIN` | 30 | Minutes without activity before a session is dropped |
| `PYSQA_HEAVY_WAIT_S` | 120 | How long a heavy calculation waits for its turn |
| `PYSQA_MAX_EXPORT_CELLS` | 100000 | Largest Excel table the server builds (CSV is made in the browser) |
| `PYSQA_TMP_DIR` | `backend/tmp_sessions` | Where session files are kept |

`PYSQA_MAX_COMPUTE_S` (75) is the longest one calculation may be expected to take: the slow analyses (Tonality, Loudness and Roughness
ECMA, Loudness ISO, Roughness D&W, Fluctuation) have a measured time model and are refused, with the length that does fit, when it
would hold the only compute slot for longer. `/api/health` also reports `peak_rss_mb`, the highest memory since the server started.

Set a limit to `0` to disable it alone; larger containers get proportionally larger defaults.
Only one heavy calculation runs at a time, and a calculation whose estimated memory does not fit is
refused up front with a message instead of crashing the process. Measured on a 512 MiB container:
Loudness ISO 532-1 and Sharpness accept about 4-5 s of audio, Loudness ECMA-418-2 about 1.7 s, and
Roughness / Tonality ECMA-418-2 do not fit at all (they need roughly 440 and 540 MB per second of audio).
On the 2 GiB Standard plan the caps are four times larger (120 MB upload, 240 s, 80 files, 480 MB of audio, 400000 cells)
and, estimated from the same cost table, Loudness ISO 532-1 and Sharpness accept about 30 s, Loudness ECMA-418-2 about 10 s,
and Roughness / Tonality ECMA-418-2 about 2.5-3 s.

On Linux the server also tunes the memory allocator when the limits are on: it answers each request in
its own thread, and without this the memory freed by one calculation stayed in that thread's arena, so the
free memory shrank after every heavy calculation (a 512 MiB container ended up refusing a 3 s section).
`GET /api/health` shows `allocator_tuned`; setting `MALLOC_ARENA_MAX` or `MALLOC_MMAP_THRESHOLD_` yourself
leaves it alone.

A longer file can still be analysed in pieces: select a section (drag on the waveform in the Normal view, or
type the limits in the Section bar). Every analysis (spectrum, spectrogram, 1/3-octave, envelope, metrics,
batch) then runs on that part only, and the memory check is made on the length of the section. The API takes
the same `t0` / `t1` (seconds) on the view endpoints and in the body of `/metrics`, and `sections`
(`audio_id` -> `[t0, t1]`) in the body of `/batch`.

---

## Bug reports

Every page has a **Report a bug** button at the bottom of the left column. The report (text, optional contact, page, open file, view and browser, and the event log while its box is checked; never the audio) is appended to `backend/feedback/reports.jsonl` and, when configured, forwarded so it reaches you even though the hosted disk is temporary:

| Variable | Effect |
|---|---|
| `PYSQA_FEEDBACK_WEBHOOK` | URL of a Slack / Discord incoming webhook; each report is posted there |
| `PYSQA_FEEDBACK_EMAIL_TO` | e-mail that receives each report; needs `PYSQA_SMTP_HOST` (and `PYSQA_SMTP_PORT`, `PYSQA_SMTP_USER`, `PYSQA_SMTP_PASSWORD`, `PYSQA_SMTP_FROM`) |
| `PYSQA_FEEDBACK_TOKEN` | secret that opens `GET /api/feedback` (header `X-Feedback-Token`), which lists the reports kept on the server |
| `PYSQA_FEEDBACK_DIR` | folder of the JSON-lines file (default `backend/feedback`) |

A sender can file 5 reports per 10 minutes.

## Session recovery

The server keeps uploaded files in memory and on a temporary disk, so a restart, a deploy or an
out-of-memory kill wipes every session. To make that invisible, the browser keeps what is needed to
rebuild its session in its own IndexedDB: a copy of each uploaded WAV and the processing steps applied
to it (nothing is sent anywhere else). The browser also chooses the id of every file it uploads or
creates, so a restored file comes back under the same id and nothing on screen changes.

- After a page reload the file list, selection and microphone calibrations come back.
- When the server answers 404 for a file it forgot, the missing files are re-uploaded and the processing
  steps replayed (parents first), then the request is repeated; a banner shows the progress.
- A request that stays pending while `/api/health` does not answer shows a "server is not responding" banner.
- Copies of sessions untouched for 7 days are deleted; **Clear & re-upload** forgets the current session's copy.
- Recordings made in Data Acquisition are copied the same way once they are sent to Post-Processing.

---

## Project Structure

```
PySQA web/
+-- backend/
|   +-- main.py                  # FastAPI entry point; also serves frontend/dist
|   +-- requirements.txt        (direct dependencies, exact versions)
|   +-- requirements-lock.txt   (full environment, for reproducing results)
|   +-- routers/
|   |   +-- audio.py             # Upload, visualisation, psychoacoustic metrics
|   |   +-- processing.py        # Filter, window, weighting, loudness adj.
|   |   +-- export.py            # WAV / XLSX / CSV download
|   |   +-- frf.py               # System Analysis (FRF) endpoints
|   +-- services/
|   |   +-- session_store.py     # In-memory session management
|   |   +-- audio_service.py     # Signal processing & metrics logic
|   |   +-- frf_service.py       # FRF estimators, coherence, modes, damping, UFF/WAV/CSV readers
|   +-- psychoacoustics/         # Psychoacoustic metric implementations
|   +-- processing/              # DSP helpers (filtering, windowing)
|   +-- utils/                   # lang (PT/EN server messages), limits (memory guard), samples
|
+-- frontend/
|   +-- public/                  # Logo and the recorder AudioWorklet
|   +-- src/
|       +-- pages/PostProcessing/    # Post-Processing
|       +-- pages/Batch/             # Batch page: table, limits, own models, charts (bars, scatter, correlation), jury column and regression (JuryPanel, jury.ts), XLSX
|       +-- pages/SystemAnalysis/    # FRF page and plots
|       +-- pages/DataAcquisition/   # Recording, calibration wizard, SPL meter
|       +-- pages/Jury/              # Listening test: model.ts (test file, trial order), juryStats.ts (Bradley-Terry, Kendall), Builder, Runner, Results, exports
|       +-- pages/Home/              # Home page: content.ts (cards, steps, quantities), Art.tsx (drawings in place of screenshots), Reveal.tsx
|       +-- pages/Roadmap/           # Roadmap page: roadmap.ts (content, PT/EN) and live.ts (state of the GitHub issues)
|       +-- pages/Docs/              # Documentation pages (PT/EN), demo data, validation.json (generated by dev-tests/validation.py), glossary.ts
|       +-- components/              # Processing modal, layout, shared UI; plot/ has one file per view of the plot panel (NormalView, MetricView, ResultCard...)
|       +-- i18n/                    # PT (default) / EN dictionaries in locales/<lang>/
|       +-- store/                   # Zustand stores
|       +-- api/                     # Typed fetch wrappers, session recovery, caches
|       +-- types/index.ts
|
+-- dev-tests/                   # Development checks (see its README); archive/ holds one-off scripts
+-- render.yaml                  # Render deployment (single web service)
+-- PROJECT_MAP.md               # Map of the repository and cleanup notes
+-- start_backend.ps1 / start_backend.sh
+-- start_frontend.ps1 / start_frontend.sh
+-- README.md
```

---

## Feature checklist

| Feature | Status |
|---------|--------|
| WAV upload (drag-and-drop or click); FLAC (16/24-bit) and AIFF too, MP3/Ogg refused (lossy) | Done |
| Keyboard shortcuts (Space, ←/→, V, M, C, Esc, ? for the list) | Done |
| Undo / redo of processing steps (Ctrl+Z / Ctrl+Shift+Z, history) | Done |
| Time-frequency cursors on the spectrogram (two cursors, Δ, every compared file) | Done |
| Files with any number of channels: choose the channel the metrics use and the one or two the charts show (per file, saved in the setup and the browser copy; shown in the result card, Batch and export metadata) | Done |
| File list with metadata | Done |
| Waveform + averaged Spectrum (Welch; level per line or PSD; block, overlap and window chosen) | Done |
| Spectrogram (STFT heatmap) | Done |
| 1/3-Octave bands (Z / A / C weighting), IEC 61260-1 class 1 filters | Done |
| Signal envelope | Done |
| Order and RPM analysis: RPM from a tachometer channel or from the ridge of an order, RPM × order map (angle resampling), RPM × frequency map, order cuts, metrics against RPM, Vold-Kalman with joint extraction (level, file with only / without the orders), metrics of each extracted order, export | Done (stages 1-5 of #45) |
| Loudness ISO 532-1 Zwicker | Done |
| Sharpness DIN 45692 | Done |
| Sharpness Aures, von Bismarck, Fastl | Done (MoSQITo) |
| Roughness Daniel & Weber | Done |
| Fluctuation Strength, in-house model | Removed in 0.3.0 (replaced by ECMA-418-2: level-independent and 4-30 times too large for noise, FM and clicks) |
| Fluctuation Strength ECMA-418-2 | Done (NumPy port of ecma418-torch, MIT; checked against its fixtures) |
| IPM (Impulsive Prominence Metric) | Done |
| Loudness ECMA-418-2 | Done (requires sottek_hearing_model) |
| Roughness ECMA-418-2 | Done (requires sottek_hearing_model; lean copy in `ecma_fast/` with a tenth of the memory) |
| Tonality ECMA-418-2 | Done (requires sottek_hearing_model) |
| Tonality Aures (1985) | Done (NumPy port of SQAT Tonality_Aures1985, GPL-3.0; 1 kHz 60 dB = 1 t.u.) |
| Tonal audibility ISO/TS 20065 | Done (written from the standard; distinctness criterion and uncertainty of clause 6 not applied) |
| Binaural ECMA-418-2 loudness and roughness | Done (validated against Formulas 118 / 112) |
| TNR and PR (ECMA-74) | Done (MoSQITo's method with two corrections, `ecma74_tonal.py`; validated against tones in white noise from 100 Hz to 10 kHz, the prominence criterion, close tones and noise alone, #35, #162) |
| SII ANSI S3.5 | Done (own one-third octave procedure, `sii.py`, checked against the ASA reference program, #36; needs a calibrated file) |
| Time-weighted levels IEC 61672-1 (LAF(t), LAS(t), LAeq per interval, LN, LCpeak, SEL, statistical distribution) | Done (validated: tone-burst response, decay rates, LN, SEL) |
| Modulation spectrum per critical band (map band × modulation frequency, power-weighted depth) | Done (validated on AM tones) |
| Library of reference sounds (1 sone, 1 acum, 1 asper, 1 vacil, calibrator, tone bursts, pink noise), open calibrated in Post-Processing | Done (Documentation > Validation; checked by the validation suite) |
| Glossary of the terms in plain words (PT/EN), with what a high or low value means, the technical section and the reference sound | Done (Documentation > Glossary) |
| Example sounds to try without a recording: low / medium / high scales of five sensations and two synthetic scenes | Done (Documentation > Examples; empty Post-Processing page) |
| Example measurements for System Analysis (shaker, noisy load cell, impact hammer on a simulated bar with exact modes; CSV or UFF, plus an exported FRF set in UFF) and the learning path *First FRF and modes* | Done (Documentation > Examples; empty System Analysis page) |
| Error messages and empty screens that say the next step | Done |
| A tip on every button: on hover, and on a long touch on phones and tablets | Done |
| Tutorial cards the first time each tool is opened (what it does, its steps), opened again from the header | Done (graduation cap in the header; Settings) |
| Learning paths for students: guided analyses with self-checking steps, *Do it for me* and explained questions | Done (Documentation > Learning paths; three paths) |
| Filters (HP / LP / BP / Notch) | Done |
| Time windowing, trim, fade-in / fade-out ramps | Done |
| Analyse only a section of a file (drag on the waveform or type the limits) | Done |
| Loudness adjustment (one gain from the louder channel, applied to all channels) | Done |
| Microphone calibration (mV/Pa and full-scale voltage): typed, applied to all files (and files added later), or measured from a calibrator recording (94 / 114 dB SPL, band-pass, steadiest stretch) | Done |
| Calibration badge on every file of the list (cal X mV/Pa / uncal) | Done |
| Result card on the metric view: large value, standard, secondary values, calibration, field, section, copy as TSV, table with differences when comparing; folded by default on phones | Done |
| Comparison of up to 8 files (A + 7): overlay in all views, delta mode (Δ vs A), listening with keys A, B, 1-8, one column per file in XLSX/CSV, saved in the analysis configuration | Done |
| Calibrator recordings kept apart from the analysis files; full-scale voltage saved in the configuration | Done |
| "Not calibrated" warning on metric values, in the Batch table and in the XLSX | Done |
| Field type selector (free / diffuse) | Done |
| Batch analysis, on a page of its own (`/batch`) | Done |
| Batch processing flow: chain of blocks (weighting, filters, window, trim, gain) and analyses (spectra, 1/3 octave, envelope, order cuts × RPM, metrics) for every file, overlaid curves with Δ vs A, single values as Batch columns | Done (#175) |
| Batch processing flow, stages 2-3: desktop canvas with drag and drop, flow in the project file, Vold-Kalman block, Excel per chart, report | Done (#176, #177) |
| Batch flow for production: batch statistics, limits (mask, batch/group mean leaving the file out, golden, single values) and one fail-safe verdict per file | Done (#188, #189, #198-#200) |
| Batch flow, robust verdict: median reference with outliers left out, warned files out of references and statistics, no margin when not evaluated, plausibility of the RPM from the sound, one dBFS convention | Done (#205, #212-#215) |
| Batch flow, variants and recording warnings: limits per group (scope, golden per group, group median), recording warnings in every branch, smoothing and n consecutive points, advanced fields folded, ground-truth suite in CI | Done (#226-#230) |
| Batch flow, parts that stand apart: clipping and dead channels, RPM far from the batch, limit coverage of the range, k·σ tolerance and minimum reference size, values relative to the batch or golden, median and P10–P90 statistics, every block's parameters and the warnings in Excel and the report | Done (#201, #216, #219-#223) |
| What fits is said before computing: `GET /api/limits/table` / `estimate`, notice with "select the first X s" in the metric view, hint under the selector, cells that will not fit and estimated time in Batch | Done |
| Batch charts: bars per column (pass/fail), scatter metric × metric with linear fit and R², Pearson / Spearman correlation matrix (p-values, Fisher 95 % interval for r, non-significant cells faded), sortable table with rank; `Correlation` sheet in the XLSX | Done |
| Annoyance indices (SIL, Zwicker-Fastl, More 2010, Di et al. 2016) | Done |
| Export WAV / XLSX / CSV, each with a Metadata sheet / `#` header (app and library versions, UTC date, file, calibration, standard, parameters) | Done |
| Project file (.pysqa): files (processed ones as their steps), set-up, comparison, calculated results and Batch in one ZIP, audio optional; opening it puts the screen back without calculating again | Done (#53) |
| Report (HTML / PDF) of the Post-Processing view or of the Batch: results, statistics, charts drawn again on white, small tables, provenance, title, author, organisation, notes and logo; PT/EN; built in the browser | Done (#52) |
| Report as a PDF file made in the browser (no print dialog, works on phones): A4, real text, tables continued with their header, page numbers | Done (#101) |
| App version (footer, About page, `GET /api/version`) and pinned dependencies (`requirements.txt`, `requirements-lock.txt`) | Done |
| **Validation**: reference signals of the standards against expected values, with tolerances (including the official ISO 532-1 Annex B test files, the DIN 45692 sharpness signals and the Zwicker & Fastl roughness curves, downloaded at test time; a known limitation of a model is shown as such), produced by `python dev-tests/validation.py`, run in CI and shown in the Documentation under *Validation* (`frontend/src/pages/Docs/validation.json`) | Done |
| Continuous integration (GitHub Actions: backend tests, validation, `tsc` with zero errors, build, Node tests) | Done |
| Listening test (`/listening-test`): paired comparison, 0–10 scale, semantic differential; headphone check, consent, practice, randomised order; Bradley–Terry, Kendall ζ / u / W; XLSX and CSV in the browser; nothing sent to the server | Done |
| Jury scores as a Batch column and multiple linear regression on the metrics (p, intervals, R², F, VIF, leave-one-out Q²), saved as a user model with each metric's statistic; `Jury regression` sheet in the XLSX | Done |
| Notices that can be closed (or hidden for good when only informative) and an event log in the header (filters, copy, .txt, optional attachment to a bug report) | Done |
| Light and dark theme (Settings: System, Light, Dark; System follows the device and is the default): every colour is a theme token, charts redrawn on white with deeper curve colours (>= 4.5:1) and a light palette of the compared files checked for colour blindness | Done (#56) |
| Home page (`/`) with cards for every page, the steps of a study and the quantities with their reference sounds; header on every page (where you are, session state, page documentation, language, Settings) | Done |
| Roadmap page (`/roadmap`): features of each module today, phases ahead with the live state of each GitHub issue, work in progress | Done |
| Project registry: issue forms, PR template, labels and milestones, `CONTRIBUTING.md`, `CHANGELOG.md`, automatic tag and release per version, deploy only after CI passes | Done |
| Audio playback (Web Audio API) | Done |
| Lossless WAV playback and download (the upload is kept as sent; processed files are 32-bit float) | Done |
| Data Acquisition: microphone calibration wizard (acoustic calibrator or typed sensitivity), carried into Post-Processing | Done |
| Data Acquisition: live rolling spectrogram (5 / 10 / 30 s) and spectrogram of each take | Done |
| Data Acquisition: live sound level meter (dB SPL or dB(A), Leq, Max, Peak) | Done |
| Data Acquisition: exact fixed duration, silence stop and level trigger (counted in samples inside the AudioWorklet) | Done |

---

## Deployment

Hosted on Render (`render.yaml`): one web service, Standard plan (2 GiB, 1 CPU). The build installs the backend,
builds the frontend and FastAPI serves it; `/api/health` is the health check and `main` deploys automatically once the
GitHub checks pass. Each new version is tagged and released on GitHub with its `CHANGELOG.md` notes. How issues, pull requests,
versions and deploys are recorded: [`CONTRIBUTING.md`](CONTRIBUTING.md).
The disk is ephemeral, so the browser keeps a copy of the uploaded files and restores them after a restart.

## License

Copyright (C) 2026 Henrique Alende da Silveira and the PySQA Web contributors.

PySQA Web is free software, distributed under the terms of the **GNU Affero General Public License v3.0**
(AGPL-3.0, see [LICENSE](LICENSE)). It includes code derived from the
[Sottek Hearing Model](https://github.com/acoustics-code-salford/sottek-hearing-model) (AGPL-3.0-only,
M. J. B. Lotinga, University of Salford): `backend/psychoacoustics/ecma_fast/` holds modified versions of its
tonality and loudness functions. If you run a modified version as a network service, the AGPL requires you to offer its
source code to the users of that service.

The IPM (`backend/psychoacoustics/mpi.py`) is original work of Henrique Alende da Silveira's doctoral thesis (UFSC, 2024) and of the
articles cited in the documentation; it is not derived from any third-party code.

Third-party components keep their own licenses. They were checked on 2026-10-25 against the lock files and the installed
packages, and none is under a license that conflicts with the AGPL:

- **Backend (Python).** MoSQITo and aiofiles (Apache-2.0); NumPy, SciPy, soundfile, h5py, Bottleneck, Starlette and Uvicorn
  (BSD); FastAPI, Pydantic, openpyxl and pyuff (MIT); Matplotlib (PSF-based); tqdm (MPL-2.0 and MIT, used unmodified). The
  Sottek Hearing Model is AGPL-3.0-only (above); it declares PyQt6 (GPL-3.0) as a dependency for its interactive plots, which
  PySQA does not use, and the GPL-3.0 can be combined with the AGPL-3.0.
- **Frontend (JavaScript).** React, React Router, Zustand, clsx, Tailwind CSS and Vite (MIT); lucide-react (ISC); Plotly.js in
  its `plotly.js-cartesian-dist-min` build (MIT); jsPDF and jspdf-autotable (MIT) for the PDF report. Every package of `package-lock.json` that states a license has a permissive one (MIT,
  ISC, BSD, Apache-2.0, Zlib, 0BSD, Unlicense, BlueOak-1.0.0, and CC-BY-4.0 for `caniuse-lite`, browser data used by the build tools
  and not shipped). Of the three that state none, `xtend` and `stack-trace` carry an MIT text and `@mapbox/jsonlint-lines-primitives`
  ships no license text (it is MIT upstream); all three come only through the full `plotly.js` tree (with `mapbox-gl`, BSD-3-Clause),
  which is installed as an optional dependency of `react-plotly.js` but is not part of the bundle.
- **Font.** Inter (SIL OFL 1.1), loaded from Google Fonts. The PDF report embeds DejaVu Sans (Bitstream Vera licence, DejaVu
  changes in the public domain), cut down to the characters it uses; the licence is `frontend/src/assets/fonts/LICENSE_DEJAVU`.
- **Data.** The headphone library is built from the SBAF measurements (CC BY 4.0); the attribution is in
  `backend/data/headphones/sbaf/NOTICE.txt`.
