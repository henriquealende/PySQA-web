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

`test_frf` (System Analysis) needs no server: it builds a system with known modes and checks the FRF estimators,
coherence, impact averaging, mode detection and damping, and the UFF/WAV/CSV readers.

`test_static_paths` (no server, `TestClient` with a fake `frontend/dist` set through `PYSQA_DIST_DIR`): the SPA fallback must not serve files outside the
dist folder (encoded `..` segments), normal files, `/assets` and SPA routes still work, and a 500 response carries an error id and no traceback.

`test_channels` (no server): filter, window, weighting and loudness adjustment keep both channels of a stereo file independent (the loudness gain comes from
the louder channel and is the same on both, so the interaural level difference stays), and metric results carry the `calibrated` flag.

`test_octave_iec` (no server): the 1/3-octave bank against the IEC 61260-1 class 1 limits (tones through the whole chain at 44.1, 48 and 96 kHz), mid-band tone, white-noise sum and a tone at a band edge.

`test_aural` (Audio Preparation, phases 1 to 3, the headphone block, the level block, the noise spectrum, the headphone library and the Auralize Salas card): 199 checks on the spherical-head model, the SOFA reader and its azimuth sign, room responses (RT60, EDT, C50, C80, D50), synthetic rooms, background noise, the chain and the API (its own server on port 8350); needs `h5py`.

Other files:
- `test_aweight.js` (Node): the A-weighting filter of the recorder against IEC 61672.
- `archive/` (`docker-test/`, `drive.py`, `stress.py`, `memexp.py`, `probe_wav.py`, `recv.py`, `seed_fidelity.py`, `check_exports.py`; one-off diagnostics, kept for reference): reproduce the old Render Starter plan (512 MB, 0.5 CPU) in Docker; for the current Standard plan (2 GB, 1 CPU) use `--memory=2g --cpus=1` and measure memory.
- `edits.py`: exact-once text replacement; the Edit tool has truncated files on the OneDrive folder.
