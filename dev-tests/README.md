# dev-tests

Checks used while developing PySQA-Web. They are not part of the app.

Server checks (each starts its own server on a port 83xx with a temporary session folder, so
`backend/tmp_sessions` is never touched). Run them from the `backend` folder with its virtualenv:

```
cd backend
.venv\Scripts\python.exe ..\dev-tests\test_jobs.py
```

`test_jobs`, `test_fidelity`, `test_section`, `test_limits`, `test_ids`, `test_export`: 149 checks in total,
all of them must end with `FAILS: 0 []`.

`test_limits_estimate` (starts servers on 8351-8353): the what-fits estimate (`GET /api/limits/estimate` and `/table`) must say "fits" exactly when the compute call is not refused with 413, for several metrics on both sides of the limit, on a 2 GB and a 400 MB server (time bound and memory bound), at 96 kHz, and with limits off. `test_field_type_metrics` (no server): the list of metrics the sidebar says use the field type is the set the backend dispatcher really passes it to.

`test_shortcuts.js` (Node): the keyboard shortcuts of Post-Processing as a pure decision (`utils/shortcuts.ts`): each key does its action; nothing while typing in a box, with a dialog open, with Ctrl/Alt/Cmd, on a held key or during IME composition; Space on a focused button is the button's; the listening keys A, B, 1-8 stay free; the view cycle and the previous/next file; the help lists every shortcut.

`test_fits.js` (Node): the same decisions in the browser (`utils/fits.ts`) on a table in the server's format.

`test_frf` (System Analysis) needs no server: it builds a system with known modes and checks the FRF estimators,
coherence, impact averaging, mode detection and damping, and the UFF/WAV/CSV readers.

`test_uff_files` (no server, #172) runs the UFF reader on the test files of pyuff (MIT: B&K LAN-XI at 65 536 Hz, the same record as
ASCII and binary, a binary file with a wrong byte count and its corrected copy, 8-byte binary values, one FRF in every ordinate type
and spacing, Latin-1 units, a PSD that must be refused) and uploads two of them through the API. `external_files.py` downloads them
from a pinned pyuff commit with SHA-256 checks into `dev-tests/.cache/` (never committed), so the first run needs the network.

`test_static_paths` (no server, `TestClient` with a fake `frontend/dist` set through `PYSQA_DIST_DIR`): the SPA fallback must not serve files outside the
dist folder (encoded `..` segments), normal files, `/assets` and SPA routes still work, and a 500 response carries an error id and no traceback.

`test_formats` (no server, `TestClient`): the upload reads WAV, FLAC and AIFF with one reader (`utils/audio_io.py`): bit-for-bit the numbers of the previous scipy reader for 8/16/24/32-bit integer and 32/64-bit float WAV (extreme samples included); FLAC 16/24-bit equals the WAV of the same samples (waveform, spectrum, metric), is stored and streamed as it came; AIFF is rewritten as float WAV; MP3/Ogg (also renamed to .wav) and damaged files are refused with a readable 400; the limits act from the header; a FLAC session survives a restart and the re-upload of the stored original; 64-bit PCM WAV still loads through the scipy fallback.

`test_multichannel` (no server, `TestClient`): a 4-channel file with a tone per channel: spectrum, spectrogram, 1/3 octave, envelope and waveform of channel k show tone k, pairs of channels, names L/R for stereo and 1..N otherwise; a metric (TNR, loudness) on channel k sees tone k, the cache keeps one result per channel (channel 0 keeps the old key); an invalid channel is a translated 400 on every endpoint that takes one (and a skipped Batch item); the memory budget counts every channel; filter/window/weighting/loudness adjustment keep four independent channels; playback of >2 channels, the export metadata and a restart.

`test_channels` (no server): filter, window, weighting and loudness adjustment keep both channels of a stereo file independent (the loudness gain comes from
the louder channel and is the same on both, so the interaural level difference stays), and metric results carry the `calibrated` flag.

`test_octave_iec` (no server): the 1/3-octave bank against the IEC 61260-1 class 1 limits (tones through the whole chain at 44.1, 48 and 96 kHz), mid-band tone, white-noise sum and a tone at a band edge.

`test_calibrator` (no server, `TestClient`): sensitivity (mV/Pa) from a recording of an acoustic calibrator: synthetic 94 dB and 114 dB tones with known scaling, with noise, hum, a fade-in, a drop at the end, an off-nominal frequency and another full-scale voltage must give the sensitivity within 0.05 dB; the endpoint measures without storing and the result can be applied with `/calibrate`.

`test_float32_storage` (no server, #41): audio is stored as float32 and read as float64; a 24-bit file gives exactly the metrics of the float64 calculation, a float64 file differs by less than 1e-4 relative; sections and channel views are float64, processed files are float32.

`test_accounts_db` (no server of its own, #378): the optional accounts database. Always: without `DATABASE_URL` the app is unchanged
(psycopg not imported), with a database that refuses connections or never answers it starts at once, `/api/health` is ok and analyses work,
the password is not logged. With `PYSQA_TEST_DATABASE_URL` (a Postgres user that may `CREATE DATABASE`; only throw-away `pysqa_test_*`
databases are used): migrations on an empty and a migrated database, six at once, a failing file, the schema (cascade, unique identity,
limits), and a database that is down, comes back and goes away again (through a TCP forwarder). Skipped locally without the variable;
**fails under GitHub Actions** without it (`ci.yml` runs a Postgres service). Locally: `docker run -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:17`.

`test_accounts_api` (#380; `TestClient`, plus one uvicorn on a free port): the accounts backend. Always: the routes of the
contract; the policy version equal to the frontend's (`utils/privacy.ts`); no sign-in provider in a server without keys and
no way to turn a simulated one on; same-origin rule; return address; accounts off and database down (503, analyses untouched); unknown `/api` is a
JSON 404. With `PYSQA_TEST_DATABASE_URL` (same rules as above; **fails under GitHub Actions** without it): sign-in with the
simulated provider (`fake_provider.py`), wrong state and nonce, flow cookie, rotation, expiry, sign-out, `/api/me`, consent,
export, deletion with cascade, isolation between accounts, rate limit, and a server log without token, code or personal data.

`test_google_signin` (#380; no network): the Google provider against `fake_google.py` (token and key endpoints on 127.0.0.1,
RSA keys made by the test). The authorization address; every refusal of the ID token (signature, audience, `azp`, issuer, expiry,
`alg`, unknown `kid`, missing claims) with the accepted case beside it; key rotation and the one-reading-a-minute limit; errors,
timeouts and redirects of the token endpoint; e-mail kept only when verified; registration from the environment; sign-in offered
only on the canonical host and this machine, tools open elsewhere and while Google does not answer; cookie names; nothing secret or
personal printed. With `PYSQA_TEST_DATABASE_URL`, one sign-in into a real database.

`test_accounts_gating` (#382; `TestClient`): the tools that need a free account. Every site sound and measurement record is
recognised (also from an earlier download), altered files are not; signed out: the gated routes refuse own data (401
`account_required`, before any heavy work) and serve examples and files made from them; renamed own files, mixed inputs, a file
replaced under its id, rebuilt sessions, a server restart; open without database or provider and when the database fails. With
`PYSQA_TEST_DATABASE_URL` (same rules): signed in, expired, revoked and invented sessions, a database that stops answering.

`dev_accounts_server.py` (not a test): the backend with the simulated provider for work on the account screens, on
`127.0.0.1` only; needs a local `DATABASE_URL`, then start the frontend as usual and sign in from http://localhost:5173.

`test_security` (no server, `TestClient`, #40): CORS refuses other origins (no `Access-Control-Allow-Origin`) and allows the dev servers and `PYSQA_CORS_ORIGINS`; the bug-report rate limit uses the X-Forwarded-For entry of the trusted proxy, so a forged header does not dodge it.

`test_removed_metric` (no server, `TestClient`): the in-house `fluctuation_strength` (removed in 0.3.0) is gone from the limits, the provenance table and the dispatcher; a request for it gets HTTP 410 in PT and EN with a message that names `fluctuation_ecma` (also in the Batch, as a skipped item); a cached result under the old key is never served and is dropped when a session is restored; `fluctuation_ecma` answers on the same file.

`test_aural` (Audio Preparation, phases 1 to 3, the headphone block, the level block, the noise spectrum, the headphone library and the Auralize Salas card): 199 checks on the spherical-head model, the SOFA reader and its azimuth sign, room responses (RT60, EDT, C50, C80, D50), synthetic rooms, background noise, the chain and the API (its own server on port 8350); needs `h5py`.

`validation.py` (no server) is the validation suite: reference signals of the standards against expected values and stated tolerances; it writes `frontend/src/pages/Docs/validation.json` (the Documentation page *Validation*) and fails if any case fails. Run it again, and commit the JSON, whenever a metric, a filter or a pinned library changes. Its groups "ISO 532-1 Annex B files" and "DIN 45692 test signals" (#162) run the official test signals and result workbooks of ISO 532-1 Annex B.4/B.5 and the 41 sharpness noises of DIN 45692, and "Roughness of AM tones" uses the digitized Zwicker & Fastl roughness curves (Fig. 11.2), and "TNR and PR (ECMA-74)" checks that the tone of MoSQITo's `white_noise_tone_at_442_Hz.wav` is found at 442 Hz: `external_files.py` downloads them on first use from a pinned MoSQITo commit, checks their SHA-256 and keeps them in `dev-tests/.cache/` (ignored by git; third-party files are never committed), so the first run needs the network. A case can carry `known=(pt, en, limit)`: a documented limitation of the model itself (confirmed by independent implementations) is then reported as such and fails only when the deviation exceeds `limit`.

`run_all.sh` runs every backend check below in order (no-server first, then the server ones) and exits non-zero if any fails; it is what CI runs (`.github/workflows/ci.yml`, with `npm run typecheck`, `npm run build` and the Node tests).
Every script must exit non-zero when it has a FAIL.

Other files:
- `test_aweight.js` and `test_worklet.js` (Node, from `frontend/`: `node ../dev-tests/test_aweight.js public/recorder-processor.js`): the A-weighting filter of the recorder against IEC 61672 (fails above 1 dB) and the clipping report of the worklet.
- `gen_docs_data.py`, `gen_docs_frf.py`, `gen_docs_ipm.py`, `gen_docs_modal.py`: rebuild the data of the Documentation figures (`pages/Docs/demo*.ts`) from the app's own calculations (run from `backend/`).
- `test_stats.js` (Node, `node ../dev-tests/test_stats.js`): Pearson, Spearman with ties, least-squares line and R², pairwise correlation matrix, p-values and Fisher intervals (scipy constants) and column ranks of the Batch charts, against constants computed with numpy/scipy.
- `test_config.js` and `test_compare.js` (Node, from `frontend/`: `node ../dev-tests/test_compare.js`): saved configuration (calibration voltage, comparison, old files), comparison palette (contrast and colour-blind distances), resampling and delta, listening keys, merged export sheets. They bundle the TypeScript with esbuild (`ts_load.js`).
- `measure_cost.py` (not a test; run it in the Render Shell: `cd backend && python ../dev-tests/measure_cost.py [--long]`): peak memory growth and time of each metric on 10 and 30 s of synthetic audio, one process per case, fitted to the (base MB, MB per second) of `COST` and the (fixed s, s per second) of `TIME` in `limits.py`, with a JSON block for issue #37. It skips a case that would not fit in the memory free now.
- `edits.py`: exact-once text replacement; the Edit tool has truncated files on the OneDrive folder.
