# PySQA Web

**Sound quality analysis in your browser, with no programming needed.**

[![CI](https://github.com/henriquealende/PySQA-web/actions/workflows/ci.yml/badge.svg)](https://github.com/henriquealende/PySQA-web/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/henriquealende/PySQA-web)](https://github.com/henriquealende/PySQA-web/releases)
[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

### ▶ Open it: **[pysqa.com](https://pysqa.com)**

No installation, and no sign-up for the analyses (Batch and a few advanced tools ask for a free account to compute on your own files; the example sounds and measurements need none). The server sleeps when idle, so the first page may take a moment.

![PySQA Web home page](docs/img/home.png)

PySQA Web is the web version of [PySQA](https://github.com/henriquealende/PySQA) (Python Sound Quality Analyser). You give it sound recordings (WAV, FLAC or AIFF files, or a microphone) and it shows you what they look like and how they are *perceived*: how loud, how sharp, how rough, how tonal. It also measures how a structure vibrates, prepares listening-test sounds and runs the test.

You do not need to write code, install audio tools or know signal processing. Open the page, drop a file, click a metric. With no recording at hand, the empty pages offer **example sounds and measurements**.

The interface and its documentation are in **English and Portuguese** (PT / EN buttons at the top right).

> The pictures below show synthetic sounds and a simulated vibrating structure, the same examples the app offers.

**Contents:** [What is it for?](#what-is-it-for) · [A first session](#a-first-session) · [The modules](#the-modules) · [Glossary](#glossary) · [Run it locally](#running-it-on-your-computer) · [Feature checklist](#feature-checklist) · [Cite](#citing-pysqa-web) · [License](#license)

---

## What is it for?

| If you want to... | Use this page |
|---|---|
| Record a sound with your microphone, check its level in dB SPL and send it to analysis | **Data Acquisition** |
| See a sound as a waveform, spectrum, spectrogram or order map, and compute loudness, sharpness, roughness, tonality... | **Post-Processing** |
| Analyse many files at once, chain processing steps and judge each part against limits | **Batch** |
| Find the resonances, damping and mode shapes of a structure from a hammer or shaker test | **System Analysis** |
| Place a sound in a room, around a head and on headphones to prepare a listening test | **Audio Preparation** |
| Run a listening test and relate the scores to the metrics | **Listening test** |
| Learn what each control and metric means, with animated figures and references | **Documentation** |
| See what comes next and what is being worked on now | **Roadmap** |

All pages are in the side menu.

---

## A first session

1. Open **Post-Processing** and drop one or more `.wav` files on the box at the top left (or choose *Try with example sounds*).
2. Click a file in the list: in the **View** tab you see its waveform and spectrum. Switch to Spectrogram, 1/3 Octave, Envelope or Orders with the buttons under the tab.
3. Open the **Metrics** tab and pick one (for example *Loudness ISO 532-1*). A progress bar shows the calculation.
4. Use the **Process** tab to filter, weight, trim or adjust the loudness; the result is a new file.
5. Open **Batch** to compute several metrics for several files, see them in charts and export the table to Excel.

If something goes wrong, every page has a **Report a bug** button at the bottom of the side column.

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

The main workbench. Load WAV, FLAC or AIFF files, look at them in five ways, compute psychoacoustic metrics, clean the sound with filters and compare files.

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

![Order analysis of a motor run-up: RPM × order map](docs/img/post-orders.png)

**Psychoacoustic metrics.** These numbers try to describe what a person hears rather than what a microphone measures. Choose one in the **Metrics** tab; the plot shows how it evolves over time (top) and how it is spread over frequency (bottom), with the global value above the plot.

![Roughness of three modulation depths, compared](docs/img/post-metric.png)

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

![Process tab: filter with a before/after preview](docs/img/post-processing.png)

**Batch** (its own page, `/batch`; files, calibrations and sections are shared with Post-Processing). Tick the files, choose the columns with **Add column** (metrics by group, annoyance indices and your own models, with a search and ready-made sets such as classic psychoacoustics N, S, R, F), press **Compute**, and get one table you can sort (with a rank column), give pass/fail limits and export to Excel (XLSX) or to a report (HTML / PDF: the table, pass/fail summary per limit, ranking, a bar chart per column, the correlation table with p and 95 % CI, the jury regression, the formulas of the computed columns and the calculations that were skipped). Under the table, the **Charts** area has a bar chart per column (limits coloured), a metric × metric scatter plot with a least-squares line (equation, R², Pearson r, Spearman ρ) and a Pearson/Spearman correlation matrix (with a warning below 5 files); the XLSX then also has a *Correlation* sheet.

**Batch > Processing flow** chains processing blocks and analyses for every ticked file, the way node-based acquisition suites do: a common trunk (trim, gain, A/C weighting, zero-phase Butterworth filters, Tukey/Hann windows) and branches with their own blocks and analyses (narrow-band and 1/3-octave spectra, envelope spectrum, order cuts × RPM from a tachometer or the sound, any metric with its time and specific curves). The curves of every file are overlaid with Δ against the first, downloadable as CSV, and the single values (total level, peak, maximum of each order cut, global/N5/max of a metric) become Batch columns. Nothing is written to the file list; the server runs one file at a time, and the same chain on a file is processed once (`POST /api/flow/run`). On a computer the flow is edited as a canvas of linked boxes (drag blocks from a palette); a Vold-Kalman block keeps or removes orders before the analyses; the flow is saved as a `.pysqa-fluxo` file and inside the project, and its results export to Excel (one sheet per chart) and to the HTML/PDF report.

![Batch table with a bar chart](docs/img/post-batch.png)

![Batch processing flow: 1/3-octave spectra of three files](docs/img/batch-flow.png)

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

![Modal (MDOF) view: stabilization diagram and chosen modes](docs/img/analysis-mdof.png)

The pictures use the example shaker test, a simulated bar of three masses with exact modes at about 44, 99 and 140 Hz. Peaks where the coherence is low are flagged as unreliable by the app itself.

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

Runs a **listening test** with the stimuli you prepared, one listener at a time, on the lab computer. Everything stays in the browser: the test, the sounds and the answers are never sent to the server. Where the site has accounts, creating, editing or copying a test asks for a free account; running a test (also a `.pysqa-teste` file you received), answering it, the results, the exports and a ready example test (four synthetic sounds of the site) need none.

1. **Build**: pick the stimuli (from Post-Processing or the computer; they play as they are, with their level at the ear when the playback is calibrated), the method (paired comparison, 0–10 annoyance scale per ISO/TS 15666, or semantic differential), the question, the order (drawn per listener), practice trials, breaks, the consent form and the optional questions (age band, known hearing problems). Save it as a `.pysqa-teste` file to run the same test on another computer.
2. **Run**: full screen, without the app's menu: consent, reference sound (as loud as the loudest sound), headphone check (Woods et al., 2017), every sound once before starting (optional), practice, trials (the answer opens only after the sounds played to the end; response times are recorded), breaks and "Thank you". Answers are saved after every trial; an interrupted test can be resumed.
3. **Results**: Bradley–Terry scale with a bootstrap 95 % interval, each listener's Kendall ζ (flagged below 0.5, never excluded without you), the group's agreement (Kendall's u or W) with its significance (exact test, Friedman), the tendency to pick the first sound (binomial test), mean ratings with Student intervals, and XLSX / CSV exports with the metadata, made in the browser.
4. **Relate to the metrics** (Batch > *Jury and regression*): the scores become a *Jury* column (ln π of Bradley–Terry, mean rating, or a `name;score` CSV from a test run elsewhere), matched to the files by name; a multiple linear regression on the chosen metric columns gives coefficients with p and 95 % intervals, R², F, VIF and leave-one-out Q², and the equation can be saved as your own Batch model.

---

### Documentation

A full help section inside the app, in Portuguese and English, with the theory, guided examples and the references behind every module. Open it from the side menu, or with the book button in the header for the page you are on. Animated and interactive figures show how the calculations behave. Its **Examples** page has scales to hear a sensation low, medium and high (opened together and compared in Post-Processing), two synthetic scenes to try the views and three simulated vibration tests for System Analysis, with the exact modes they should give. Its **Glossary** explains every term in plain words, with what a high or a low value means, a small drawing where a picture helps and, where there is one, the reference sound to listen to.

![Documentation page](docs/img/documentation.png)

---

## Glossary

| Term | Meaning |
|---|---|
| **WAV**, **FLAC**, **AIFF** | Lossless audio files; the formats this app reads |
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

PySQA Web can run locally so your files never leave your machine (and the hosted size limits do not apply). Install once:

| Tool | Version |
|------|---------|
| Python | 3.12 (the version the dependencies are pinned and tested with) |
| Node.js | 20.19 or later, or 22.12 or later |

Then open **two terminals** in the project folder:

| | Windows (PowerShell) | Linux / macOS |
|---|---|---|
| Backend, http://localhost:8000 | `.\start_backend.ps1` | `./start_backend.sh` |
| Frontend, http://localhost:5173 | `.\start_frontend.ps1` | `./start_frontend.sh` |

Open **http://localhost:5173**. On the first run the scripts create `backend/.venv` and install everything; the API docs are at http://localhost:8000/api/docs.

> On Windows, local scripts may need: `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`

<details>
<summary><b>Manual setup, without the scripts</b></summary>

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate          # Windows
source .venv/bin/activate       # Linux / macOS
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

```bash
cd frontend
npm install --legacy-peer-deps
npm run dev
```

</details>

**Reproducible versions.** `backend/requirements.txt` pins every direct dependency (`==`); `backend/requirements-lock.txt` is the full environment the tests and the validation page were run with (`pip install -r requirements-lock.txt` reproduces a result exactly). `GET /api/version` and every export say which versions produced a number.

**Validation.** `python dev-tests/validation.py` checks the metrics against reference signals of the standards; the results are in the app under *Documentation > Validation*.

**ECMA-418-2.** Loudness, roughness and tonality use the [`sottek-hearing-model`](https://github.com/acoustics-code-salford/sottek-hearing-model) package and leaner copies of its functions in `backend/psychoacoustics/ecma_fast/`.

**Server and hosting:** resource limits, bug reports, session recovery and deployment are in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md). What each folder is: [`PROJECT_MAP.md`](PROJECT_MAP.md). How to contribute: [`CONTRIBUTING.md`](CONTRIBUTING.md).

---

## Feature checklist

<details>
<summary><b>Show the full list</b></summary>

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
| Sensor library in the free account (microphones, accelerometers, hammers; calibration validity, CSV), picked when calibrating; a copy goes to metadata, report and project; channel calibration of records in volts in System Analysis | Done |
| Calibration badge on every file of the list (cal X mV/Pa / uncal) | Done |
| Target sets per product: Batch limits and flow masks, in the free account or as a `.pysqa-metas` file; never passes a file while a limit of the set is not checked | Done |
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

</details>

---

## Citing PySQA Web

If you use PySQA Web in a study, please cite it. GitHub's **Cite this repository** button (top right of the repository page) gives APA and BibTeX from [`CITATION.cff`](CITATION.cff). State the version you used: every export records it.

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
- **Font.** Inter (SIL OFL 1.1), served by the site itself (`frontend/src/assets/fonts/`, licence `LICENSE_INTER`). The PDF report embeds DejaVu Sans (Bitstream Vera licence, DejaVu
  changes in the public domain), cut down to the characters it uses; the licence is `frontend/src/assets/fonts/LICENSE_DEJAVU`.
- **Data.** The headphone library is built from the SBAF measurements (CC BY 4.0); the attribution is in
  `backend/data/headphones/sbaf/NOTICE.txt`.
