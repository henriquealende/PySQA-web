# Changelog

Every version of PySQA Web, newest first. The version lives in `backend/version.py` (and `frontend/package.json`); when a new one
reaches `main` and CI passes, `.github/workflows/release.yml` tags the commit `vX.Y.Z` and publishes this section as the GitHub release.
Changes not released yet go under **Unreleased**. Numbers that change are always said: a result that differs from the previous version
is listed under *Results that change*.

Format: [Keep a Changelog](https://keepachangelog.com/); versions: [Semantic Versioning](https://semver.org/) (0.x: anything may still change).

## [Unreleased]

### Results that change
- **Batch limits and uncalibrated files** (#409): a limit typed in the table no longer passes nor fails a value of an uncalibrated file;
  the file reads *Not judged*, with the reason and how to calibrate, in the table, chips, bar chart, XLSX and report, as with a target
  set. A level limit is still judged, in dBFS, when every file of the table is uncalibrated
  and the number is one a dBFS level can reach (66 can only be dB SPL). Tonal audibility, modulation depth and IPM
  do not depend on the recording gain (`dev-tests/test_level_independent.py`) and are judged without calibration, with and without a set
  (before, a set did not judge them). With a set applied, a value the calculation did not return now reads *No value*. Verdicts of
  calibrated files and all metric values are unchanged.

### Added
- **Target sets per product** (#402): the Batch limits (statistic and unit of each one) and the absolute limit blocks of the flow
  (curve masks, bounds on a value) kept as a set, saved in the free account or as a `.pysqa-metas` file, applied with a preview of
  what changes. The set and its saved date are shown on the table, XLSX, report and project file. A file is never shown as passed
  while a limit of the set is not checked (no column, no value, other statistic, uncalibrated file or another scale); limits typed
  without a set behave as before. New migration `0003_target_sets.sql`.
- **Privacy policy version 2026-12-31.3** (#402): the account may keep target sets, so people who have an account are asked to read
  and accept it again.
- **Sensor library in the free account** (#401): microphones, accelerometers and hammers (name, maker, model, serial number, sensitivity,
  full scale, calibration date and validity), picked in the calibration of Post-Processing, Batch, Data Acquisition and System Analysis and
  managed there or in *My account*, with CSV import and export. A calibrated file keeps a copy, written in export metadata, report and
  project file; a notice warns of an expired or expiring calibration. Typing works as before, without an account. New migration
  `0002_sensor_items.sql`.
- **Privacy policy version 2026-12-31.2** (#401): the account may keep the sensors a person registers, serial numbers included, so people who
  have an account are asked to read and accept it again.
- **Channel calibration in System Analysis** (#401): records in volts (or WAV) can be divided by each sensor's sensitivity (mV/N,
  mV/(m/s²), mV/g, mV/Pa). Without it the calculation is the same as before.
- **Listening test with a free account** (#404): where accounts exist, creating, editing or copying a test asks for one; running a test
  (also a `.pysqa-teste` file you received), answering, the results and the exports never do, and tests made before still open. A ready
  **example test** (four of the site's synthetic sounds, paired comparison) opens from the page without an account. Tests, sounds and
  answers still stay only in the browser. Without accounts (local install) the page is as before.
- **Batch and the free account** (#403): where accounts exist, *Compute* on the Batch page with your own files asks for a free account
  before the first calculation, and goes on after signing in. The page, the columns, results opened from a project and the example
  sounds stay open, and so do the same metrics in Post-Processing. Installations without accounts are unchanged.
- **Batch models, processing flows and preferences in the account** (#384): where accounts exist and you are signed in, *Account* in the
  processing flow and in the model editor saves to the account and opens what was saved; *My account* lists, renames and deletes them and
  holds theme, language and start page. The first time an account is used in a browser with something to take, it is offered. The browser
  stays the default: nothing is sent or replaced without asking, and nothing local is deleted. No audio and no results. The saved items
  are in the data export and go with the account.
- **Sign-in with Google, server side** (#380, second part): OpenID Connect with PKCE, only the basic scopes (name and e-mail), no
  Google token kept, and the e-mail stored only when Google says it is verified. It is **off until the server has its two keys**
  (`PYSQA_GOOGLE_CLIENT_ID`, `PYSQA_GOOGLE_CLIENT_SECRET`). It is offered only on pysqa.com (`PYSQA_CANONICAL_HOST`) and on the
  developer's machine; on the old address there is no sign-in and every tool stays open, as also while Google does not answer. The
  session cookie is now `__Host-pysqa_session`. Microsoft is left for later. New dependency: `PyJWT[crypto]`.
- **The advanced tools and the free account, on screen** (#383): where accounts exist, the processing flow, the MDOF modal analysis and
  Vold-Kalman computing on your own file open a dialog that names the tool and offers to sign in or to use an example; after signing in the
  calculation goes on. Files made with Vold-Kalman that cannot be rebuilt without an account stay kept in the browser, with a notice.
  The home page, About and the documentation of the three tools mention it only where accounts exist.
- **Screens of the optional account** (#381): *Sign in* in the header and in the phone menu (Google or Microsoft, with the acceptance of the
  privacy policy), *My account* (profile, data export, deletion) and sign out. What is open (files, calibration, settings, results) is kept
  across the trip to the provider. All of it appears only where the server reports accounts as enabled: with no provider configured, the
  site is unchanged.
- **Privacy policy** (PT and EN) in Documentation > Privacy, linked from the footer (#379), with the data controller and the contact
  contato@pysqa.com.
- **Privacy policy for the optional account** (version 2026-12-31, #379): sign-in with Google, what the account keeps and for how long, the
  two sign-in cookies, and how to download or delete the data.
- **Groundwork for optional user accounts** (#378): a Postgres database set by `DATABASE_URL`, with numbered SQL migrations applied
  once at start-up, and the API contract the next steps follow. There is no sign-in yet and nothing changes in the app. Without
  `DATABASE_URL` (local installs) the accounts are off; with the database down the analyses work as usual. `/api/health` also reports
  `accounts`. New dependencies: `psycopg` and `psycopg-pool`.
- **Accounts, server side** (#380, first part): sessions, profile, export and deletion of the account (`/api/me`), sign-out, the list
  of sign-in providers and everything of the sign-in that does not depend on one. No provider is connected yet, so the site still
  shows no sign-in and everything works as before.
- **Advanced tools with a free account, server side** (#382): where accounts are enabled, the Batch processing flow, the modal (MDOF)
  analysis and Vold-Kalman ask for a free account to compute on your own file. The site's example files, and files made from them,
  work without one, and so does everything else. With no sign-in provider or database, or with the database down, everything is open;
  today no provider is connected, so nothing changes.

### Changed
- **One menu in the header** (#391): settings, keyboard shortcuts, the page tutorial and the event log moved from separate icons into one menu
  (the gear; your initial when signed in, together with *My account* and *Sign out*). PT/EN and the page documentation stay in the header. On a
  phone the same entries are in the ☰ menu, which now also has Settings. New errors and warnings are still counted on the menu button.
- An unknown `/api/...` address now answers 404 (JSON) instead of the web page.
- The site's address is now **https://pysqa.com** (#385). The old `pysqa-web.onrender.com` keeps working, without a redirect, and shows a notice
  on how to take along what is saved in the browser, which is bound to the address.
- The contact in Documentation > About is now contato@pysqa.com.
- The Inter font is served by the site itself: opening it no longer asks anything of Google Fonts. Same files, same look.

### Fixed
- The limits on sign-in attempts and bug reports per address now work on the live site: `PYSQA_TRUSTED_PROXY_HOPS` is 2 in `render.yaml`
  (with 1 they read an address of the host's own proxy, which varies). How to check it is in `docs/DEPLOYMENT.md`.
- Batch processing flow: the cache of the processed signal now tells apart two recordings with the same id (another session, or a file
  replaced by one of the same length), instead of possibly calculating with the other's signal (#395).
- The texts of the event log and of the System Analysis records now say what happens: the log box of a bug report starts checked, and the
  records may be discarded after about 30 minutes without use.

## [0.7.0] - 2026-12-27

**Highlights:** order and RPM analysis with Vold-Kalman; MDOF modal analysis; batch processing flow with limits and a verdict per part;
Post-Processing with View / Metrics / Process tabs; report, project file, undo and light theme; more validation cases and animated documentation.

**Before comparing with numbers from 0.6.0, read *Results that change*.** The main ones: uncalibrated sound levels are now in dBFS
(90.97 lower than before) and 0 dBFS of the 1/3-octave bands is a full-scale sine; low-pass, high-pass, band-pass and band-stop filters now
follow their nominal response (-3 dB at the cutoff, not -6 dB); the low 1/3-octave bands and A/C-weighted levels changed where they were
read near the ends of a file; MDOF residues, shapes and suggested poles changed; Audio Preparation files made with a room and a direction
are different.

### Results that change
- **Sound level (LAF, LAS) of a file without a calibration** is in dBFS, 0 for a full-scale sine (#345): 90.97 lower than the "dB" shown
  before, which looked like a sound pressure level. The same in the result card, the charts, Batch, Excel and the report; a pass/fail
  limit or a weighted model on the level of uncalibrated files needs its new value. Calibrated files do not change.
- **Frequency of a peak in the spectrum** (#344): a drawn point is placed at its loudest line, not at the middle of the lines it stands
  for (a 3000 Hz tone read 2997 Hz), also in the envelope spectrum. The levels do not change.
- **Audio Preparation, a room with a measured HRTF (SOFA)** (#349): the reverberation follows the room and no longer the scale of the SOFA
  file (0.03 to 3 times gave a direct-to-reverberant ratio from -43 to -3 dB). With the built-in head, the first 2.5 ms of the room, which were
  dropped, now count with the direct sound: the ratio rises by 0.7 to 2 dB in rooms of 3 to 200 m³ (the total level does not change).
- **Audio Preparation, measured room responses** (#349): the direct sound goes through the head as it was measured, from its arrival (20 dB below
  the peak). Before, a loudspeaker with a limited band lost 3 to 12 dB of direct sound, a stronger reflection deleted it, and a
  band-limited BRIR lost part of its difference between the ears.
- **Audio Preparation, room with an HRTF** (#361): the reverberation has the same energy at every frequency in both ears. With a source in front, one ear
  got up to 7.7 dB more or less in the low octaves. Every file made with a room and a direction changes a little.
- **Audio Preparation, synthetic rooms** (#362): the room is made at the sampling rate of the audio. A room made with a 16 kHz file and used on
  a 48 kHz one lost over 30 dB above 9 kHz; at other rates than 48 kHz a reopened chain now gives the same file. An uploaded response at a lower rate gives a warning.
- **Audio Preparation, target level with a compensated headphone** (#363): the level holds at the ear, after the headphone (it was -4.4 to +0.8 dB(A) off with
  pink noise on 45 headphones of the library).
- **Room responses** (#366): T20 at 125 and 250 Hz is right when the file starts at the direct sound; C50, C80, D50 and EDT count from the arrival of the
  sound, not from a later stronger reflection.
- **Audio Preparation, reverberation of a room with a measured HRTF (SOFA)** (#367): it goes through the mean response of the set over all directions, so it
  has the colouring of the head and ear, as the direct sound has. Before it had none: with an ear resonance of 12 dB at 3 kHz the reverberation was
  12 dB too soft there. The built-in head does not change.
- **Audio Preparation, stereo with one polarity reversed** (#367): the strongest channel is used, and the result says so; the sum was silence.
- **Noise chart of Audio Preparation** (#367): the 20 Hz band is measured (it read -197 dB), and the lowest bands are finer.
- **Listening test, reference tone and headphone check** (#330): as loud, in dB(A), as the loudest sound of the test, not always -20 dBFS.
  The level warning uses the A-weighted maximum in 125 ms, not the RMS of the file: an impulsive sound with pauses hid 10 dB or more.
- **System Analysis, CSV with rounded times** (#143): the exact sampling rate (5120 Hz with 6 decimals was read as 5128.2) and the samples of the file.
  They were interpolated, which took 1.1 dB at 1 kHz and 4.6 dB at 2 kHz from each channel. Also for UFF records with their own time axis.
- **Modal analysis** (#271): at high orders a steady mode is no longer lost when a noise pole passes beside it (1 of 10 noise draws at order 80); a second pole
  of the same mode is named in the fit in every draw (it was in 7 of 10); a mode lost because the lines are too coarse is named in a warning, and
  the resolution warning of a mode says that its shape loses precision too.
- **ECMA-418-2 loudness in words** (#293): phon and "low / moderate / high" from the scale of ECMA-418-2. A 1 kHz tone at 60 dB read "about 55 phon, low".
- **SOFA at another sampling rate** (#352): the gain is kept (it was -9.5, -0.7 and +6.0 dB for 48 kHz on 16, 44.1 and 96 kHz audio).
- **Keep the recording level** with more than one channel (#353): the energy mean of the channels, 3 dB higher than before for
  uncorrelated stereo.

### Fixed
- **CI** (#371): the reference files of the standards are cached between runs (still checked by SHA-256), so a busy download server no longer fails the validation.
- **Listening test** (#330): stopping a sound or changing from A to B no longer clicks (15 ms fade), and a sound that starts or ends abruptly is named when building the test.
- **Audio Preparation** (#367): with a target level, the preview of a file that starts with 12 s of silence plays and says so (it was an error).
- **Audio Preparation, number fields** (#350): what is typed counts, and the limits apply on leaving the field. Azimuth -45 became 45 (the other side)
  and a full-scale level of 94, 105 or 120 became 160 dB.
- **Audio Preparation, saved chain** (#351): it carries the room in use, not numbers typed in the form and never generated. Reverberation
  times keep the range of the page (0.02 to 6 s) when a chain is opened.
- **Report** (#294): the legend of compared files has the colours of the curves, also in the light theme.
- **Excel** (#295): small values keep their digits (0.0006 showed as 0.001, 0.00001 as 0.000). The stored values were right.
- **Loudness adjustment with a silent file** (#296) says so, instead of making a copy without a gain.
- **Audio Preparation, files with invalid values** (#367): a room response or a SOFA with NaN is refused (it made a silent file without a warning), and a
  SOFA without measurements no longer gives an internal error.
- **Audio Preparation, after a server restart** (#365): files made with a scene or a synthetic room are restored like the others.
- **Audio Preparation, names of the created files** (#356): the name says the room, the reverberation, the direction, the distance, the noise, the
  headphone and the level that were set; the same settings twice are numbered. Stimuli that differed only in level had the same name. The file lists, the comparison
  panel, Batch and the listening test show long names in full, on more than one line.
- **Audio Preparation, distance with a room** (#358): the page warns that it also changes the direct-to-reverberant ratio, with a button back to 1 m.
- **Audio Preparation on a phone** (#359): the card of the created file is readable (its text was in a column 31 px wide).
- **Audio Preparation, scenes** (#354): a scene starts with the reverberation at 0 dB, not with the adjustment of the scene before.
- **Cursors of the spectrogram** (#343): from the third click on they landed at another time and frequency, or were ignored. The double click that
  undoes the zoom leaves them where they were, and on a phone the buttons of the compared files no longer cover the chart.
- **A narrow tone in the spectrogram** (#344) could vanish on a small chart: each row now shows the loudest of the lines it stands for,
  and the cursor goes to that line. Zooming in shows the lines one by one.
- **No Δ % for values in dB** (#345), which has no meaning.
- **Estimated time of a calculation** (#346): the median of the latest runs, so a cold start or two calculations at once no longer
  inflate it; on a local server the wait says when another calculation is running beside it.
- **Phone** (#347): the folded result shows A, B and Δ without cutting them, the file name has the whole width of its button, and a
  phone on its side gets the phone layout (the chart had no room).
- **Charts on a phone** (#341): a finger on a chart scrolls the page (it was held there, and on the waveform could change the
  section); a tap shows the values and *Turn on zoom and selection*, under the chart, gives the fingers to it. The chart tools moved
  to that row (they covered the top axis), the labels of the top axis no longer overlap, and the chart shows about three times as much
  when a file opens (222 to 242 px of 664, was about 75): actions beside the file name, player on one row, footer at the end.
- **Charts after changing the language**: with a chart open, PT/EN redrew the axes with a wrong range under the same curve (a 3 kHz
  tone read 18 kHz) until the page was reloaded. The values and metrics were right.
- **Listening test on a phone** (#328): the Results export buttons wrap instead of being cut, the tables scroll inside
  their card (bars hidden under 640 px), and the semantic differential shows both adjectives above seven points as wide as
  a finger (were about 16 px).
- **Listening test, third independent review, wave 3** (#321-#325):
  - Opening a test's answers file in its copy moved the sessions out of the original (same session ids): sessions from
    another test now get ids of their own, stable across reopenings; the fingerprint also covers the design (both orders,
    presentations).
  - *Open answers* is offered on a test with no answers yet (another computer), where it was missing.
  - A listener code used by two sessions (two computers at P01) is reported; the answers export has a *Session* column.
  - With unanimous listeners the bootstrap interval had zero width and was labelled 95 %: no interval, with a notice.
- **Listening test, second independent review, wave 2** (#313-#317):
  - The answers file is read only by a test that means the same thing: its fingerprint now covers the order of the sounds,
    the scale ends and the adjective pairs, and is checked even when the id matches (an edited copy with reordered sounds
    took the answers for the wrong sounds). Files of 0.6 are still read by the same test.
  - A failed write during a session is shown on the listener's full-screen page with *Download answers*; closing while it
    still fails downloads a `.pysqa-respostas` file (the answers lived only in memory, unseen).
  - Batch, jury CSV: quoted fields are read (`name,"3,5"` = 3.5, was dropped); `name,3,5` is left out and reported
    instead of read as 3; later lines without a number are reported.
- **Player on a phone**: the seek bar had almost no room and the volume slider and the time ran off the edge. On a phone the
  seek bar now takes its own row and the buttons (play, stop, A/B/C, mute) share the row below; the volume slider is left out
  there (iOS ignores the page's volume, the phone's buttons set it). Desktop unchanged.
- **Listening test: "New test" did nothing** (regression of wave 1, #304): a test being built has no sound yet, and the
  field-by-field check applied to tests read back from the browser refused it as corrupt. Tests in this browser are checked as
  drafts (no minimum number of sounds); a `.pysqa-teste` file still needs enough sounds to run.

### Added
- README rewritten around the live site, with current screenshots, corrected requirements and server limits; hosting notes moved to `docs/DEPLOYMENT.md`; `CITATION.cff` added.
- **Documentation: animated figures** for what was text only: orders (a run-up in Hz and in orders), ramps, the batch flow and its
  robust reference, the MDOF stabilization diagram and mode shapes (`dev-tests/gen_docs_modal.py`), the listening test (session,
  headphone check, Bradley–Terry, circular triad), Audio Preparation (chain, direction, Schroeder decay, headphone compensation) and
  the spectrogram's time against frequency resolution. PT and EN; with reduced motion they start still. Outdated texts fixed: the six
  tools in About, audio kept in 32 bits, several inputs and UFF in the System Analysis feature map.
- **Post-Processing > Process: Ramps** (#372): fade-in and fade-out in ms at the ends of a stretch, with the middle untouched; preview, history and undo
  like the other tools. The listening test's warning about sounds that click points to it.
- **Listening test: hear every sound before starting** (#329), once, in a random order and without answering (step 4, on in new tests). The practice trials
  draw sounds without repeating while there are new ones.
- **Listening test: significance** (#331): p of Kendall's u (exact), Friedman's test for the ratings and a binomial test of the tendency to choose
  the first sound, on the page and in Excel. The Student interval is cut at the ends of the scale and marked.
- **Audio Preparation: level of each ear** (#364): the result shows left, right and their energy mean, which is the target level.
- **Audio Preparation: direction on or off** (#357): the HRTF can be switched off, to apply only the room, the noise, the headphone or the level; the
  choice is saved in the chain.
- **Post-Processing: View, Metrics and Process tabs** (#336): three tabs above the chart, in sight on a phone too. *View* has
  the five views; *Metrics* lists every metric by group with one line on what it tells, says how much of the file fits before
  calculating, remembers the recent ones and shows the options the metric uses (field type, tonality precision, binaural)
  beside it (they were in the side panel). Each tab comes back to what it showed. The processing button on a file's row no longer waits for the pointer.
  The M key opens the Metrics tab.
- **Post-Processing, usability evaluation** (#338): *Compare with the original* makes the original A, so Δ is processed minus
  original; a step already applied is shown as done, with the measured result, instead of being offered again on its own result;
  a compared file chosen as A trades places with the old A, and undo keeps the comparison; the folded result and the file
  button say when a file is not calibrated; values a filter cannot take are said beside the field; choosing a group of metrics
  shows its metrics; files can be chosen by keyboard; removing a file asks first; the calibration opens from the header.
- **Post-Processing on a phone: file switcher** (#338): the name of the file on screen is a button at the top; it opens a sheet to
  change the file, compare another one with it, open more files or go to the calibration.
- **Post-Processing: Process tab** (#337): the filters, equaliser, weighting, window, trim and loudness adjustment left their
  window for an area of the page, with a preview of the spectrum or waveform before and after that follows every change. Trim is
  new as a tool; stretches are given in seconds. After Apply the new file is selected and *Compare with the original* overlays
  the two. Each processed file shows in the list what was applied to it, from the original. The Kaiser window was drawn with
  another shape than the one applied; the file was right.
- **Roadmap by page**: the Roadmap opens with one card per page of the site (what comes next, in work first, what it does
  today and what was delivered); the phases are the second view. The independent reviews have a phase of their own, and the
  listening test's next improvements are on it (phone layout, familiarisation, ramps, significance tests).
- **Listening test, researcher code**: an optional code set when building the test; leaving the listener's screen (Stop,
  Close, Next listener, See results) asks for it, so a listener does not open the results by mistake (a guard against
  slips, kept unencrypted in the test file).
- **Listening test, end of a session**: the end card has a line for the researcher (answers saved, or not) with *Next listener*
  and *See results*; closing confirms the saved session and its trials; Results reminds to keep a copy with *Save answers*.
- **Listening test, end screen**: an animated card (gradient, the check drawn, the number of trials answered) thanks the
  listener; still, without motion, when Settings or the system ask for reduced motion.
- **Post-Processing, independent review, wave 3** (#308-#310): the LAF/LAS meter starts as if it had been running before the
  recording (initial state = mean square of the first τ), so a stationary sound reads its level at any length (a 60 dB tone of
  5 s read LASmin 58.01 and L90 58.78 dB; the maximum still comes from the meter switched on with the sound). The envelope
  spectrum corrects the coherent gain of the Hann window (components read 6.02 dB low) and gives the mean at 0 Hz. A processed
  file shorter than 50 ms (a window of a few samples) is refused with the length that works, instead of a file every view and
  metric failed on. 9 more checks in `dev-tests/test_postprocessing_truth.py`; the 6 on the defects fail on the previous version.
- **Listening test, independent review, wave 1** (#299-#306): when a sound wins (or loses) every comparison the Bradley–Terry
  maximum-likelihood scale does not exist; the page detects it, warns, and estimates with half a win added to each side of every
  compared pair, the same estimator in the point estimate and the bootstrap (π₁ had depended on the iteration cap: 0.985 / 0.9985 /
  0.99985, and the interval did not contain the estimate); never-compared groups are flagged. Every headphone-check attempt is kept
  (a retry erased a fail). A warning above 85 dB SPL at the ear and a confirmation above 100 dB SPL; the default consent no longer
  promises "safe levels". The sampling rate and channels come from the file header, not from the AudioContext (48 kHz files read
  44.1 kHz). Answers file `.pysqa-respostas` (save, open, merge by session across computers), persistent storage requested and its
  state shown, exports carry unfinished sessions with their status. A `.pysqa-teste` is checked field by field before it is saved,
  and a broken stored test no longer blanks the page. Listener exclusions are saved with the sessions and apply in Batch. 19 more
  checks in `dev-tests/test_jury.js`.
- **Post-Processing, independent review, wave 2** (#287-#292): LZmax and LAmax of the signal statistics start the Fast meter from
  zero, as the LAF metric (a tone starting at its peak read 90.97 dB for 87.96; a click at sample 0, 82.7 for 65.5). Processing is
  checked on the server: a notch at 0 Hz (it hung a worker), Q 0 (a 500), more than 500 harmonics, an EQ gain beyond ±24 dB, a band
  with low > high and a full-scale voltage of 0 V are refused with the next step, and filters hold the compute slot with a time
  estimate. The harmonic notch runs forward and backward with Q·√(1+√2), the same -3 dB bandwidth f/Q as wave 1, about 4 times
  faster (10 s at 50 Hz: 1.3 s). A long PSD is reduced by the power mean of each bucket (white noise in one 20 s block read up to
  +9 dB), the line spectrum keeps the maximum and says so, and the export carries up to 262 144 lines at full resolution. The envelope
  is in pascals and dB SPL for a calibrated file. The upload refuses files shorter than 50 ms or with NaN/Inf samples.
  `dev-tests/test_postprocessing_truth.py`: 15 more checks, each failing on the previous version. The Roadmap page lists the
  improvements of Post-Processing, the Batch processing flow and System Analysis, and its module texts describe them.
- **Post-Processing, independent review, wave 1** (#276-#284): the loudness adjustment reads each file in pascals with its own
  calibration (two microphones: 66.9 sone for a 4.06 sone target → 4.064). Filters have the response their name promises: zero-phase
  in the frequency domain with the exact magnitude (Butterworth order 4 = 24 dB/octave and -3 dB at the cutoff, Linkwitz-Riley -6 dB;
  was forward-backward, 48 dB/octave and -6 dB), the harmonic notch's Q is its own, the 1/3-octave equalizer has the IEC 61260-1
  band edges (neighbouring bands overlapped). A calibrator recording without a tone at the given frequency is refused and names where
  the tone is (a 250 Hz pistonphone read as 1 kHz gave 1.7e-8 mV/Pa). The SII of an uncalibrated file is refused, and the sentence in
  words gives no band without calibration. Exports and the report carry the headline value of the card (N5 for ISO 532-1), whether the
  file is calibrated, a *Statistics* sheet and the processing history of a derived file. Δ is not drawn between a calibrated and an
  uncalibrated file. The signal statistics follow the section. Silence, very short files, an inverted section, a window outside the
  file and a cutoff past Nyquist answer with a message instead of a 500. Results carry DC, clipping and double-weighting warnings.
  New `dev-tests/test_postprocessing_truth.py` (29 checks; on the previous version 13 of the first 15 fail and the run stops at the window's 500) and `test_headline.js`.
- **Modal analysis, fifth independent review, wave 5** (#269, #270): residues are free by default; they are tied to the pLSCF's
  participation vectors only for poles within 5 % of ζ·fn (a repeated mode) or when the free fit fails (the two terms cancel or give the
  same shape). Close modes with several references: shape MAC 0.83-0.96 → ≥ 0.997 (16 × 3), 0.005 → ≥ 0.999 (64 × 8). A roving
  hammer read from UFF records with nodes exports each FRF and each shape on the hit point's node, with the accelerometer as the
  reference (was every set on the accelerometer's node). Two new checks in `dev-tests/test_modal_truth.py`, each failing on the previous
  version. The rest of the fifth review is on the Roadmap (#271-#274).
- **Modal analysis, fourth independent review, wave 4** (#260-#267): the automatic band keeps a typed end of the range, counts a bump
  of 1 dB at good coherence as a peak (heavily damped modes, 6-8 %: 5 of 5 suggested, was 4; 10-15 %: 4 of 5, was 1), stops at the
  hammer's -20 dB force frequency and says when it cut the range with response above. Tied residues are used only for poles within
  30 % of ζ·fn (two modes 0.5 % apart with two references: shape MAC 0.73 → 1.00), and a pair is flagged as one mode only with like
  shapes. With one reference, a second stable column inside a mode's half-power band is judged by its shape: two modes 0.5 % apart are
  both suggested (was one). With several references the diagram shows the CMIF, and a peak of a lower singular value with no pole
  gives a notice (two modes 0.06 % apart). A roving hammer with several fixed accelerometers makes an N points × M references matrix.
  The lines left out at 0 Hz of a converted receptance follow the coherence (2 to 8) and a peak there is named; the missed-peak and
  coarse-resolution notices say when a longer block is the answer and how much longer; H1 at low coherence gets a notice. With the
  hammer, peak picking puts peaks above the force's -20 dB frequency last and marks them doubtful (a 40 Hz mode was left out). The UFF export takes 1 s instead of 17 s for 512 FRFs (pyuff re-read the file after
  every dataset) and reuses the last fit; the fit's own notices are shown. Ten new checks in `dev-tests/test_modal_truth.py`, each
  failing on the previous version.
- **Modal analysis, third independent review, wave 3** (#252-#258): *Auto band and order* (on by default) ends the modal range 2 times
  above the last clear peak of the indicator (1.5 times for an FRF finer than the diagram's 4000 lines) and raises the order to fit the
  peaks and decades (a 12-mode chain to Nyquist: 12 of 12 modes at the default order, was 1); the suggested pole of a column is the one
  of its last long stable stretch, not the first; the screening of the suggestion fits on the lines near the candidates with a time
  budget (a 64 × 4 test: 166 s → 3 s) and the modal routes run in the compute slot. Peak picking lists each mode once. New notices: H2
  at low coherence, a force spectrum that falls 20 dB inside the range, a response still ringing from the previous hit, a mode lost to
  the diagram's thinning, a peak left out of the fit (on the modes beside it), mixed shapes of close modes and scattered phases; a
  bounce inside the force window is used, not called a double hit. The fit's difference is shown near the modes (where the coherence
  is good), the whole-range one on hover. Eleven new checks in `dev-tests/test_modal_truth.py`, each failing on the previous version.
- **Modal analysis, second independent review, wave 2** (#243-#249): the residues, the screening of the suggestion and the fit error
  are weighted so every octave counts the same and lines of low coherence count little (the poles still come from the unweighted
  pLSCF), so a 10-270 Hz band suggests its four modes and the fit error of a band from 0 Hz is no longer about 100 %. A weak mode beside a
  strong one, stable over 8 orders and explaining most of what the others leave, is suggested and marked *weak* instead of dropped; a
  rejected pole is tried again once its neighbours are in the model. A roving hammer recorded as time records (one file per hit point)
  pairs each response with the force of its own file, and a force paired with another file's responses is flagged. A clear peak with no
  suggested pole is named with the order or band to change; two poles of one mode are flagged in the fit; a force pulse longer than the
  force window is flagged with the window that fits; repeated modes with several references are fitted with tied participation
  (PolyMAX way) and their shapes come out as a real basis of their plane. Peak picking keeps peaks 3 lines apart (was 2 lines or 1 Hz)
  and looks for peaks of single FRFs beside a peak of the indicator. Eight new cases in `dev-tests/test_modal_truth.py`.
- **Modal analysis, first independent review, wave 1** (#236-#241, suite #233): the suggested poles follow each column from order to
  order and keep a pole only when, fitted with the others, it explains 20-150 % of the FRFs near its frequency (shown as *Contrib.*,
  with the orders where it was stable); two modes 0.1 % apart stay two, and Shift + click adds a pole as one more mode. A mode whose
  half-power band holds fewer than 4 lines (2 with an exponential window) is flagged with the Δf and block it needs, in MDOF and in
  peak picking, which also flags an overlapping neighbour. Impact tests leave double hits and blocks holding another impact out of
  the average and say so; a clipped channel is flagged. A roving hammer (one response × N hit points) is turned round by reciprocity,
  so the shapes have N points and more than 8 hit points are accepted. UFF values are read in SI (g, mm, lbf...) and an FRF of
  another quantity (mobility, receptance) is converted to the chosen response type. New `dev-tests/test_modal_truth.py`: simulated
  tests whose modes are known exactly, run in CI.
- **Batch flow, fifth NVH review, wave 8** (#226-#230): a limit with a reference group judges only that group's parts (*Apply to
  groups*; `*` = all), the golden can be one per group, and a value limit relative to the median uses its group's median; a file no
  limit applies to is not passed. Warnings about the recording (clipping, tachometer RPM, analysed channel = tachometer, dead channel,
  RPM unlike the batch) hold in every branch (`recording_warnings` in the answer) and are listed once. Curve limits can smooth the curve
  over n points and fail only on n consecutive points; a k·σ tolerance from fewer than 10 files is flagged. The limit's rarely changed
  fields fold under *Advanced*, the Excel *Flow* sheet lists only the fields the mode uses, a file without a verdict reads
  "? not evaluated", headers lose the trailing space, LAF/LAS after an A block read dB(A+A), warned curves are drawn faint and left out of
  the y scale, and the desktop canvas zooms out to fit long branches. New `dev-tests/test_flow_truth.py`: a synthetic batch (good parts
  of two variants, defects, invalid recordings) whose right verdict is known part by part, run in CI with the browser's verdict code.
- **Batch flow, NVH review wave 2** (#183, #186, #187): the order map block returns each file's order × RPM and RPM × frequency
  (Campbell, cut orders as lines) maps, shown per file with one colour range for the batch and added to the report; a metric block can
  also group its time curve by RPM steps (*Also × RPM*, tachometer or sound; energy mean for dB) with the RPM of the maximum; metric
  cells that do not fit the server are found before running and can be computed on the first stretch that fits, and the limit message
  of the flow points to a Trim block instead of the Section bar.
- **Batch flow, NVH review wave 3** (#188, #189): two blocks that work on the whole batch, after an analysis in a branch and computed
  in the browser (changing them needs no new run): *Batch statistics* (mean, energy for dB levels, ± standard deviation and min/max
  envelope, per group) and *Limit / target* (pass/fail per file against a CSV mask, the batch or a group mean ± tolerance, or a golden
  unit ± tolerance, with margin and worst point as Batch columns, in Excel and in the report). Files are grouped by parts of their names,
  corrected by hand in a Group column (saved in the project); Δ can be taken against the batch or a group mean.
- **Batch flow, second NVH review, wave 5** (#198-#200, #203, #204, #206-#208): one *Verdict* per file over every limit (failed /
  passed / not evaluated, with the reason) in the table, Excel and report; limits on a single value of an analysis (LAeq ≤ x, N5 ≤ y,
  order maximum ≤ z). The verdict is fail-safe: a configuration warning (tachometer RPM out of range, now also from the Vold-Kalman
  block; analysed channel = tachometer) gives *not evaluated* (or *failed*, by choice), never *passed*; an absolute limit on an
  uncalibrated file is not evaluated; points outside a mask's x range are counted (or fail, by choice). A mean limit compares each
  file with the mean of the others; the golden unit is found by its exact name (several partial matches: no verdict). Statistics,
  limits, Excel and CSV read the curve at the resolution asked for (the chart still draws each bucket's maximum and says so); values
  computed on the first stretch that fits are marked; every limit's definition goes to Excel and the report; CSV headers in the page's
  language with provenance lines; long sheet names keep their end; HTTP 400 (not 500) on a non-numeric RPM step or order resolution;
  the empty box of a new canvas branch takes a drop over its whole area; the tachometer select is no longer cut on phones.
- **Batch flow, third NVH review, wave 6** (#205, #212-#215): a robust reference for batch limits (the point-by-point median by default,
  or the arithmetic / energy mean, values more than 3 MAD from the median left out; an explicit reference group with the batch's groups
  offered); files whose analysis warned are kept out of the reference and of the batch statistics; a file not evaluated shows no margin
  nor worst point (the raw margin stays in the tip) and the golden unit is not counted among its own passes; the RPM taken from the sound
  is checked (a weak ridge, one stuck at an end of the range, jumps, a strong line at 1/2 or 1/3 of its frequency) in the order map,
  metric × RPM and Vold-Kalman blocks, as a configuration warning, and the order view of Post-Processing shows the new
  *Strong line at 1/m of the ridge* chip; the envelope block's unused low-pass became *Modulation up to* (500 Hz by default).
- **Batch flow, fourth NVH review, wave 7** (#201, #216, #220-#223): the server measures each analysed channel (RMS, peak, clipping:
  samples stuck at full scale are a configuration warning); with 3 files or more (per group), a channel 30 dB under the batch median
  and a tachometer RPM maximum or minimum more than 20 % from the median are warnings (out of references and statistics, not
  evaluated); a limit passes a file only when its curve covers the limit's range (*Least coverage*, 95 %), so an aborted run-up or an
  order cut full of holes is not evaluated; a mean limit needs *Fewest files in the reference* (5) and can use a tolerance of k · robust
  σ of the other files (1.4826 · MAD, never under a smallest tolerance); a value limit can be relative to the batch median or the golden;
  batch statistics offer the median and a P10–P90 band; the order map adds an *RPM × time* curve; the RPM-from-sound hint about a
  strong line at 1/m of the ridge is now a note (it does not block a verdict); Excel gets a *Flow* sheet with every block's parameters
  and *Warnings* / *Notes* columns, the report the same, and the verdict's reason repeats the warning text.

### Results that change
- Listening test: the bootstrap interval is labelled indicative below 20 listeners (was 10: it covers 85-89 % with 10).
- Listening test: a listener is also flagged when, from 6 sounds, their circular triads are not fewer than a random
  chooser's (Kendall and Babington Smith, p > 0.10; column *p (random)* in the table and the XLSX); with fewer than 6
  sounds a notice says consistency cannot be checked (a random chooser escaped the ζ < 0.5 flag 39-75 % of the time).
  With fewer than 10 listeners the bootstrap interval is labelled indicative (it covers about 70-86 %, not 95 %).
- **Post-Processing, wave 3**: LAF/LAS minimum, L50/L90/L95 and the curve near the start (the meter no longer rises from
  zero; up to +2 dB for files shorter than 10 τ, less than 0.03 dB beyond); the envelope spectrum (+6.02 dB for every component).
- **Listening test, wave 1**: the Bradley–Terry scale of a paired test where a sound won or lost every comparison (now
  regularized: every sound has π > 0, also its ln π in Batch, so it stays in the regression); Batch jury scores leave out the
  listeners excluded on the Results tab; the sampling rate of the stimuli in the tables and exports (the file's own).
- **Post-Processing, wave 2** (#287-#292): LZmax/LAmax of the signal statistics when the section starts on a large sample; PSD values
  of a reduced spectrum (on screen and exported) for broadband noise; the envelope of a calibrated file (now Pa / dB SPL); the shape of
  the harmonic notch away from its -3 dB points (same bandwidth, steeper skirts).
- **Post-Processing, wave 1** (#276-#284): every low-pass, high-pass, band-pass and band-stop filter (Butterworth half the slope it had,
  -3 dB at the cutoff instead of -6 dB; Linkwitz-Riley the slope of its order); the harmonic notch (narrower, as its Q); the 1/3-octave
  equalizer near band edges; the loudness adjustment of files with a calibration; the SII of uncalibrated files (now refused);
  DIN sharpness of silence (none instead of an error).
- **Modal analysis, wave 5** (#269, #270): shapes of close modes fitted with several references (free residues instead of tied);
  node numbers of a roving-hammer UFF export.
- **Modal analysis, wave 4** (#260-#267): the automatic band can end higher (weak bumps) or at the force's -20 dB frequency, and a typed
  end of the range is kept; close modes that are not repeated are fitted with free residues (their shapes change); one more pole can be
  suggested beside a close mode; the first lines left out of a converted receptance can be fewer than 8; with the hammer, peak picking can
  list other peaks and marks the ones above the force's -20 dB frequency doubtful; H1 can carry a low-coherence notice.
- **Modal analysis, wave 3** (#252-#258): with the automatic band and order (default) the MDOF range and order can differ from the ones
  set (both are shown); suggested poles of columns that move at high orders change slightly (the converged pole); a weak mode needs an
  MPC of 0.5 to be suggested; peak picking merges entries of one mode (fewer rows); impact hits with a bounce inside the force window are
  now averaged; the difference shown for the fit is the one near the modes.
- **Modal analysis, wave 2** (#243-#249): MDOF residues, shapes, participation, contribution and fit error use the weighted fit (shapes
  of modes in a wide band and of repeated modes change; the fit error is the weighted one); the first 8 lines of an FRF converted to
  receptance are left out of the modal fit; the suggestion can add weak modes and the high modes of wide bands; peak picking can find
  more peaks (closer modes, peaks of single FRFs).
- **Modal analysis** (#236-#241): the suggested poles change (fewer computational poles, close modes kept apart); impact FRFs no longer
  average double hits or blocks with another impact (the damping they inflated now comes out right); UFF FRFs in g, mm, in or lbf
  units, or of another quantity than the response type chosen, are scaled or converted (they were used with their own numbers).
- **1/3 octave low bands and A/C weighting at the ends of a file** (#234): a recording starts and ends abruptly, and the filters rang
  there. A 94 dB tone at 1 kHz read 41-65 dB(A) in the 20-63 Hz bands (Post-Processing, Batch flow, Batch), depending only on the
  tone's phase at the first sample; now under 24 dB in Z, A and C. Each end is now continued by linear prediction (Burg, order 32,
  `processing/edges.py`), crossfaded into the reflection, before the band filters and before the zero-phase A/C weighting (LAF/LAS,
  LAeq, weighting block and processing). Steady sounds with content in the low bands are unchanged (white noise within its spread);
  files whose low bands were read close to such an artifact read lower there.
- **Batch flow verdicts** (#226, #227): a mean (or median value) limit with a reference group no longer fails the parts of other
  groups (they are out of its scope; set *Apply to groups* to `*` for the old behaviour); a recording warning seen in one branch now
  leaves the part not evaluated in every branch; LAF/LAS after an A block read dB(A+A) instead of dB(A) (values unchanged).
- **Batch flow, uncalibrated LAeq / LAF5 / LAFmax** (#219): they read 90.97 dB too high (dB of an uncalibrated level meter shown as
  dBFS(A) since wave 5); now 0 dBFS(A) is a full-scale sine, as everywhere else (a full-scale 1 kHz sine: LAeq −0.0 dBFS(A)).
  Calibrated values (dB(A)) do not change.
- **Automatic RPM step of the order analysis** (#223), in Post-Processing and the flow: never finer than the RPM change between two
  order blocks, so fast run-ups get a coarser step (no empty cells in the order cuts).
- **Batch flow, statistics** (#223): a new statistics block shows the median and the P10–P90 band (saved flows keep their choice).
  **Limits** (#220, #223): a mean limit with fewer than 5 reference files gives no verdict, and a file whose curve covers less than
  95 % of the limit's range is not evaluated (saved flows take both defaults; set them to 2 and 0 for the old behaviour). The RPM-from-
  sound hint about a 1/m line (#222) no longer leaves a file not evaluated.
- **dBFS of the 1/3-octave bands** (#213), in Post-Processing and in the flow: 0 dBFS is now a full-scale sine, as in the spectrum,
  the spectrogram and the order map, so uncalibrated band levels read 3.01 dB higher than before and one tone reads the same dBFS in
  every view. Calibrated levels (dB SPL) do not change. The Metadata of an uncalibrated file no longer says "full scale = 1 Pa" for levels.
- **Batch flow, mean limits** (#212): the reference is the median of the other files (outliers left out) instead of their energy mean;
  saved flows take the median too (choose *Energy mean* without the outlier rule for the old behaviour). In a batch with 5 bad parts in
  13, a bad part no longer passes; with 2 bad parts in 15, no good part fails.
- **Batch flow, envelope spectrum** (#214): the modulation searched stops at *Modulation up to* (500 Hz by default, as before); a saved
  envelope block's low-pass value, which had no effect, is dropped.
- **Batch flow, envelope spectrum** (#203): it is now the modulation depth in % (flat-top window, the lines below max(1 Hz, 4 lines)
  left out), with a *Modulation depth* value; before, a level in dB with no reference whose maximum was always the line next to DC
  (0.2 Hz). An AM tone with m = 0.9 at 70 Hz reads 70 Hz and 90 %.
- **Batch flow, units** (#207): LAeq, LAF5 and LAFmax of the flow are in dB(A) (calibrated) or dBFS(A), not "dB"; specific curves
  carry their unit (sone/Bark...).
- **Batch flow, statistics and limits on long spectra** (#204): computed on the whole curve instead of the bucket maxima, so means,
  σ and noise floors are 2 to 3.5 dB lower where the drawn curve was reduced; a mean limit no longer includes the file it checks (#199).

### Fixed
- **Batch flow, sixth review** (#234): a curve limit measured coverage over the reference's whole x axis, empty ends included, so at
  constant speed or with a fine order resolution no good part could pass (*not evaluated*). Coverage now spans the points where the
  limit line has a bound (mean and golden). A value limit with a bound that is not a number ("3 dB", "10%") judged by its other side
  alone; now the flow is refused with a message and the limit decides nothing. Each case is in `dev-tests/test_flow_truth.py` (variant C:
  a compressor at constant speed, each part starting at another phase; a 1 kHz tone; a bound typed with its unit).
- **Batch flow, NVH review wave 1** (#180, #181, #182, #185, #190, part of #193): a spectrum, order cut or 1/3 octave after a
  weighting block is labelled dB(A)/dB(C) (dBFS(A) uncalibrated) instead of dB SPL; each file keeps its own unit and calibration
  (marked *uncal.* in the legend, table, Excel column *Calibrated* and report) and no Δ is drawn between files on different scales;
  the reference file of the Δ can be chosen; flow columns in the metrics table keep the value's name; metric statistics carry the
  metric's symbol (LAF5, K5, R5...; LAeq for the levels; *Stationary N* for the ISO 532-1 global); branch names reach the charts,
  columns, Excel and report; the tachometer RPM is checked against the block's expected range (and 20 000 rpm), with a suggested
  pulses-per-revolution value, and analysing the tachometer channel is reported; a whole-record Hann/Hamming/Blackman window before an
  analysis warns; the filter block says zero phase, −6 dB at fc; results scroll into view after a run; the canvas shows two lines of a
  block's settings and the tachometer channel as "2 (R)"; the metrics table shows 80.1 dB and 1200 rpm instead of three decimals.

### Added
- **Batch flow: no weighting before a metric** (#174): the example flow no longer puts an A-weighting before the loudness (a
  psychoacoustic model has its own outer/middle-ear filter, so the weighting counted the ear twice): 10 Hz high-pass in the trunk,
  A-weighted 1/3 octave in one branch, loudness of the unweighted signal in the other. A notice (`flowWarnings`) warns when a
  weighting comes before a metric or a weighted 1/3 octave; the Documentation explains when to weight (PT/EN).
- **Batch processing flow** (#174, stage 1 #175): a *Processing flow* tab on the Batch page chains blocks for every ticked file:
  a common trunk of processing blocks (trim, gain, A/C weighting, zero-phase Butterworth filters, windows) and branches of
  further blocks and analyses (narrow-band and 1/3-octave spectra, envelope spectrum, order cuts × RPM, any metric). The curves of
  every file are overlaid (Δ vs A, CSV) and the single values become columns of the metrics table. `POST /api/flow/run` runs one
  file through a chain and one analysis in memory (no derived files; a small cache of processed signals), with the same functions as
  Post-Processing (`test_flow.py`: A-weighting −19.1 dB at 100 Hz, order cut levels, flow = processing endpoint + metric).
  Phone layout: the chain as a vertical list with bottom sheets. Approved mock-ups in `mockups/`.
- **Batch processing flow, stage 2** (#176): a desktop canvas (palette, boxes linked by lines, drag a block into a gap or a box to
  move it, inspector with the block's settings; *List* keeps the vertical editor), branches edited on the canvas, the flow and its
  last run saved inside the `.pysqa` project (`parseFlowResult` checks what is read back), a card in the Batch tour.
- **Batch processing flow, stage 3** (#177): a Vold-Kalman block (keep or remove orders, joint extraction, RPM from the tachometer
  or the sound) in the chain; *Excel* with one sheet per chart (one column per file), the single values and the chain in the
  Metadata sheet; *Report* (HTML/PDF) of the flow, also appended to the Batch report.

- **Example measurements in UFF on System Analysis** (#170): the three simulated tests (shaker, shaker with a noisy load cell,
  impact hammer) can also be downloaded as UFF dataset 58 time records, with the node, direction (+Z) and unit of each channel,
  and a fourth example, *Exported FRFs (UFF)*, holds the H1 accelerances of the shaker test as dataset 58 FRFs with response and
  reference nodes, opened straight in the Modal (MDOF) view. `test_example_frf.py` checks that the UFF records equal the
  simulation and that the FRF set leads to the three exact modes (MAC > 0.99).

- **More validation of TNR and PR (ECMA-74)** (#162): 30 new cases, all passing. Tones in white noise over the whole search range
  (100 Hz to 10 kHz), the prominence decision 2 dB above and below the Annex D criterion, two close tones counted as one, white
  noise alone (no tone, no prominent tone), and the tone of MoSQITo's `white_noise_tone_at_442_Hz.wav` found at 442 Hz (the file
  has no published TNR or PR, so only the frequency is checked). Expected values come from the Annex D definitions; the PR cases
  and the two-tone rule stay *pending source check* until D.10 and delta_f are read in the standard. No result of the app changes.
- **Validation of the Daniel & Weber roughness against Zwicker & Fastl** (#162): 77 AM tones (carriers 125 Hz to 8 kHz,
  modulation 30 to 160 Hz, 60 dB) against the roughness curves of Psychoacoustics Fig. 11.2 as digitized in MoSQITo's validation,
  ±0.1 asper. 72 pass; the 5 cases of the 2 kHz carrier at 80 to 140 Hz lie up to 0.17 asper above the curve, a known
  limitation of the model (the revised implementation of Dik Hermes and SQAT 2026 show the same deviation). The validation now
  marks such cases as *known limitations of the model*: shown on the Validation page and in the home infographic, failing the
  run only beyond their own limit (0.2 asper here). No result of the app changes.
- **Validation infographic on the home page** (#166): a *Reliability* section with the cases that pass by area, the
  DIN 45692 sharpness signals drawn against their tolerance band, the ISO 532-1 Annex B files, the standards applied, why
  the numbers can be trusted and how many references are still to be checked; read from `validation.json` when it scrolls
  into view.
- **Validation with the DIN 45692 sharpness test signals** (#162): the 21 narrow-band and 20 broad-band noises of DIN 45692
  clause 6 (files from MoSQITo's validation, downloaded at test time) against their expected sharpness, with the tolerance
  ±5 % or ±0.05 acum; all 41 pass (largest deviations: 250 Hz narrow band +0.034 acum, 10.5 kHz narrow band −4.9 %). The
  expected values are the ones MoSQITo lists and are marked as not yet checked against the text of the standard.
- **Validation with the official ISO 532-1 files** (#162): the validation suite runs the 20 test signals of ISO 532-1 Annex B.4
  (synthetic) and B.5 (technical sounds: propeller aircraft, vehicle interior, hair dryer, jackhammer...) against the result
  workbooks of the standard: the N(t) curve with the workbooks' ±5 % / ±10 % test, Nmax and N5. The files are downloaded
  from a pinned commit and checked by SHA-256 (`dev-tests/external_files.py`), not stored in the repository.
- **Multichannel recording** (#148): Data Acquisition records 2 to 8 separate channels into one WAV file, with a level bar per
  channel and a chosen channel in the live views; each channel has its own calibration, baked into one full scale for the
  file (gain c/C, C = the largest); calibration works while monitoring (the wizard listens to the open stream); the live
  waveform is drawn while monitoring too (it was empty until a take started). The CSV export has one column per channel.
- **Doubtful modes in System Analysis** (#142): a peak with damping at the bound of the fit, coherence under 0.5 or a level
  40 dB under the strongest peak is kept but marked (grey, "?", the reason on hover, a `Doubt` column in the CSV); the fit
  error above 20 % is named only beside one of those reasons. The modes themselves do not change.
- **Calibration of one file among several** (#146): with several files the main button is *All files*; *This file only*
  calibrates the selected one and then offers the same values to the others. Batch warns when the files chosen mix
  calibrated and uncalibrated ones.
- **Orders: tachometer suggested, highest order raised** (#144): with the RPM from the sound, a channel that is a pulse train
  is offered as *Use the tachometer (channel X)*; the RPM warnings get an *Adjust the RPM* button; a cut above the highest
  order raises it for that analysis (and says so) instead of refusing it (only a cut above order 200 is refused).
- **Light theme** (#56): Settings (and the phone menu) choose System, Light or Dark; System follows the device and
  is the default. Every colour of the interface is a theme token (CSS variables in `index.css`, read by `tailwind.config.js`);
  the light values were measured (text >= 4.5:1, curves >= 4.5:1 on white). The theme is applied before the first paint
  (`index.html`) and sets the browser's `theme-color`. Charts: `components/Plot.tsx` redraws every figure in the light colours
  (`utils/chartTheme.ts`: each curve colour deepened on its hue to >= 4.5:1 on white, a light palette of the eight compared
  files checked for colour-blind separation like the dark one, white plot background; `dev-tests/test_chart_theme.js`).
  Canvases of Data Acquisition and the SVG drawings follow the theme; `dev-tests/test_theme.js` keeps new screens on the tokens
  (no `text-white`, no untokened palette, hex only in chart and canvas files). Documentation › About, README, CLAUDE.md.

### Results that change
- **ISO 532-1 loudness: N5 without the silence at the ends** (#162): N5, Nmax and the other statistics of `loudness_zwk`
  (result card, statistics table, Batch columns, the Zwicker-Fastl, More and Di annoyance) leave out the digital silence
  (samples 100 dB below the peak) at the start and the end of the file, as ISO 532-1 Annex B does; the curve itself is
  unchanged, and a sound shorter than 1 s keeps the whole file. On the Annex B.5 test files N5 moves from up to 3.9 % below
  the standard's value to within 1.7 % of it (4.1 % above it for the hammer). A recording with no silent ends gives the same numbers.

### Fixed
- **UFF reading checked with files from real software** (#172): the test files of pyuff (B&K LAN-XI, ASCII and binary variants,
  a file with a wrong byte count, Latin-1 units, a PSD) now run in `test_uff_files.py`, downloaded at test time and never
  committed. They showed four faults, now fixed: units such as m/s² written in Latin-1 read as "m/s�"; a PSD (function type 9),
  a cross spectrum or a coherence was read as an FRF and could enter the modal analysis (they are now left out and named);
  an FRF whose lines were out of order had its frequencies sorted without its values; and nothing said which sets of a file were
  left out (the upload now names them).
- **UFF time records keep their exact sample rate** (#170): the UFF header stores the time step with six significant digits, so
  a 1024 Hz record read as 1024.0005 Hz and a 65 536 Hz one as 65 535.7 Hz. A rate within that precision of a whole number is now
  read as that number.
- **Quick fixes from an NVH engineer's review** (#141, #145, #153; the 15 findings are issues #141-#155 and a Roadmap phase).
  The colour maps magma (the default), inferno and plasma are not Plotly scales and were drawn as a blue-grey-red diverging
  map; they are now stop lists (`utils/colormaps.ts`), the same in both themes. LAF/LAS: the statistics card left the rise of
  the time weighting in, so the report printed two minima and two L90/L95 for one file; both now skip it (`settle_s`).
  *Results that change:* the global TNR/PR is the largest tone, prominent or not (it was the energy sum of the prominent tones,
  0 when none was, also in Batch and XLSX); no tone gives an empty cell; the card adds the tone's frequency and the former sum,
  the chart the ECMA-74 criterion line, and dB values show at most 2 decimals.
- **Memory and time limits measured on Render** (#37): `COST`/`TIME` of the metrics of 0.3.0-0.5.0 came from a sandbox; now
  from `dev-tests/measure_cost.py` on the server. *Results that change* (what the site accepts at 48 kHz, nothing computed changes):
  fluctuation strength ECMA-418-2 takes ~2 s per second of audio there (not 1.5), so the longest file accepted goes from ~48 s
  to ~32 s (a longer one ran past the 75 s limit); PR (ECMA-74) uses 3.7 MB/s (not 0.7) and SII 1.8 MB/s (not 9); TNR, LAF/LAS
  and the modulation spectrum moved a little.
- **Server killed for memory by several charts at once** (#135, Render, 2026-12-15): the 1/3-octave, envelope, spectrogram, order
  and Vold-Kalman views now take the single compute slot that metrics take (they queue; a request whose browser left
  leaves the queue), and identical requests made while the first still computes share its result
  (`utils/single_flight.py`). The memory estimate of the order map rises from 4.5 to 6.0 MB per second (RPM from the
  sound measured +425 MB for 72 s). `dev-tests/test_view_slot.py`.
- System Analysis showed sample rates and block lengths with the English thousands separator in Portuguese (“1,024 Hz”).

### Added
- **Example measurements and a learning path for System Analysis** (#137): three simulated tests of a three-mass bar whose modes
  are known exactly (`backend/utils/example_frf.py`, `GET /api/example-frf`): a shaker with random noise (its armature makes the
  force drop at the resonances), the same with a noisy load cell (H1 reads the peaks 2-5 dB low, H2 does not) and an impact hammer.
  They open from the empty System Analysis page and Documentation > Examples, with the exact frequencies, damping and shapes beside
  them. The path *First FRF and modes* (6 steps: FRF, coherence, H1 x H2, Nyquist, impact hammer, MDOF) checks each step on the page
  and has *Do it for me*; six new glossary terms (group *Vibration and modal analysis*). `dev-tests/test_example_frf.py`.
- **MDOF modal analysis in System Analysis** (#50): a new *Modal (MDOF)* view fits all FRFs at once with the poly-reference
  least-squares complex frequency-domain method (pLSCF, the basis of PolyMAX; `backend/processing/modal.py`, NumPy only):
  a stabilization diagram (orders 1 to 32 by default, up to 80; codes new / frequency / damping / shape / stable), poles suggested
  where a column stays stable, chosen or removed by a click; mode shapes and participation by LSFD with residual terms, MPC,
  auto-MAC, measured × synthesized FRF with the difference; CSV of the modes and a UFF file (dataset 58 per FRF, dataset 55 per
  mode). **Several inputs** (multi-reference): mark two or more force channels and the FRFs come from the multiple-input H1
  estimator with the multiple coherence (correlated inputs are flagged; impact averaging stays single-input). UFF FRFs keep their
  point and reference, so a measured matrix loads with nothing to mark. Endpoints `POST /api/frf/{s}/modal`, `/modal/fit`,
  `/export/uff`; `dev-tests/test_modal.py` (simulated chains: 1 and 2 references, two modes 2 % apart, a Welch MIMO run through
  the server, UFF round trip), `test_modal_ui.js`, and the validation group "Modal analysis (pLSCF)" (9 cases)
- **Undo / redo of processing steps** (#57): Ctrl+Z / Ctrl+Shift+Z (Cmd on a Mac, also Ctrl+Y) and buttons in the
  Post-Processing toolbar, with a history of the last 30 steps. Undo deletes the file(s) a step made (filter, window, weighting,
  loudness, order filter, order split) and shows the source again; redo makes them again with the same ids and bodies, so they are
  identical, and puts back their calibration and channel choice. Pure part `utils/undoStack.ts`, `test_undo.js`; history in
  `store/useUndo.ts` (this tab only)
- **Time-frequency cursors on the spectrogram** (#55): a click marks cursor 1, the next cursor 2; the bar under the chart reads
  time, frequency and level of each cell and Δ (time, Hz, octaves, dB). With compared files the cursors stay put when another file
  is shown and a table gives every file's level at both points (their spectrograms are fetched one at a time once a cursor is
  placed). Pure part `utils/tfCursor.ts`, `test_tf_cursor.js`
- **Audio Preparation chain as a file, and straight to Post-Processing** (#31): *Save chain* / *Open chain* write and read a
  JSON with every block (`utils/auralChain.ts`: uploaded files by name, the synthetic room by its parameters, values clamped to
  the server's ranges, missing files listed); the browser keeps the last chain (`pysqa.auralChain`). The result panel is back
  with *Open in Post-Processing*; a file rendered with a level arrives calibrated at the ear (full scale = L_FS, so
  `calibration_pa = √2·20 µPa·10^(L_FS/20)`), and the calibration survives a reload (`/audio/list` returns it). `test_aural_chain.js`
- **Learning paths for students** (#118): Documentation > Learning paths has three guided analyses (*First analysis*, *Sensations
  of sound*, *Compare products*) on the site's reference and example sounds. A panel in a corner follows the student on the real
  pages: each step ticks itself when the site sees it done, *Do it for me* does it (open, calibrate from the calibrator,
  view, metric, Batch), and questions explain their answer with a link to the Glossary. Progress stays in the browser
  (`pysqa.trails`); `test_trails.js` follows every path with *Do it for me* and checks the sounds and texts
- **Buttons and texts** (#114): every icon-only button has a tip and a name (28 were missing one; `test_touch_tips.js` scans
  the code for new ones); on a touch screen, resting a finger on a button shows its tip without pressing it
  (`components/TouchTips.tsx`, `utils/touchTip.ts`); the Portuguese Documentation and texts call the pages by their
  Portuguese names, as the menu does (Pós-processamento, Aquisição de dados, Análise de sistemas, Lote).
- **Every error says what to do next** (#117): one layer for the errors shown on screen (`messageOf`, `errorText`; pure
  part `utils/errorHelp.ts`, `test_error_help.js`): no answer from the server, a proxy page (502/504, never shown as HTML),
  a crash (500), invalid values (422) and a full browser storage each get a sentence with the next step; files of a format
  that is not accepted (an MP3 dropped on the page) are named with the accepted formats instead of being ignored; the
  calibrator, FRF, RPM and silent / invalid signal messages of the server, a dozen interface texts and the empty Batch page
  (now a "start here" card with the example sounds) say the next step; the example and reference sound libraries show why
  they failed with *Try again*.
- **Tutorial cards** (#112): the first time each tool is opened (Post-Processing, Batch, System Analysis, Data Acquisition,
  Audio Preparation, Listening test), a short animated deck says what it does and its steps; it waits until no dialog or task is
  on screen, is remembered per browser (`pysqa.tours`), the graduation cap in the header opens it again and Settings turn it off
  or bring it back. Arrows, swipe and Esc work; reduced motion stills it. `utils/tours.ts`, `test_tours.js`.
- **The result in words** (#113): the result card reads the main value. The comparison with the sound that defines the unit is exact
  (phon for loudness, fraction of 1 acum / asper / vacil / t.u., distance to 85 dB(A)); a band (low ... unusual) is an indicative
  reading guide; TNR/PR count the ECMA-74 prominent tones; tonal audibility shows the sign of ΔL. An "i" gives what the metric
  measures from the Glossary, with links to it and to the example sounds. Pure part `utils/metricExplain.ts`, `test_metric_explain.js`.
- **Glossary sources** (#123): every term lists where its definition can be checked (standards, books, papers and the author's
  thesis and articles), cited in the ABNT style of the Documentation with a References section at the end; `test_glossary.js`
  checks every source exists in `refs.ts`. dBFS has none yet.
- **Example sounds** (#116): a bank of sounds to try the platform without a recording, in Documentation > Example sounds and
  behind *Try with example sounds* on the empty Post-Processing page. Five scales (loudness, sharpness, roughness, fluctuation
  strength, tonality), each three versions in which one physical quantity grows, opened together, calibrated and compared with the
  metric chosen; two synthetic scenes (a fan with a blade tone, a motor run-up with a tachometer channel that opens in the order
  analysis). Generated by the server (`utils/example_sounds.py`, `GET /api/example-sounds`); `test_example_sounds.py` checks that
  every scale grows low < medium < high in its metric. Glossary entries link to their scale.
- **Glossary illustrations** (#120): 21 terms get a small drawing computed in the page (no image files) with a PT/EN caption:
  loudness doubling every 10 dB, a dull against a sharp spectrum, 70 Hz against 4 Hz modulation, modulation depth, a tone in noise
  with TNR and ΔL, impulses, dB SPL and dBFS scales, A and C weighting (IEC 61672-1 formulas), percentiles, free and diffuse field,
  spectrum, one-third octaves, spectrogram, Bark, sampling, envelope and orders. `test_glossary.js` checks every drawing exists and
  the curves against their formulas.
- **Glossary** in the Documentation (#110, first item of the epic #109, an intuitive and educational platform): every term of the app
  in plain words, in Portuguese and English, with what a high or a low value means, a link to the technical section and, for the
  sensations, the reference sound to listen to; search box. Portuguese names fixed: *agudeza* (sharpness), *flutuação rápida*
  (roughness), *flutuação lenta* (fluctuation strength); "aspereza" removed from the home page and the Documentation. The Roadmap
  has the epic as a phase.
- Order and RPM analysis, a new **Orders** view in Post-Processing (#45, stage 1). The RPM comes from a tachometer channel of the
  file (edges with hysteresis, pulses per revolution, missed pulses dropped) or from the sound itself (the ridge of an order you
  name, within an RPM range). Four charts: RPM × order (angle resampling, so an order stays on a straight line in a run-up),
  RPM × frequency, order cuts with the overall level, and RPM × time. Export (cuts, order map, RPM curve), Documentation PT/EN and
  six validation cases with a synthetic run-up (RPM within 0.2 %, order cuts within 0.05 dB).
- **Metric × RPM**, a fifth chart of the Orders view (#45, stage 2): the time curve of a metric (chosen above the chart) grouped by
  the RPM steps of the analysis (mean of each step, energy mean for levels in dB, and the maximum), also in the export.
- **Vold-Kalman order tracking**, a new chart of the Orders view (#45, stage 3): each order's RMS level against RPM or time from
  its Vold-Kalman envelope (bandwidth 1-50 Hz, 1 or 2 poles), and two buttons that make a new file with **only the orders** or
  **without them** (whole file, the tachometer channel kept), to listen to and analyse. Also in the export; five validation cases
  (the −3 dB band at B/2 within 0.05 dB, the orders of a run-up within 0.1 dB).
- **Joint Vold-Kalman extraction** (#45, stage 4), now the default: the orders share one data equation and are solved together by
  block Gauss-Seidel sweeps (at most 12, the chart shows how many), so two orders closer than the band no longer add up (orders 4
  and 4.5 at 2.5 Hz apart: 1.65 dB of leakage one at a time, 0.02 dB jointly). *One at a time* stays in the settings; also for the
  new files. Two validation cases (126 in all).
- **Metric of the orders**, a new chart of the Orders view (#45, stage 5): *Split the orders* divides the whole file, from one
  Vold-Kalman extraction, into one file per order and one with the rest (they add up exactly to the file and join the file list);
  the chosen metric is computed on the whole file and on each part, as bars of the global value or as curves against RPM.
  `POST /api/processing/order-split`; `order-filter` takes `vk_keep` (only some of the extracted orders), which remakes a part.
- *Remove the parts* (#99) in the Metric of the orders chart deletes the part files from the file list in one go (the original stays).

- **Download PDF** in the report dialog (#101): the PDF file is made in the browser, without the print dialog, so it works the
  same on a phone. A4, real text (selectable, searchable), long tables continue on the next page with their header row, charts as
  images, "Page x / y" in the footer; a heading is never left alone at the foot of a page. jsPDF and jspdf-autotable (MIT) and
  the DejaVu Sans font (cut down to Latin, Greek and symbols, about 110 kB each) load only when a PDF is made. On a phone the
  charts are drawn again at the report's width.

- **Waiting with the animated cube** (#103): while a file is uploaded or processed, a project, set-up, report or export is
  prepared, the orders are split or a file of the orders is made, a calibration is applied, or Audio Preparation uploads, loads a
  response or renders, the page is dimmed and blurred and the PySQA cube lights its faces in turn, with what is being done (the
  file names and size for an upload) and the seconds so far. Shown after 250 ms, so quick actions never flash; the keyboard
  shortcuts stay off meanwhile. Metrics and charts show the same cube in their own panel, with the progress and Cancel, and
  leave the page free; the header cube works while anything waits. The progress of a metric names it as the selector does.

### Changed
- **Listening test, headphone** (#108): the *Headphone* field of the playback step suggests the headphones of Audio Preparation (its
  library and the user's files) and a button copies the one chosen there; any other model can still be typed.
- Chart legends sit on a line above the plot in every view (#99) (they used to cover the curves in a corner of the plot area); on a
  phone the line leaves room for the tool bar a tap brings up.
- On a tablet (from 640 to 1023 px wide) the Post-Processing view buttons use short names (*Tempo/freq.*, *1/3 oit.*) so they
  stay on one line; the full name is the button's tooltip.

### Fixed
- **Metric charts too short when comparing files** (#126): with compared files the result card, the statistics and the legend left
  about 130 px to the two charts of the metric view on a 1366 × 768 screen; each chart now keeps at least 300 px and the panel scrolls.
- **Chart height on a computer** (#106): at a common laptop size (1366 × 768) each Time and frequency chart was ~156 px high, with
  few y-axis divisions. A view now keeps its charts at a readable height (at least 600-680 px for the view) and the
  panel scrolls when the window is shorter. Audio Preparation: *Settings (optional)* opens with a real button (*Open settings*) that says what is inside.
- **Recording on an iPhone** (#104): Data Acquisition now opens the audio inside the tap on *Monitor* (WebKit, which every iPhone
  browser uses, Chrome included, left it suspended and recorded nothing), records at the device's own rate there (the page says which),
  says where to allow the microphone (Settings > browser > Microphone), warns when a take comes back empty and writes each step to the event log.
- **Phones** (#97): Post-Processing and Audio Preparation scroll as one page with the player kept at the bottom, so every chart
  has its phone height (the Orders charts had 19-123 px, cutting the y-axis title); on a phone the chart tool bar shows on a tap,
  an x axis shows at most 6 numbers, the order bars have short names, the Batch file list shows more files and the footer is one line.
- Uploading a file when the connection drops before the server answers (Safari's "Load failed", e.g. while the server restarts
  after an update): the browser now waits for the server and sends the file once more, and a second failure says what to check
  (internet; on an iPhone, that the file is on the device and not only in iCloud).
- Typing or reloading `/docs` opens the Documentation instead of the API's Swagger page (#90): the API docs moved to `/api/docs`,
  `/api/redoc` and `/api/openapi.json`.

### Changed
- System Analysis, Audio Preparation and Listening test, with content loaded, follow the same look (#88). System Analysis: no repeated
  title, a one-line "add records" box, section labels in the shared style with the input/output help in an "i", the result summary
  as chips (estimator, quantity, averages, Δf) and the chart in a titled card. Audio Preparation: sections are cards and the
  "starting values" warning is one short line with the full text in an "i". Listening test: the builder's long section help moved into
  "i" buttons and every section is a card. No calculation changes.
- One "Start here" card on every empty page (#84, stage 3): Post-Processing, System Analysis, Audio Preparation and Listening test show
  the same card (title, three numbered steps, main button, drop anywhere on the card; Post-Processing also *Open project*, the listening
  test keeps its privacy note). Documentation: the page list looks like the side menu and the repeated title is gone; Roadmap cards
  match the other pages. No calculation changes.
- Batch and Data Acquisition follow the same look (#84, stage 2). Batch: the summary is a row of chips (files, passed, failed, without a
  value, uncalibrated with its explanation in an "i"), the limits legend of the bar chart is two chips, the table, charts and jury panel
  are cards, section labels share one style; the jury lead text and the sorting/limits hints moved into "i" buttons. Data Acquisition:
  *How it works* is one line until opened (kept in this browser), section labels share the same style, the calibration box says one
  short sentence with the rest in an "i", and the duplicate page title is gone. No calculation changes.
- Post-Processing looks like the home page (#84, stage 1): each chart sits in a titled card (waveform, spectrum, spectrogram, 1/3 octave,
  envelope, metric over time, per critical band); long help texts (field type, comparison, segment, statistics) moved into an "i" button;
  the spectrum parameters are a line of chips in the card header, with *Adjust* to open the controls; the duplicate page title in the left
  panel is gone. New shared pieces in `components/ui/` (Card, Chip, InfoTip) and the `.eyebrow` section label. No calculation changes.

### Added
- Notices that can be closed and an event log (#82). Every notice box (Batch, channels, jury regression, correlation, System Analysis) has a
  ×: closed for this tab, back when its content changes; informative ones also have *Don't show again* (this browser), and Settings bring
  them back. The **Event log** button in the header (badge = new errors and warnings) keeps toasts, server errors (status and address), browser
  errors, every metric calculation with its value and time, the Batch summary and closed notices; filters, copy, download .txt, clear;
  localStorage, last 500 events. A bug report can attach it (checked by default, with a preview); the server accepts a `log` field up to
  20 000 characters.
- Project file `.pysqa` (#53): *Save project* / *Open project* in *Analysis setup* (and on the empty Post-Processing screen). A stored ZIP with
  `project.json` (set-up, files with their processing steps, calibration, section and channels, comparison, the metric results on screen, the
  Batch result and jury scores) and, optionally, the original audio. Opening replaces the files in the list, uploads them again with their
  ids, remakes the processed ones and puts the results back without calculating again; without the audio, the originals are asked for (same
  name and size). Everything in the file is checked (ids, only processing endpoints, result keys). `utils/project.ts`, `api/project.ts`,
  `components/ProjectMenu.tsx`, `api/applyConfig.ts` (shared with the `.json` set-up); `dev-tests/test_project.js`.
- Report of an analysis (#52): *Export > Report (HTML / PDF)* in Post-Processing and a *Report* button in Batch. One self-contained HTML file
  (or PDF through the browser's print dialog, A4) with title, author, organisation, notes and a logo (PNG/JPEG/GIF/WebP, kept in the browser),
  the results with their standard, the N5 … N95 / L5 … L95 statistics and the sound level meter values, the charts on screen drawn again on white
  (with the legend of the compared files), the small tables and the provenance of the exports. PT and EN. Built in the browser
  (`utils/report.ts`, `api/report.ts`, `components/ReportModal.tsx`); `dev-tests/test_report.js`. The Batch report adds a pass/fail summary
  per limit, a ranking by the sort column, one bar chart per column with its limits (drawn for paper, independent of the screen), the
  correlation table (Pearson r with p and 95 % CI, Spearman ρ with p), the formulas of the annoyance and user models, the calculations
  that were skipped with their reason, and the provenance grouped one row per file (`pages/Batch/batchReport.ts`, `dev-tests/test_batch_report.js`).
- `dev-tests/test_jobs.py`: waits until the second queued calculation is listed before sending the third, instead of a fixed 0.3 s sleep that a
  slow CI runner did not honour (the queue came out as C, B).
- Batch column picker (#80): the 25 buttons of metrics, annoyance models and own models became one *Columns* row with only what will be a
  column (each with ×) and *Add column*, a panel with the metrics by group (unit and hint for each), the annoyance indices (what each uses and
  what will be calculated as well), the user's models, a search (accents not needed) and ready-made sets that add their columns. Esc or a
  click outside closes it; on a phone it fills the screen. `pages/Batch/ColumnPicker.tsx`, `columnGroups.ts`; `dev-tests/test_batch_picker.js`.
- Larger small text: `text-xs` was 9.75px because the root font is 13px; it is now a fixed 11px (`tailwind.config.js`), the 8–10px texts went
  up to 10–11px, the Batch table values to 12px and the small chart labels to 10–11px. Report charts are drawn at the width of the report's text
  column (720 px instead of 860), so their fonts are no longer shrunk, and the bar labels are 11px. Checked on every page at 1500, 1280 and 390 px:
  no horizontal overflow and no text cut off (the Batch columns are 130 px wide instead of 120).

### Changed
- Project notes (`CLAUDE.md`): in Portuguese, *roughness* is "flutuação rápida", never "rugosidade".
- Home page: the big cube plays its animation on every click, like the one of the side menu (#70).
- Frontend build (#39): Vite 5 → 8 (Rolldown), Plotly 2 → 4 (`plotly.js-cartesian-dist-min` 4.3, `react-plotly.js` 4.1). Building now needs
  Node ^20.19 or ≥ 22.12 (CI and Render use 22). Since Plotly 3 only `title: { text }` is drawn: `components/Plot.tsx` converts the short form
  (`components/plotTitles.ts`, `dev-tests/test_plot_titles.js`) and hides the new "Share chart" button. The chart toolbar is now one horizontal
  row, as configured (Plotly 2 stacked it over the plot). Before/after screenshots of every view show no other difference.

- **Roughness ECMA-418-2** runs through a lean copy of the package (`psychoacoustics/ecma_fast/roughness_exact.py`): the 53 auditory
  filters run band by band, the modulation spectra reuse two buffers and the envelope (every 32nd sample of the Hilbert envelope) comes
  from a 512-point inverse FFT of the folded spectrum. Same results as the package (largest difference about 1e-13), about 6 MB instead of
  about 110 MB per second of audio and 2.4x faster on one CPU. The longest stretch on the hosted site goes from about 12 s to about 60 s,
  now limited by the 75 s compute time (`COST`/`TIME` measured away from Render; to confirm there with #37). Test
  `dev-tests/test_roughness_lean.py` (#46).

### Security
- React Router 6 → 7 (`react-router` 7.18.7 replaces `react-router-dom`): fixes the open redirect and ReDoS advisories `npm audit`
  reported as high; `npm audit fix` also updates `postcss-selector-parser` (moderate). `npm audit` now reports 0 vulnerabilities (#73).

### Fixed
- **SII (ANSI S3.5)** is now computed by `psychoacoustics/sii.py`, written from the standard (one-third octave procedure, Table 3), and checked
  against the two test cases of the ASA working group's reference program (0.445 and 0.438). MoSQITo 1.2.1 compared the noise *band* level
  with the speech spectrum in dB *per Hz*, so the noise counted 16–30 dB too high (#36).
- **TNR and PR (ECMA-74)**: MoSQITo's method with two corrections (`psychoacoustics/ecma74_tonal.py`). The tone level is always the sum of the
  lines of its peak (a 500 Hz tone gave a TNR of 2.8 dB instead of 19.3 dB), and the critical bands are summed over the whole spectrum, not
  the spectrum cut at 89.1 Hz (PR of a 125 Hz tone 3 dB high). Both now stay within 0.5 dB of the definition from 125 Hz to 3 kHz (#35).
- Security (#40): CORS no longer allows every origin (only the local dev servers and `PYSQA_CORS_ORIGINS`; the site itself is
  same-origin), and the bug-report rate limit reads the X-Forwarded-For entry written by Render's proxy instead of the first one, which
  the client can forge (`PYSQA_TRUSTED_PROXY_HOPS`, test `dev-tests/test_security.py`).
- Memory (#41): audio is kept in RAM as float32 instead of float64, so twice as much audio fits in the server's budget. Files up to
  24 bits are held exactly; every calculation reads its channel as float64, so results do not change (checked by
  `dev-tests/test_float32_storage.py`: identical metrics for 24-bit audio, differences below 1e-4 relative for float64 input).
- Documentation > Validation: 11 new cases (TNR and PR of tones in white noise, SII reference program cases, noise spectrum level).

### Results that change
- SII: much higher than before for the same recording (white noise of 20 dB/Hz: 0.04 → 0.50); 18 one-third octave bands instead of 21
  critical bands in the plot. SII values computed before must be redone.
- TNR: tones that MoSQITo measured from a single line rise by up to ~16 dB, and may become prominent. PR of tones below ~300 Hz changes
  by up to ~3 dB.

## [0.6.0] - 2026-12-12

Phase 3C (listening test), the home page and the project registry. Pull requests #59, #63, #64, #66 and #67.

### Added
- **Roadmap page** (`/roadmap`, side navigation above Documentation): what each module does today and the phases ahead, with the
  live state of each task read from the GitHub issues (open, in progress, awaiting decision, done) and what is being worked on now.
- Project registry: issue forms (bug, result that differs from a reference, feature, new metric), pull request template, labels
  (type, area, priority, status), milestones per phase, `CONTRIBUTING.md`, this changelog, grouped Dependabot updates, and a release
  workflow that tags every new version after CI passes.
- Batch: the domain of validity of the annoyance models (SIL fitted on refrigerator sounds, More on aircraft, Di on transformers) is
  shown under the table, on the column names and in the XLSX (notes and Metadata), not only in the Documentation (#24).
- **Listening test** page (`/listening-test`, Phase 3C, #26): paired comparison, 0–10 annoyance scale (ISO/TS 15666) and semantic differential;
  full-screen listener flow with consent, headphone check (Woods et al. 2017), reference sound, practice, randomised order and breaks;
  Bradley–Terry scale with bootstrap interval, Kendall's ζ (flag below 0.5), u and W; XLSX and CSV made in the browser. The test, the
  sounds and the answers stay in the browser (IndexedDB and the `.pysqa-teste` file); nothing is sent to the server.
- **Jury and regression** in Batch (Phase 3C, #27): the scores of a listening test (this browser's tests, or a `name;score` CSV) become a
  *Jury* column matched to the files by name (paired: ln π of Bradley–Terry by default); a multiple linear regression on chosen metric
  columns reports coefficients with standard error, t, p and 95 % interval, standardised β, VIF, R², adjusted R², F, s and leave-one-out
  Q² / RMSE (PRESS), checked against statsmodels; the equation is saved as a user model that keeps each metric's statistic (N5…);
  the XLSX gets a *Jury regression* sheet. User models can now read N5, N10 or the maximum of a metric (`stats` in the saved setup).
- **Home page** (`/`, #65): what PySQA does, one animated card per page (drawings stand in for screenshots for now), the steps of a
  sound quality study and the quantities (loudness, sharpness, roughness, fluctuation strength, tonality, level) with their reference
  sounds to play. `/` used to open Post-Processing; Settings can keep that ("When the site opens").
- **Header on every page** (tablet and desktop): Home › current page with a sentence about it, files open and calibrated, microphone
  and server state, the documentation of the page, the keyboard shortcuts (Post-Processing), the language and **Settings**
  (animations automatic / reduced, start page, side menu width). The language switch moved there from the side menu.
- Documentation links with `#section` now open the page at that section.
- `dev-tests/measure_cost.py`: measures the memory and time of each metric where it runs (the Render Shell), to fill `COST` and `TIME` (#37).

### Removed
- Plans, audits and work notes are no longer kept on `main` (their tasks are GitHub issues); also the obsolete ngrok script and one-off diagnostics.

### Changed
- Render deploys `main` only after the GitHub checks pass (`autoDeployTrigger: checksPass` in `render.yaml`).

## [0.5.0] - 2026-12-12

Phase 3B (research metrics). Pull request #62.

### Added
- Aures (1985) tonality (`tonality_aures`), a NumPy port of SQAT's `Tonality_Aures1985` (GPL-3.0): 1 kHz at 60 dB = 1 t.u.;
  new reference sound "1 t.u." in Documentation > Validation.
- Annoyance of More (2010) and Di et al. (2016) in Batch: Zwicker–Fastl with a tonality term (Aures K5), with their domain of validity.
- Tonal audibility ISO/TS 20065 (`tonal_audibility`): 3 s spectra, iterated masking noise level, decisive and mean audibility. The
  distinctness criterion (Δf_R) and the uncertainty of clause 6 are not applied yet.
- Binaural ECMA-418-2 loudness and roughness: channels 1 and 2 as the ears, combined by Formulas 118 / 112 (sidebar and Batch option).
- Validation: 102 cases (groups Aures tonality, Tonal audibility, Binaural ECMA-418-2).

### Changed
- The letter of the exceeded values of Aures tonality is K (K5, K10 ...).

## [0.4.0] - 2026-12-12

Phase 2D (formats and channels) and Phase 3A (teaching and verification). Pull request #19.

### Added
- FLAC and AIFF upload with one reader (libsndfile); MP3/Ogg refused (lossy). Files with any number of channels: the channel of the
  metrics and the one or two the charts show are chosen per file and saved in the setup, the browser copy and the export metadata.
- Keyboard shortcuts in Post-Processing (Space, ←/→, V, M, C, Esc, `?` for the list).
- Time-weighted levels IEC 61672-1 (`level_laf`, `level_las`): LAF(t)/LAS(t), LAeq per interval, statistical distribution, LN,
  LCpeak, SEL.
- Modulation spectrum per critical band (`modulation_spectrum`): modulation depth per Zwicker band against modulation frequency.
- Library of reference sounds (1 sone, 1 acum, 1 asper, 1 vacil, 1 Pa calibrator, 4 kHz bursts, pink noise) in Documentation >
  Validation, opened calibrated in Post-Processing; the validation suite runs the same files (90 cases).
- p-values and Fisher 95 % intervals for the Batch correlations.

### Fixed
- The calibrator measurement finds the tone on 4 s from the middle of the file (a 240 s recording used about 1.1 GB for an instant).
- FLAC downloads stay FLAC; a converted AIFF is named WAV.

## [0.3.0] - 2026-12-12

Phase 2 (2A–2C): interface and workflow. Pull request #16.

### Added
- Result card on the metric view (value, standard, secondary values, calibration, field type, section, A/B/Δ, copy).
- Calibration for all files (and files added later) and measured from a calibrator recording; `cal X mV/Pa` / `uncal` badge on every file.
- Comparison of up to 8 files: overlay in every view, Δ vs A, listening with keys A, B, 1-8, one column per file in the exports.
- Batch on its own page (`/batch`): bars, scatter with fit, correlation matrix, ranking, XLSX with a Correlation sheet.
- What fits on the server is said before computing (`/api/limits/table`, `/api/limits/estimate`, hints in the metric view and in Batch).

### Removed
- The in-house fluctuation strength model: it was level-independent and 4–30 times too large for noise, FM and clicks.
  `fluctuation_ecma` (ECMA-418-2) is the only one; the old key answers HTTP 410 and saved setups are migrated.

### Results that change
- The Zwicker–Fastl annoyance uses `fluctuation_ecma`.

## [0.2.0] - 2026-12-12

Phase 0 (hotfix) and Phase 1 (trustworthy numbers). Pull request #10.

### Security
- The route that serves the frontend only returns files from `frontend/dist` (a crafted path could read other files of the server).
- 500 errors return a message and an `error_id`, not the traceback.

### Added
- One version (`backend/version.py`, `GET /api/version`, footer) and provenance metadata in every export (XLSX Metadata sheet, `#` CSV header).
- Pinned dependencies (`requirements.txt`, `requirements-lock.txt`), continuous integration, and the Validation page (63 cases from the standards).
- "Not calibrated" warning next to metric values, in Batch and in the XLSX.

### Results that change
- 1/3 octave with IEC 61260-1 class 1 filters (base 10, one-pass, multirate): a tone on a band edge lost 1.9 dB in the sum, now 0.38 dB.
- Spectrum averaged with Welch (block, overlap, window chosen; PSD available).
- Spectrogram in dB SPL when the file is calibrated, reduced by the maximum over time so short transients stay visible.
- Loudness ISO 532-1 shows N5, stationary N and Nmax; the Batch loudness column defaults to N5.
- Filter, window, weighting and loudness adjustment process every channel (the left one used to be copied to the right).

## [0.1.0]

The web version before the December 2026 audit: Post-Processing, System Analysis, Data Acquisition and Audio Preparation, with the
Documentation in PT and EN. No release notes were kept.
