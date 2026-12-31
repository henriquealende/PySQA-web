import AccountNote from '../../components/account/AccountNote'
import AccountItemsNote from '../../components/account/AccountItemsNote'
import { Bibliography, Callout, Cite, Eq, Figure, K, P, Section, Table, UL } from './ui'
import {
  BarkDemo, EnvelopeChart, FilterDemo, FluctuationChart, LoudnessChart, OctaveChart, RoughnessChart, SharpnessChart,
  SpectrogramChart, SpectrumChart, TonalityChart, WeightingDemo, WindowDemo,
} from './demos'
import { IpmDurationDemo, IpmEventDemo } from './ipmDemos'
import { FlowDiagram, OrdersDemo, RampDemo, RobustReferenceDemo } from './ppDemos'

export default function PostProcessingDocEn() {
  return (
    <article className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-fg">Post-Processing</h1>
        <P>
          Post-Processing is the page where you open WAV recordings and examine them: waveform, spectrum, spectrogram,
          1/3-octave bands, envelope and the sound quality metrics (loudness, sharpness, roughness, fluctuation
          strength, tonality and impulsiveness). Here you can also filter, apply windows and weightings, and compare several files
          at once.
        </P>
        <Callout kind="tip" title="How to read this page">
          Each feature has three parts: <strong>what it is</strong> (in plain language), <strong>how PySQA computes it</strong> and
          <strong> what to look for when interpreting it</strong>. The interactive charts were computed with PySQA itself, and the
          references are listed at the end in ABNT format.
        </Callout>
      </header>

      {/* ── 1 ── */}
      <Section id="visao-geral" title="Overview">
        <P>The typical workflow has five steps:</P>
        <ol className="text-sm text-fg leading-relaxed list-decimal pl-5 flex flex-col gap-1 max-w-[72ch]">
          <li><strong>Import:</strong> drag WAV or FLAC files onto the import area or click to choose them. You can upload several at once.</li>
          <li><strong>Choose the view</strong> (<K>View</K> tab): Time & Frequency (waveform + spectrum), Spectrogram, 1/3 Octave, Envelope or Orders (RPM). For a psychoacoustic metric, open the <K>Metrics</K> tab: it lists them all by group, with one line on what each one tells.</li>
          <li><strong>Process (optional):</strong> the <K>Process</K> tab (or the button on the file's row) opens filters, windows, weightings and loudness adjustment. The result becomes a <em>new file</em>; the original is never changed.</li>
          <li><strong>Compare and analyze in batch:</strong> overlay up to eight files (<K>Compare with</K>, with the Δ mode) or use <K>Batch</K> to compute several metrics on several files.</li>
          <li><strong>Export:</strong> WAV, spreadsheet (XLSX), table (CSV) or report (HTML / PDF).</li>
        </ol>
        <P>While a file is uploaded or processed (or a project, a set-up, a report or an export is being prepared), the page is dimmed and blurred and the PySQA cube lights its faces in turn, with what is being done and the seconds so far. A metric or a chart being calculated shows the same cube in its own panel only, with the progress and <K>Cancel</K>: the rest of the page stays free. The cube in the header also works while anything is waiting.</P>
        <Callout kind="info" title="One channel for the metrics, up to two in the charts">
          In files with more than one channel the waveform, spectrum, 1/3-octave and envelope show <strong>two channels</strong> (time charts: the first in green, the second in violet; frequency charts: orange and blue), and the spectrogram has a switch between the channels shown. The <strong>metrics</strong> are computed on <strong>one channel</strong>: computing all of them would multiply the processing time. You choose which channel, and which ones to show, under <K>Channels</K> (see <em>File formats and channels</em>).
        </Callout>
      </Section>

      {/* ── 1b ── */}
      <Section id="formatos" title="File formats and channels">
        <P>
          The server reads <strong>WAV</strong> (8, 16, 24 or 32-bit integer; 32 or 64-bit float; extended header; A-law and μ-law), <strong>FLAC</strong> (16 or 24 bits) and <strong>AIFF</strong> with a single library
          (libsndfile, through <em>soundfile</em>). Every format becomes the same internal signal: floating-point numbers with full scale at 1.0 (the integer divided by 2<sup>bits−1</sup>),
          kept in memory in 32 bits (exact for files of up to 24 bits) and computed in 64 bits, so a FLAC gives results identical, number for number, to the WAV of the same samples.
        </P>
        <UL>
          <li><strong>FLAC</strong> is lossless compression: the original file is kept and played as it came (every current browser plays FLAC).</li>
          <li><strong>AIFF</strong> is accepted but rewritten as a 32-bit float WAV (Chrome and Firefox do not play AIFF). No sample is lost.</li>
          <li><strong>Files no analysis can read are refused on upload</strong>, with the reason: shorter than 50 ms, or with invalid samples (NaN or infinite) in a floating-point WAV.</li>
          <li><strong>MP3, Ogg Vorbis and Opus are not accepted</strong>: they are lossy, and a sound-quality measurement on them would measure the codec. The content is checked, not only the name: an MP3 renamed to <K>.wav</K> is refused too.</li>
          <li>Duration and memory limits are checked from the header, before decoding, for every format. The copy kept in the browser (to restore the session after a server restart) is the original file and is uploaded again as it is.</li>
        </UL>
        <Section id="canais" title="Several channels and choosing the channel" level={3}>
          <P>
            A file can have as many channels as you like (a binaural recording, a 16-microphone measurement). The list shows the channel count and, when the file has more than one, the <K>Channels</K> section of the side panel
            offers two choices per file: the <strong>channels shown in the charts</strong> (one or two; by default the first two) and the <strong>channel the metrics use</strong> (by default the first). Channels are numbered from 1; a stereo file is L and R.
          </P>
          <UL>
            <li>The metrics use a single channel, so time and memory do not grow with the number of channels. To analyse the right ear of a binaural recording, choose R under <K>Metrics use</K>. The result card and the export say which channel was used.</li>
            <li>Each file keeps its own choice, in the comparison too (each compared file has its row) and in the Batch (the channel appears beside the name and becomes a column of the spreadsheet). The choice goes into the setup file and into the browser's copy.</li>
            <li>The player plays the channels shown. A file with more than two channels is played as a 32-bit float WAV with the two chosen channels, because browsers play two channels reliably, not sixteen.</li>
            <li>Filters, windows, weightings and loudness adjustment still apply to <strong>every</strong> channel, each on its own; the loudness adjustment computes a single gain, from the loudest channel, and applies it to all of them.</li>
            <li>Memory counts every channel (32 bits per sample): a 16-channel file weighs 16 times a one-channel file, and the server refuses, before decoding, what does not fit.</li>
          </UL>
        </Section>
      </Section>

      {/* ── shortcuts ── */}
      <Section id="atalhos" title="Keyboard shortcuts">
        <P>
          Post-Processing has shortcuts for what you repeat all day. Press <K>?</K> (or <em>Keyboard shortcuts</em>, in the menu at the top right) to see the list on screen; <K>Esc</K> closes it. They do not work while you type
          in a box or a list, or while a window is open, and they use no Ctrl, Alt or Cmd combination, which stay with the browser, except undo and redo (<K>Ctrl</K> <K>Z</K>, <K>Ctrl</K> <K>Shift</K> <K>Z</K>).
        </P>
        <Table
          head={['Key', 'What it does']}
          widths={['150px']}
          rows={[
            [<K>Space</K>, 'Play / pause the file being heard (with a button in focus, Space presses the button).'],
            [<><K>←</K> <K>→</K></>, 'Previous / next file in the list. At the ends nothing changes.'],
            [<K>V</K>, 'Next view: Time & Frequency, Spectrogram, 1/3 Octave, Envelope, Orders and back. With a metric open, it goes to the Spectrogram.'],
            [<K>M</K>, 'Open the Metrics tab, on the last metric used or on the list to choose from.'],
            [<K>C</K>, 'Turn the Δ vs A mode on / off. Needs at least one compared file.'],
            [<K>Esc</K>, 'Clear the section of the selected file and the pins on the charts. Inside a box it gives the value up; in a menu it closes it.'],
            [<K>?</K>, 'Show the list of shortcuts.'],
            [<><K>Ctrl</K> <K>Z</K></>, 'Undo the last processing step (Cmd+Z on a Mac). In a text box it undoes the typing, as always.'],
            [<><K>Ctrl</K> <K>Shift</K> <K>Z</K></>, 'Redo the undone step (also Ctrl+Y).'],
            [<><K>A</K> <K>B</K> <K>1</K>…<K>8</K></>, 'Hear file A, B ... (1 is A, 2 is B ...), when files are compared. These already existed and still work.'],
            [<K>Enter</K>, 'In the section start and end boxes: apply the value.'],
            [<><K>↑</K> <K>↓</K></>, 'In the right-click menu of a chart: move through the options.'],
          ]}
        />
      </Section>

      {/* ── 2 ── */}
      <Section id="mapa" title="Feature map">
        <P>The table summarizes everything the page offers. The names are the same ones that appear on the buttons of the interface.</P>
        <Table
          head={['Feature', 'What it does', 'Main parameters']}
          widths={['22%', '48%', '30%']}
          rows={[
            ['Waveform', 'Waveform over time, with the file peak and a clipping warning', 'Section selection; calibration'],
            ['Spectrum', 'Frequency spectrum of the section (block average, Welch method)', 'Block, overlap, window; Spectrum or PSD scale; logarithmic axis'],
            ['Spectrogram', 'How the spectrum changes over time', 'NFFT, overlap, window, colormap, scale, max. frequency, dynamic range'],
            ['1/3 Octave', 'Level per 1/3-octave band (31 bands)', 'Z (none) or A weighting'],
            ['Envelope', 'Amplitude contour of the signal and its spectrum', 'Smoothing (ms), low-pass filter (Hz)'],
            ['Orders (RPM)', 'RPM from a tachometer or from the sound itself; RPM × order and RPM × frequency maps; order cuts; Vold-Kalman (level and a file with only / without the orders); metric × RPM; metric of each order', 'RPM source, pulses/rev, orders, Vold-Kalman band and poles, order resolution, RPM step'],
            ['Compare with', 'Overlays up to 8 files on the selected one (A), with fixed colours, a Δ mode and A/B/1–8 listening', 'The uploaded analysis files'],
            ['Filtering', 'Low-pass, high-pass, band-pass, band-reject, 1/3-octave equalizer, harmonic notch', 'Cutoff frequencies, order, Q, gains'],
            ['Windowing', 'Multiplies a section by a window (Rectangular, Hanning, Hamming, Blackman, Bartlett, Kaiser)', 'Start, end, type'],
            ['Ramps', 'Softens the start and the end of the section (fade), leaving the middle as it is', 'Fade-in and fade-out (ms), start, end'],
            ['Weighting', 'A or C frequency weighting', 'Curve'],
            ['Loudness adjustment', 'Adjusts the level of one file to match the loudness of another', 'Reference file'],
            ['Metrics', 'Loudness (ISO 532-1 and ECMA-418-2), sharpness, roughness (D&W and ECMA), fluctuation strength, tonality (ECMA-418-2 and Aures), ISO/TS 20065 tonal audibility, TNR/PR, IPM, SII, LAF/LAS levels (IEC 61672-1), modulation spectrum, binaural loudness and roughness', 'Free field or diffuse field'],
            ['Mic Calibration', 'Converts the digital signal to pascals (dB SPL); for one file or all; can be measured on a calibrator recording', 'Sensitivity in mV/Pa, full scale (V), calibrator level'],
            ['Result card', 'Main value, standard, secondary values, calibration, field and section; with Compare with, a row per file and the difference from A', 'Method (ISO 532-1 loudness)'],
            ['Batch', 'A page of its own: several metrics on several files, annoyance models (SIL and ZWK), limits, charts (bars, scatter, correlation) and ranking', 'Files, metrics, sections'],
            ['Export', 'WAV, XLSX, CSV and report (HTML / PDF)', 'Chosen table; author, organisation and logo of the report'],
          ]}
        />
      </Section>

      {/* ── 3 ── */}
      <Section id="niveis" title="Levels, units and calibration">
        <P>
          A WAV file stores numbers between −1 and +1, not sound pressures. Without calibration, PySQA can only speak in
          <strong> dBFS</strong> (decibels relative to full scale). With the microphone sensitivity, the numbers become
          pascals and the levels become <strong>dB SPL</strong>, relative to 20 µPa <Cite ids={['iso1683']} />.
        </P>
        <Eq n={1} where={<>where p<sub>rms</sub> is the root-mean-square (RMS) sound pressure, in pascals, and p<sub>0</sub> = 20 µPa.</>}>
          L = 20 · log₁₀( p<sub>rms</sub> / p<sub>0</sub> )
        </Eq>
        <P>
          In the sidebar, the <K>Mic Calibration</K> section (closed until you open it; it still shows the value applied) takes the sensitivity in mV/Pa and, if you know it, the full-scale voltage of your recording chain (<K>Full scale (V)</K>, 1 V by default). PySQA computes
          the pressure that corresponds to full scale:
        </P>
        <Eq n={2} where={<>Example, with 1 V at full scale: a 50 mV/Pa microphone gives 1000/50 = 20 Pa at full scale; a maximum-amplitude tone is then worth about 117 dB SPL (RMS).</>}>
          p<sub>FS</sub> [Pa] = V<sub>FS</sub> [V] · 1000 / sensitivity [mV/Pa]
        </Eq>
        <Callout kind="warn" title="Without calibration, the metrics have no absolute value">
          Psychoacoustic metrics depend on the real level of the sound. When the file is not calibrated, PySQA assumes that full
          scale is 1 Pa (a maximum-amplitude tone would be ≈ 91 dB SPL). The numbers are useful to <em>compare</em> files recorded
          in the same way, but they are not absolute values. To calibrate, use an acoustic calibrator <Cite ids={['iec60942']} /> on the
          Data Acquisition page and bring the already calibrated recording into Post-Processing, or calibrate right here (see below): by typing the sensitivity or by measuring it on a calibrator recording.
        </Callout>
        <P>
          So that this does not go unnoticed, PySQA marks the results of files without calibration: the result card of each metric
          gets the badge <em>Not calibrated: full scale = 1 Pa</em> (a maximum-amplitude tone has a 1 Pa peak, ≈ 91 dB SPL), and the file list shows on each file the badge <em>cal X mV/Pa</em> or <em>uncal</em> (amber).
          In the Batch, these files get an amber asterisk in the list and in the table, and the XLSX workbook has a <em>Calibration</em> column
          (the sensitivity in mV/Pa, or <em>Not calibrated</em>) and a note. Do not compare these numbers with a specification limit.
          Without calibration, the card's sentence “in words” does not say whether the value is high or low, and the Δ mode does not subtract a
          calibrated file from an uncalibrated one (the scales do not compare). The card also warns when the signal itself makes the number
          doubtful: a <strong>DC</strong> component (apply a 10 Hz high-pass), <strong>clipping</strong> (samples stuck at full scale) or a file
          <strong> already weighted</strong> with A or C, which the metric would weight again.
        </P>
        <Section id="cal-opcoes" title="How to calibrate: type it, apply to all, use a calibrator" level={3}>
          <P>The <K>Mic Calibration</K> section of the sidebar offers three ways. In all of them the calibration is kept per file and, if the server forgets the session (restart, inactivity), the browser brings the file back already calibrated, with the same sensitivity and the same full-scale voltage.</P>
          <UL>
            <li><strong>Type it.</strong> Enter the sensitivity in mV/Pa and, if it is not 1 V, the <K>Full scale (V)</K>: the voltage that a sample of value ±1.0 stands for in your recording chain (the input range of the interface). With one file, <K>Set</K> calibrates it. With several, the main button is <K>All files</K> and <K>This file only</K> calibrates just the selected one; after that a line says how many are left uncalibrated and offers <K>Give them the same values</K>. In Batch, a notice appears when the files chosen mix calibrated and uncalibrated ones (the values of these come out on a digital scale and do not compare).</li>
            <li><strong>All files.</strong> The <K>All files</K> button gives the same value to every file in the list (the usual case: several recordings made with the same microphone and gain). The option <K>Also use it for files added later</K> extends the value to the files you upload in this session; it lasts only until the page is reloaded. A processed file always inherits the calibration of the original.</li>
            <li><strong>Calibrator recordings are kept apart.</strong> A WAV uploaded with the upload button of <K>Measure it from a calibrator recording</K> is not an analysis file: it is not in the file list, in Batch, in <K>Compare with</K>, in <K>All files</K> or in the exports, and goes to a line of its own, <K>Calibrator recordings</K>, with a remove button. If you pick a file that was already an analysis file as the calibrator, nothing changes in it. The calibrator mark is kept in the browser's copy, so it survives a server restart and a page reload.</li>
            <li><strong>From a calibrator.</strong> Record the acoustic calibrator <Cite ids={['iec60942']} /> (94 dB or 114 dB SPL, usually at 1 kHz; other levels and frequencies, such as a 250 Hz pistonphone, also work) with the same microphone, input gain and interface as your measurements, and upload the WAV (or use a file already loaded). Under <K>Measure it from a calibrator recording</K> pick the file, the level and the frequency, and click <K>Measure sensitivity</K>. The server filters the signal in a 1/3-octave band around the tone (hum and noise outside the band do not count), finds the steadiest stretch of up to 3 s (the start, when the calibrator is being fitted, and the end, when it is pulled off, are left out) and computes (if the tone is not at the frequency given, a 250 Hz pistonphone measured as 1 kHz for instance, the measurement is refused and the message says at what frequency the strongest tone is):</li>
          </UL>
          <P>
            sensitivity [mV/Pa] = V<sub>rms</sub> · 1000 / p<sub>rms</sub>, with V<sub>rms</sub> = RMS of the samples of the tone × V<sub>FS</sub> and p<sub>rms</sub> = 20 µPa · 10<sup>L/20</sup>.
          </P>
          <P>
            Example: the 94 dB SPL calibrator gives p<sub>rms</sub> ≈ 1.002 Pa. If the recorded tone has an RMS of 0.05 (−26 dBFS) and the full scale is 1 V, V<sub>rms</sub> = 50 mV and the sensitivity is ≈ 50 mV/Pa.
            The full-scale voltage enters as a factor: the same recording read with 2 V is that of a microphone with twice the sensitivity. The result is exactly the inverse of the rule of Eq. 2, so a file calibrated with it shows the level of the calibrator (94 dB, 114 dB) when measured.
            On synthetic tones, with noise and with a gradual start, the recovered value is within 0.05 dB of the true one (<code>dev-tests/test_calibrator.py</code>).
          </P>
          <P>
            The result comes with the frequency at which the tone was found, its level in dBFS, the stretch used and warnings (clipping, an impure or unsteady tone, a frequency far from the one given). Then <K>Apply to selected file</K> or <K>Apply to all</K>.
            The Data Acquisition page has a wizard that measures the calibrator live, in the browser; here the measurement is done on the server, on a file already loaded.
          </P>
        </Section>
        <Section id="cal-sensores" title="Sensors saved in the account" level={3}>
          <P>
            With a free account you register your microphones, accelerometers and hammers once (name, maker, model, serial number, sensitivity, full scale, calibration date and validity in months) and pick them from a list in the calibration of Post-Processing, Batch, Data Acquisition and System Analysis. The button next to the list opens the register, which is also in <K>My account</K>. Without an account, typing works as before.
          </P>
          <UL>
            <li><strong>Same calculation.</strong> Choosing a sensor only fills the fields: the result is bit for bit the same as typing the number.</li>
            <li><strong>Units.</strong> Microphone in mV/Pa, accelerometer in mV/(m/s²) (mV/g is accepted and converted with g = 9.80665 m/s²), hammer in mV/N. A pressure channel lists microphones only.</li>
            <li><strong>A copy in the file.</strong> The calibrated file keeps a copy of the sensor. Editing or deleting the sensor later does not change it; typing another sensitivity drops the copy. Name, serial number and calibration date go to the export metadata, the report and the project file, which opens without an account.</li>
            <li><strong>Validity.</strong> A calibration that expired, or expires within 30 days, raises a notice. Nothing is blocked.</li>
            <li><strong>After the calibrator.</strong> With a sensor chosen, the measurement offers to update its sensitivity and date. The value measured live in Data Acquisition includes the browser's and the interface's gain at that moment.</li>
            <li><strong>CSV.</strong> The list can be exported and imported as CSV.</li>
          </UL>
          <P>The set-up file (<code>.json</code>) keeps the calibration but not the sensor; the project (<code>.pysqa</code>) keeps both.</P>
        </Section>
        <P>
          In dBFS, every view uses the same reference: 0 dBFS is a maximum-amplitude sine. So a tone reads the same number in the
          <strong> spectrum</strong>, the <strong>1/3-octave bands</strong>, the spectrogram and the order map (the RMS value re full scale plus
          3.01 dB). In dB SPL, all of them use the RMS value re 20 µPa.
        </P>
      </Section>

      {/* ── 4 ── */}
      <Section id="trecho" title="Selecting a segment">
        <P>
          Often only part of the recording matters: a start-up noise, an event, a stable stretch. In the Time & Frequency view,
          drag over the waveform (or type the limits in the <K>Section</K> bar) to choose the segment. All views, metrics and
          the batch then use only that segment, and the time axes keep showing the original time of the file.
        </P>
        <Callout kind="tip">Computing only the segment of interest also greatly reduces time and memory, especially for the ECMA-418-2 metrics.</Callout>
      </Section>

      {/* ── 5 ── */}
      <Section id="visualizacoes" title="Views">
        <Section id="v-onda" title="Waveform" level={3}>
          <P>
            Shows the amplitude over time (in full scale, or in pascals if the file is calibrated). For long files, PySQA draws at most
            8,000 points, but it keeps the <em>maximum and minimum</em> of each stretch, so short peaks and clipping never disappear
            from the drawing. The peak of the whole file appears below the chart.
          </P>
          <P>
            Above the chart, the <strong>Signal statistics</strong> table gives the <strong>mean</strong>, <strong>standard deviation</strong>,
            <strong> minimum</strong> and <strong>maximum</strong> of the samples of the chosen section, like the spectrum beside it, or of the whole file without one (in full scale, or in pascals if calibrated); the table's title says which.
            Once the calibration is entered, it also shows the levels in dB re 20 µPa: <strong>LZeq</strong> and <strong>LAeq</strong> (equivalent
            level, unweighted and A-weighted), <strong>LZmax</strong> and <strong>LAmax</strong> (highest level with <em>Fast</em> response, 125 ms) and
            <strong> Lpeak</strong> (highest instantaneous sound pressure, unweighted). A stereo file has one row per channel, and the file in
            each file of <K>Compare with</K>, another.
          </P>
        </Section>

        <Section id="v-espectro" title="Spectrum" level={3}>
          <P>
            The spectrum shows <em>how much energy there is at each frequency</em>. PySQA splits the segment into overlapping blocks of <em>N</em> samples,
            applies a window to each block, computes the fast Fourier transform (FFT) and <strong>averages the power</strong> of the blocks
            (Welch's method <Cite ids={['welch1967']} />). The frequency resolution is Δf = fs / N, and averaging <em>K</em> blocks reduces the scatter of
            broadband noise by about 1/√K, so the result no longer depends on the duration of the segment. The default is N = 8192 at 48 kHz (Δf = 5.86 Hz),
            50 % overlap and a Hann window; a file shorter than one block uses a single FFT. The header of the spectrum card sums these parameters up in chips; <em>Adjust</em> opens the controls row, where you choose the <strong>block</strong> (or
            <em> Whole file</em>, a single FFT with the finest resolution), the <strong>overlap</strong>, the <strong>window</strong> (Hann, Hamming, Blackman, flat top,
            rectangular) and the <strong>scale</strong>; the caption below shows the Δf, the number of averages and the equivalent noise bandwidth (ENBW) actually used
            <Cite ids={['harris1978']} />.
          </P>
          <P>
            <strong>Scales.</strong> With <em>X</em><sub>k</sub> the FFT of a block, <em>w</em> the window, <em>S</em><sub>w</sub> = Σ<em>w</em> and
            <em> S</em><sub>2</sub> = Σ<em>w</em>²: in the <strong>Spectrum</strong> scale each line is 2·⟨|<em>X</em><sub>k</sub>|²⟩ / <em>S</em><sub>w</sub>² (the mean square
            of a tone that falls on the line; the level is 10·log<sub>10</sub> of it over (20 µPa)², in <strong>dB SPL</strong>, or in peak dBFS if the file is not calibrated: a
            94 dB SPL tone reads 94 dB). In the <strong>PSD</strong> (power spectral density) scale each line is 2·⟨|<em>X</em><sub>k</sub>|²⟩ / (fs·<em>S</em><sub>2</sub>), in
            Pa²/Hz, and the level is given in <strong>dB re (20 µPa)²/Hz</strong> (or <strong>dBFS/Hz</strong>, relative to 1 FS²/Hz). The integral of the PSD over frequency is the
            mean square of the signal (Parseval), and the PSD of white noise does not change with N, whereas the level per line of noise rises by 10·log<sub>10</sub>(N) with the block.
            The two scales are related by <em>S</em> = PSD · ENBW, with ENBW = fs·<em>S</em><sub>2</sub> / <em>S</em><sub>w</sub>² (1.5 bins for Hann)
            <Cite ids={['bendat2010']} />. Use <em>Spectrum</em> to read tones and <em>PSD</em> to compare broadband noises measured with different resolutions.
            A spectrum with many lines (one FFT of the whole file, for instance) is drawn with about 2400 points: in the PSD each point is the
            <strong> power mean</strong> of its lines, and in the Spectrum the <strong>largest</strong> of them, so that a tone keeps its level. The export
            carries up to 262 144 lines at full resolution, and the metadata say whether there was a reduction and of which kind.
          </P>
          <Figure n={1} title="Spectrum of two tones (1 kHz at 94 dB and 3 kHz at 74 dB) in weak noise. The peaks read the true levels."
            note="4 s synthetic signal, calibrated, one FFT of the whole segment. For a tone between two FFT lines, the Hann window can underestimate the peak by up to about 1.4 dB (the flat-top window, by less than 0.1 dB).">
            <SpectrumChart />
          </Figure>
          <P>
            To draw quickly, the spectrum is reduced to 2,400 points on a logarithmic axis: each point keeps the <em>peak</em> of its
            band (no tone disappears). Stereo files get one curve per channel, left and right. The drawing follows the idea of windowed spectral
            analysis described by Harris <Cite ids={['harris1978']} />.
          </P>
          <P>
            <strong>Axes.</strong> In the row above the spectrum, <K>Frequency</K> takes the start and end of the axis in Hz (for example 20 and 10000) and there are ready buttons
            (20 Hz–20 kHz, 20 Hz–10 kHz, 100 Hz–5 kHz); <K>Level</K> does the same on the vertical axis. <K>Auto</K> goes back to the automatic setting. Dragging the chart to zoom also updates these fields, and the
            chosen range is kept when you change file or mark points.
          </P>
          <P>
            <strong>Cursors with the right click.</strong> Right-click on the chart to open a menu at the point you indicate:
            <K>Mark this point</K> (the frequency and level of the nearest point of the curve), <K>Mark the nearest peak</K> (the highest value of the curve within 1/3 octave around the click, useful to read a tone without hitting the FFT line),
            <K>Harmonics from here</K> or <K>from the nearest peak</K> (draws f₀, 2×, 3× … up to the end of the axis, at most 40 lines, the first ten labelled), <K>Axis: start here</K> and <K>end here</K>,
            and <K>Clear marks and harmonics</K>. The menu moves with the arrow keys and closes with Esc. The fundamental can also be typed in <K>f₀</K>. A plain left click
            no longer marks points, so that an accidental click does not clutter the chart; the value under the pointer still shows when you hover.
          </P>
        </Section>

        <Section id="v-espectrograma" title="Spectrogram" level={3}>
          <P>
            The spectrogram splits the signal into short blocks and computes the spectrum of each one; the result is an image in which the
            horizontal axis is time, the vertical axis is frequency and the color is level. It is the right tool for sounds that change: accelerations,
            whistles, impacts. The method is the short-time Fourier transform <Cite ids={['allen1977']} />.
          </P>
          <Figure n={2} title="Spectrogram of a sweep signal (chirp) from 200 Hz to 3.8 kHz: the frequency rises with time."
            note="NFFT 256, 50 % overlap, Hanning window, fs = 8 kHz.">
            <SpectrogramChart />
          </Figure>
          <Table
            head={['Parameter', 'Default', 'Effect']}
            widths={['24%', '16%', '60%']}
            rows={[
              ['NFFT', '2048', 'Block size. Larger = finer frequencies, blurrier time (Δf = fs / NFFT).'],
              ['Overlap', '75 %', 'How much a block repeats of the previous one. More overlap = smoother image, slower computation.'],
              ['Window', 'Hanning', 'Shape of the window of each block (see “Windowing” below).'],
              ['Colormap / Freq. scale', 'magma / log', 'Appearance and frequency axis (logarithmic or linear).'],
              ['Max frequency', '20 kHz', 'Cuts the vertical axis (limited to the Nyquist frequency).'],
              ['Dynamic range', '90 dB', 'Range of dB below the maximum that receives color; whatever is below becomes the floor.'],
            ]}
          />
          <Callout kind="info">
            There is an unavoidable trade-off: long blocks resolve frequency well and time poorly; short blocks do the opposite. The
            colour is the level of the RMS value of each line, on the same scale as the spectrum: <strong>dB SPL</strong> if the file is calibrated (a 1 Pa RMS tone reads 94 dB,
            whatever the NFFT or the window), or <strong>dBFS</strong> if it is not (0 dBFS is a maximum-amplitude tone); the colour bar title says which. With more than 400 time columns, PySQA
            groups the columns and shows, for each frequency, the <em>largest</em> value of the group, so a click of a few milliseconds does not disappear from the image
            (before, one column in every <em>k</em> was dropped).
          </Callout>
          <P>
            <strong>Cursors.</strong> A click on the spectrogram marks cursor 1; the next one, cursor 2 (clicks alternate; the buttons of the
            <em> Cursors</em> bar, under the chart, choose which comes next, and × removes them). Each cursor reads the cell under it: the time and frequency of the
            cell centre and the level, in the colour bar unit. The bar also shows <strong>Δ = cursor 2 − cursor 1</strong>: time, frequency, interval in
            octaves (log₂ f₂/f₁) and level. With compared files the cursors stay at the same time and frequency when you switch the file shown, and a table gives the level
            of every file at those points, each with its own section and calibration (“—” when the point lies outside the file's section). With a reduced
            time axis (more than 400 columns), the level read is the maximum of the group of columns.
          </P>
        </Section>

        <Section id="v-oitava" title="1/3-octave bands" level={3}>
          <P>
            The ear does not resolve isolated frequencies as well as wide bands; that is why in acoustics it is common to summarize the spectrum
            in bands whose width is 1/3 octave. PySQA uses the 31 preferred center frequencies, from 20 Hz to 20 kHz
            <Cite ids={['iso266']} /> as labels; the calculation uses the exact base-10 frequencies of IEC 61260-1 <Cite ids={['iec61260']} />:
            G = 10<sup>3/10</sup>, f<sub>m</sub> = 1000·G<sup>k/3</sup> Hz (k = −17 … +13) and band edges f<sub>c</sub>·G<sup>∓1/6</sup> (for example, the 1 kHz band
            goes from 891 to 1122 Hz). Each band is a 6th-order Butterworth band-pass filter applied <em>forward only</em> (as in a real-time
            analyzer; the zero-phase of a two-pass filter squares the response and gives −6 dB at the band edge). To keep the low bands stable and exact at 48 kHz,
            the signal is decimated by factors of 2 until the sample rate of the band is 12 to 24 times its center frequency (the highest bands are computed after
            interpolation, so that the warping of the bilinear transform near Nyquist does not push the response outside the limits). The level is the RMS value of the
            filtered signal; the start-up of the filter is warmed up with a smooth extension of the signal itself, which is discarded. Bands above 98 % of the Nyquist frequency are omitted.
          </P>
          <P>
            <strong>Conformity.</strong> The test <code>dev-tests/test_octave_iec.py</code> measures, with pure tones, the relative attenuation of every band at the frequencies
            of Table 1 of IEC 61260-1 (class 1) at 44.1, 48 and 96 kHz: all of them fall inside the limits. White noise: the sum of the bands differs from the
            broadband level by less than 0.1 dB. A tone at the edge between two bands reads about −3.4 dB in each, and the energy sum of the two gives the true level
            within 0.4 dB. The previous version (4th-order two-pass Butterworth, base-2 edges) lost 0.45 dB on white noise and 1.9 dB on a tone at an edge.
          </P>
          <P>
            <strong>Start and end of the file.</strong> A recording starts and ends abruptly, and a filter rings at those edges. Before filtering, each end is
            continued by linear prediction (Burg, order 32): a tone goes on as itself and noise fades out smoothly. The same is done for the A/C weighting.
            Without it, a 1 kHz tone at 94 dB could read 41–65 dB(A) in the 20 to 63 Hz bands, depending on the phase of the first sample; now it stays under 24 dB.
          </P>
          <Figure n={3} title="1/3-octave levels of a white noise and a pink noise, both with 70 dB SPL overall."
            note="White noise has the same energy per hertz, so it rises 3 dB per octave across the bands; pink noise has the same energy per octave and stays flat.">
            <OctaveChart />
          </Figure>
          <Callout kind="warn" title="Not a certified instrument">
            The filters were designed and checked against the class 1 limits of IEC 61260-1 <Cite ids={['iec61260']} />, but PySQA has not gone
            through the pattern-evaluation tests of IEC 61260-2, and the quality of the result also depends on the measurement chain (microphone,
            calibration). For formal compliance, use a certified analyzer.
          </Callout>
          <P>
            In <K>⚙</K> you choose the weighting: <strong>Z</strong> (none) or <strong>A</strong> (applied before splitting into bands,
            see “Frequency weighting (A and C)”).
          </P>
        </Section>

        <Section id="v-envelope" title="Envelope" level={3}>
          <P>
            The envelope is the amplitude contour: the “cover” of the signal. It reveals modulations, that is, slow variations in volume, which are
            the basis of metrics such as roughness and fluctuation strength. PySQA obtains it from the analytic signal (Hilbert transform): the
            envelope is the magnitude of this complex signal <Cite ids={['marple1999']} />. For a calibrated file the envelope is in pascals and its
            spectrum in dB SPL (the RMS of each modulation component); without calibration, in full scale and dBFS.
          </P>
          <Figure n={4} title="400 Hz tone amplitude-modulated at 16 Hz (80 % depth) and its envelope."
            note="The envelope rises and falls 16 times per second, like the modulation.">
            <EnvelopeChart />
          </Figure>
          <UL>
            <li><strong>Smoothing (ms):</strong> optional moving average, to smooth the contour (0 = off).</li>
            <li><strong>LPF (Hz):</strong> optional 4th-order low-pass filter on the envelope, applied in both directions.</li>
            <li>The <strong>envelope spectrum</strong> shows at which frequencies the volume oscillates (the modulation frequencies).</li>
          </UL>
        </Section>

        <Section id="v-ordens" title="Order analysis (RPM)" level={3}>
          <AccountNote />
          <P>
            In rotating machines (engines, compressors, fans, gears) much of the sound follows the speed. An <strong>order</strong> is a
            multiple of the shaft's rotation frequency: order <em>k</em> at <em>n</em> rpm is at <em>k</em>·<em>n</em>/60 Hz (order 2
            of an engine at 3000 rpm is at 100 Hz). The <K>Orders</K> view shows seven charts (picked from a list on a phone).
          </P>
          <UL>
            <li><strong>RPM × order:</strong> the signal is resampled at constant steps of shaft angle (the angle is the integral of the RPM curve), cut into blocks of 1/Δorder revolutions with 50 % overlap and a Hann window. Each order stays on a straight line, even in a fast run-up, without the smearing of an ordinary spectrum <Cite ids={['fyfe1997']} />. Before resampling, a low-pass removes what would fold onto the orders at the lowest speed; where that cut a high order at high speed, the cell is left empty.</li>
            <li><strong>RPM × frequency:</strong> the spectrum (Hann, NFFT) of each frame, placed at the frame's mean RPM; frames of the same RPM step are averaged in power. The cut orders are drawn as dotted lines. The automatic RPM step is that of about 80 steps over the range, but never finer than the RPM change between two consecutive order blocks (90th percentile), rounded to 1, 2, 5, 10, 20, 25, 50, 100&hellip; rpm: on a fast run-up every step gets at least one block, and the order cuts have no holes.</li>
            <li><strong>Order cuts:</strong> the RMS level of each chosen order against RPM (power of the order's line and its two neighbours, divided by the window's noise bandwidth: exact for an order on a line, −0.1 dB half a line off), with the overall level dashed. Orders less than three lines apart (3 × Δorder) leak into each other's cut; the summary warns, and a finer resolution solves it. The default resolution is 0.125 order (blocks of 8 revolutions), and an order to cut must fall on a line (a multiple of the resolution). A cut above the highest order of the settings raises the highest order for that analysis only, and the summary says so (<em>Highest order: 20 → 24</em>).</li>
            <li><strong>Vold-Kalman:</strong> the level of each order to cut from the Vold-Kalman filter <Cite ids={['vold1993', 'tuma2005']} />, against RPM or time. The signal is multiplied by e<sup>−jθ</sup>, with θ = 2π·order·(shaft revolutions), which brings the order near 0 Hz; the complex envelope <em>z</em> is the one that minimises the error to that signal plus <em>r</em>² times the energy of its 1st or 2nd difference (1 or 2 poles), a banded system solved at once (a zero-phase filter). The order's RMS level is √2·|<em>z</em>|. The weight <em>r</em> comes from the chosen bandwidth B, the −3 dB band around the order: <em>r</em>² = (√2 − 1)/(2 − 2·cos(π·B/fs))<sup>p</sup>. For narrow bands the demodulated signal is first decimated to about 40·B samples per second. Unlike the cuts there are no blocks of revolutions: the level follows fast changes of amplitude, limited only by the band. A narrow band separates close orders, fixed tones and noise better; a wide one follows fast changes better. By default the orders are <strong>extracted jointly</strong>: they all share the same data equation (the signal ≈ the sum of the orders), and the joint minimum is reached by block Gauss-Seidel sweeps, each order solved by the single-order filter on the signal minus the other orders' current estimates, until no order changes by more than 0.5 % of the signal's RMS (12 sweeps at most; the summary shows how many). So where two orders come within B of each other, each keeps its own part instead of both adding up. With <K>One at a time</K> (gear) each order is extracted alone, faster, and close orders add up. A fixed tone that is not an order (a resonance) is not in the equation: where an order passes it within B, it adds to that order's level. The first and last 1/B second (and the stretch before the first tachometer pulse) stay out of the means per RPM step and are shaded on the time axis. The <K>Orders only</K> and <K>Without the orders</K> buttons make a new file, from the whole file, with the sum of the extracted orders or with the signal minus them, on every channel but the tachometer one (kept, so the new file can be analysed again); listen to it, compare it with the original or compute metrics on it.</li>
            <li><strong>Metric × RPM:</strong> a metric (loudness, sharpness, roughness, LAF level&hellip;), chosen in the selector above the chart, against RPM. The metric's time curve is calculated as in the metric view (same channel, section and calibration; the field type and the precision sit beside the selector); each point gets the RPM of its instant (interpolated on the RPM curve) and the points of one RPM step are grouped: the solid line is the step's mean (energy mean for levels in dB, such as LAF) and the dotted one the maximum. The RPM step is the order analysis one, so the charts line up. It applies only to metrics with a time curve; single-value ones (TNR, PR, SII, IPM&hellip;) show a notice. In a slow run-up each step gathers more points; in a fast one a step's mean comes from few instants, and the number of points shows on hover.</li>
            <li><strong>Metric of the orders:</strong> how much of a metric each order brings. The <K>Split the orders</K> button divides the whole file, by one Vold-Kalman extraction with the orders, bandwidth and poles of the Vold-Kalman chart, into one file per order and one with the rest (the file without the orders); the parts add up exactly to the file and join the file list, to listen to, compare or use in Batch. The metric chosen above the chart is computed on the whole file and on each part (same channel, section, calibration and field type): under <K>Global value</K>, side by side as bars; under <K>× RPM</K>, each part's curve grouped by RPM step, as in Metric × RPM. The values are in the row under the chart. Psychoacoustic metrics do not add up: the loudness of the parts does not give that of the whole file, and an order alone can sound different from when the others mask it. The parts are remade, with the same data, when the session is restored; changing the orders, bandwidth, poles or RPM source needs a new split. The <K>Remove the parts</K> button deletes the part files from the list (the original file stays).</li>
            <li><strong>RPM × time:</strong> the RPM curve used, to check it.</li>
          </UL>
          <P>The RPM can come from two sources, chosen under the gear:</P>
          <UL>
            <li><strong>Tachometer:</strong> a channel of the same file with pulses (optical or magnetic sensor, encoder). Rising edges are found with hysteresis (two levels, halfway between the low and high states of the signal), the time of each is interpolated between samples, and RPM = 60/(Δt · pulses per revolution) comes once per revolution. A missed or extra pulse (an interval more than 20 % away from the median of its neighbours) is ignored and counted in the summary.</li>
            <li><strong>From the sound:</strong> with no tachometer, the RPM is the ridge of an order you name (for example order 2 of a four-stroke four-cylinder engine) within an RPM range. The ridge is followed frame by frame along the path of highest level with a penalty for jumps, as in the spectrogram-based tacholess methods <Cite ids={['peeters2019']} />. The chosen order must be the strongest in the range: if another order is stronger, the RPM comes out multiplied by the ratio between them. The <em>Weak ridge</em> warning appears when the ridge barely stands out of the noise, <em>Jumps in the RPM</em> when the RPM leaves its trend by more than 10 % between two frames (the ridge switched orders) and <em>RPM at the edge of the range</em> when it sticks to an end of the range (the wrong order, or a range that does not hold the speed), and <em>Strong line at 1/2 of the ridge</em> when a line nearly as strong as the ridge sits at half (or a third) of its frequency (the order given may be a multiple of the real one, and the RPM would read 2 or 3 times too high); always check the RPM × time chart. Beside these warnings the <K>Adjust the RPM</K> button opens the settings. If another channel of the file is a pulse train (a tachometer), the summary offers <K>Use the tachometer (channel X)</K>: with it the RPM is exact. Each frame lasts a few tenths of a second, so in a very abrupt change of speed (thousands of rpm per second) the ridge misses the corners: prefer the tachometer there.</li>
          </UL>
          <P>
            Levels are in dB SPL with a calibrated file (dBFS without calibration), as in the spectrogram. The analysis uses the metric
            channel and one file at a time (A). The export has the cuts, the order map, the RPM curve the Vold-Kalman levels per RPM step and the metric × RPM of the metric chosen in the chart (mean, maximum and number of points per step). The validation with a synthetic
            run-up of known RPM is in <em>Documentation &gt; Validation</em>. The validation of the Vold-Kalman filter
            (−3 dB band, level of a steady order and of a run-up) is there too.
          </P>
        <Figure n={5} title="A run-up in hertz and in orders. Play it and compare: against frequency the peaks move; against order they stand still and the fixed resonance moves."
          source={<>PySQA (sketch on this page); order tracking after <Cite ids={['fyfe1997']} />.</>}
          note="Schematic signal: orders 1, 2 and 4 and a structural resonance at 180 Hz, which amplifies the order crossing it.">
          <OrdersDemo />
        </Figure>
        </Section>

        <Section id="v-comparar" title="Comparing several files" level={3}>
          <P>
            Under <K>Compare with</K>, in the sidebar, tick the files to overlay on the selected one. The selected file is the <strong>reference (A)</strong>; the ticked ones are B, C, D&hellip;
            in the order they were ticked. At most <strong>8 files at once</strong>, A included; <K>Clear</K> unticks them all. Each file uses <strong>its own section</strong> and <strong>its own calibration</strong>;
            if one is calibrated and another is not, the views warn that the levels are in different units (dB SPL and dBFS).
          </P>
          <P>
            <strong>Colours.</strong> Each file has a fixed colour, the same in every view and in the list. With a single file the usual colours apply (teal in time, orange in frequency, amber in the envelope);
            with several, each file uses its own. The palette has 8 colours, chosen for the dark background and for the common colour-vision deficiencies (protanopia, deuteranopia, tritanopia): the last four
            are also dashed, so two colours that look alike are still told apart by the line. The legend sits <strong>above</strong> the chart, not over it, in a row that scrolls sideways on a phone; a click on a file in the legend hides or shows its curves.
          </P>
          <UL>
            <li><strong>Waveform:</strong> the files are overlaid with some transparency, the loudest drawn first so that the quieter ones stay visible. Stacking one chart per file would leave no room for the spectrum, and the point is to see the levels on one scale. A right channel is dotted.</li>
            <li><strong>Spectrum, 1/3-octave, envelope:</strong> one curve per file. In the 1/3-octave view, with several files the grouped bars give way to lines with markers, which stay readable with eight files.</li>
            <li><strong>Metrics:</strong> the time curves and the specific (per band) curves of every file. The calculations are requested from the server two at a time, in the order A, B, C&hellip;: the server computes one at a time and queues the others, and each file shows its turn and its progress.</li>
            <li><strong>Spectrogram:</strong> still shows one file at a time, with a file switcher at the top.</li>
          </UL>
          <P>
            <strong>Δ mode.</strong> The <K>Δ vs A</K> button appears in the spectrum, the 1/3-octave and the metrics and plots, for each compared file, <strong>the file minus A</strong>, with the axis label <em>Δ (X − A)</em> and the line at zero, which is A.
            What is subtracted in each case:
          </P>
          <UL>
            <li><strong>Spectrum:</strong> the level difference in dB, point by point, on the frequency axis of A; the other spectrum is linearly interpolated onto it (and has no value where its axis does not reach).</li>
            <li><strong>1/3-octave:</strong> the difference in dB, band by band, with the bands matched by centre frequency.</li>
            <li><strong>Metrics, time curve:</strong> the absolute difference of the values, after resampling the other file's curve onto the time axis of A (linear interpolation; beyond the duration of the other file the line has a gap).</li>
            <li><strong>Metrics, specific curve:</strong> the absolute difference on the common axis of A (for example, the specific loudness on the Bark axis). It does not exist for the tone lists (TNR and PR), which have no common axis.</li>
          </UL>
          <P>
            <strong>A/B listening and the keys 1&ndash;8.</strong> With files under <K>Compare with</K>, the player gains a button per file (<K>A</K>, <K>B</K>, <K>C</K>&hellip;). The keys <K>A</K> and <K>B</K> choose A and B, and <K>1</K> to <K>8</K> choose the first to the eighth file
            (<K>1</K> is A, <K>2</K> is B&hellip;). The switch happens <strong>at the same point of the playback</strong>, without stopping, and keeps playing if it was playing: it is the most direct way to hear
            the difference between the original and the processed one. All the files are loaded together, so the switch is almost immediate. If the chosen file is shorter, the switch lands at its end. The keys
            are ignored while you type in a field. Always listen at the same volume; PySQA does not match the loudness of the files, and a louder sound tends to seem better.
          </P>
        </Section>

        <Section id="v-cartao" title="Result card" level={3}>
          <P>
            When you pick a metric, the top of the screen shows a card with the result: the main value in large type, with its unit; the name of the metric and the <strong>standard</strong> it implements
            (the same text that goes into the export metadata); the <strong>secondary values</strong> (for metrics with a curve over time: the mean, N5, N10, N50 and the maximum, with the letter of the metric; for ISO 532-1 loudness:
            N5, the stationary N and Nmax, with the <K>Method</K> selector choosing which one is in large type); and <strong>what the number depends on</strong>: the calibration
            (<em>calibrated, X mV/Pa</em>, with the full scale if it is not 1 V, or the amber badge <em>Not calibrated: full scale = 1 Pa</em>), the field type (for the metrics it applies to) and the section analysed.
          </P>
          <P>
            With <K>Compare with</K>, the card compares the files. With <strong>one</strong> compared file it is a table with A (the selected one), B, the difference <strong>Δ = B − A</strong> and the relative difference <strong>Δ % = (B − A) / |A|</strong>, relative to A (the reference file), for the main value and for each secondary value.
            With <strong>more</strong> than one it is a table with a row per file (A first), the main value and the secondary ones in columns, and <strong>Δ = X − A</strong> and <strong>Δ % = (X − A) / |A|</strong>, relative to A, for the main value. A value in dB has no Δ %: the percentage would depend on the reference of the level. The convention is the same in every case, the Δ mode of the charts included: A (the selected file) is the reference, the difference is always <strong>X − A</strong> and the percentage is relative to A; a positive value means the compared file is larger than A.
            The card can be <strong>folded to one line</strong> (values and difference) by tapping its title or the arrow; on a phone it starts folded, so that it does not push the chart down, and the choice is remembered.
            The <K>Copy</K> button takes the values, as tab-separated text, to a spreadsheet (with the calibration, the field type and the section).
          </P>
          <P>
            The <strong>In words</strong> line reads the main value (A's, when files are compared). It has two parts. The <strong>comparison with the sound that defines the unit</strong> is exact: loudness as the level of an equally loud 1 kHz tone (phon; ISO 532-1 and ECMA-418-2 have different sone scales, and each uses its own: 60 phon is 4 sone in the first and about 2.8 in the second); sharpness, roughness, fluctuation strength and tonality as a fraction of the reference sound (1 acum, 1 asper, 1 vacil, 1 t.u.); and the A-weighted level against 85 dB(A), the 8 h occupational exposure limit.
            The <strong>band</strong> (low, moderate, high, unusual) is a reading guide, not a limit from a standard. For TNR and PR it counts the prominent tones by the ECMA-74 criterion; for tonal audibility it says whether ΔL is above the threshold. The “i” next to it shows what the metric measures and how to read it, from the <a className="text-teal hover:underline" href="/docs/glossario">Glossary</a>, with a link to hear the scale in the <a className="text-teal hover:underline" href="/docs/exemplos">Example sounds</a>.
            IPM has no band yet.
          </P>
        </Section>

        <Section id="v-estatisticas" title="Statistics over time" level={3}>
          <P>
            When the metric varies in time (loudness, roughness, tonality), a table below the global value sums up the curve: <strong>mean</strong>,
            <strong> standard deviation</strong>, <strong>minimum</strong>, <strong>maximum</strong> (with the time it occurs) and the values exceeded in 5, 10, 50, 90 and 95 % of the time.
            With <K>Compare with</K>, every compared file gets a row in the same table. The <K>Copy</K> button takes the table to a spreadsheet.
          </P>
          <UL>
            <li><strong>N5</strong> is the value the metric exceeds in 5 % of the time, that is, the 95th percentile of the curve. <strong>N95</strong> is the value exceeded in 95 % of the time (5th percentile). The rule is the same for every metric. The letter follows the metric: N for loudness (the N5 of ISO 532-1), S for sharpness, R for roughness and P (percentile) for the others; the R5 of a roughness is just the value exceeded in 5 % of the time.</li>
            <li>Every point of the curve weighs the same, because the time steps of the metric are uniform. Points that are not numbers are left out.</li>
            <li>The statistics follow the chosen segment and the calibration. The table appears only for metrics that have a curve over time; DIN sharpness and IPM do not.</li>
            <li>The start of the curve has a filter transient, which enters the minimum and the mean. To measure only the stable part, choose a segment that starts after it.</li>
          </UL>
        </Section>
      </Section>

      {/* ── 6 ── */}
      <Section id="processamento" title="Processing">
        <P>
          The <K>Process</K> tab works on the selected file; the button on each row of the list selects that file and opens the tab. The tools are Filter, Equaliser, Weighting, Trim, Ramps, Window, Loudness adjustment and Orders (which leads to the Orders view). All of them generate a <strong>new file</strong> (32-bit floating point, so it does
          not clip) and preserve the original.
        </P>
        <P>
          <strong>Before/after preview.</strong> Beside the settings, the chart shows the file as it is and as it will be: the spectrum with the gain of the
          filter, equaliser or weighting, or the waveform with the trim, the ramps or the window. It is calculated in the browser with the server's formulas and follows
          every change, without making a file. After <K>Apply</K>, the new file is selected, ready for the next tool, and <K>Compare with the original</K>
          overlays the two. In the file list, each processed file shows the sequence of what was applied.
        </P>
        <P>
          <strong>Charts on a phone:</strong> a finger dragged over a chart scrolls the page, and a tap shows the values of the point. The button <K>Turn on zoom and selection</K>, under the chart, gives the gestures to it (zoom, choosing a section on the waveform) and shows its tools; <K>Done</K> gives the scrolling back.
        </P>
        <P>
          <strong>On a phone</strong>, the button with the name of file A, at the top of the page, opens the file list: a tap changes the file, <K>Compare</K>
          overlays it on A, and <K>Calibration and more</K> opens the side panel.
        </P>
        <P>
          <strong>Undo and redo.</strong> The arrow buttons in the top bar (and <K>Ctrl</K> <K>Z</K> / <K>Ctrl</K> <K>Shift</K> <K>Z</K>) undo and redo the
          processing steps: filters, trim, ramps, window, weighting, loudness adjustment and the order filters and splits. Undo removes the file the step made and goes back
          to the source file; redo asks the server for the same file again, with the same id, so it comes out identical and returns with the calibration and
          channels it had. The clock button shows the history (up to 30 steps). It belongs to the open tab and is lost on a reload; removing a file by hand
          takes out the steps that depend on it.
        </P>

        <Section id="p-filtros" title="Filters" level={3}>
          <UL>
            <li><strong>Low-pass / High-pass:</strong> let through what is below / above the cutoff frequency.</li>
            <li><strong>Band-pass / Band-reject:</strong> let through / remove a range between two frequencies.</li>
            <li><strong>1/3-Octave EQ:</strong> 31 controls from −24 to +24 dB, one per band. Applied directly on the spectrum: each FFT line is multiplied by the gain of the band it belongs to.</li>
            <li><strong>Harmonic Notch:</strong> a series of very narrow filters (notches) at the fundamental frequency and at all its harmonics below the Nyquist frequency. The Q factor (default 30) controls the narrowness: <em>width = f / Q</em>, measured at −3 dB. Useful for removing 50/60 Hz mains noise and its harmonics. It takes up to 500 harmonics (a fundamental of at least 48 Hz at 48 kHz); for what lies below, use a high-pass.</li>
          </UL>
          <P>
            The cutoff filters are of the <strong>Butterworth</strong> type <Cite ids={['butterworth1930']} />, of order 4 by default, the flattest possible
            response in the passband. There is also a Linkwitz-Riley variant.
          </P>
          <P>
            <strong>Hearing the filter before applying it.</strong> In the Filter tool, the <K>Hear with the filter</K> panel plays the file in a loop and follows the values as you change them
            (cutoff, method, fundamental and Q), without creating any file. <K>With filter</K> and <K>Without filter</K> switch what you hear. The server gives the browser the coefficients of the filter itself,
            and the browser applies them, which gives the <strong>same level at each frequency</strong> as the final file (checked on the cutoff, band and notch filters). The difference is the <strong>phase</strong>:
            the final file uses zero phase and the preview does not. So this is a feature to <em>choose</em> the setting; check the result on the applied file. The 1/3-octave equaliser has no live preview, and neither does a notch
            with too many harmonics (a very low fundamental).
          </P>
          <Callout kind="info" title="Zero-phase filters">
            PySQA applies the filter's amplitude response without touching the phase: the filter neither delays nor distorts the waveform in time.
            The amplitude is the one the name promises: a Butterworth of order N is −3 dB at the cutoff and falls 6·N dB per octave; a
            Linkwitz-Riley of order N (two Butterworths of order N/2 in cascade) is −6 dB at the cutoff. Up to version 0.6 the filter was run
            forward and backward <Cite ids={['gustafsson1996']} />, which squared the response (−6 dB at the Butterworth cutoff, −12 dB at the
            Linkwitz-Riley one and twice the slope); the same zero phase is now obtained in the frequency domain, with the exact amplitude. Move the control:
          </Callout>
          <Figure n={6} title="Response of a 1 kHz low-pass filter: Butterworth and Linkwitz-Riley of the same order."
            source="theoretical curves of the equivalent analog filter; PySQA's digital filter is very close far from the Nyquist frequency.">
            <FilterDemo />
          </Figure>
        </Section>

        <Section id="p-janelas" title="Windowing" level={3}>
          <P>
            A <strong>window</strong> is a curve of weights between 0 and 1 that multiplies the signal segment. When a piece of sound is cut out, the edges
            “hit” abruptly and create artifacts in the spectrum (so-called spectral leakage). Windows that reach zero smoothly at the edges
            reduce this effect <Cite ids={['harris1978']} />. The choice is always a trade-off among three things:
          </P>
          <UL>
            <li><strong>Narrow main lobe</strong>: better separates two close frequencies.</li>
            <li><strong>Low side lobes</strong>: a strong tone does not “contaminate” the rest of the spectrum.</li>
            <li><strong>High coherent gain</strong>: the signal loses less energy when windowed.</li>
          </UL>
          <Figure n={7} title="The six PySQA windows (left, in time) and their frequency responses (right)."
            source="PySQA (own computation; 64-point windows, the same formulas as the windowing module)."
            note="Kaiser uses β = 14, the PySQA default. Rectangular does not smooth the edges, so it has the narrowest lobe and the highest leakage.">
            <WindowDemo />
          </Figure>
          <Table
            head={['Window', 'When to use']}
            widths={['22%', '78%']}
            rows={[
              ['Rectangular', 'Signals that already fit exactly in the segment (or transients that cannot be smoothed).'],
              ['Hanning', 'General use; it is the window of the spectrum and the spectrogram. Good balance between resolution and leakage.'],
              ['Hamming', 'Similar to Hanning, with a lower first side lobe, but which decays slowly.'],
              ['Blackman', 'When there are strong and weak tones close together and leakage must be low.'],
              ['Bartlett', 'Triangular window; simple, with moderate leakage.'],
              ['Kaiser (β = 14)', 'Extremely low leakage (about −106 dB), at the cost of a very wide main lobe (±4.7 lines).'],
            ]}
          />
          <P>
            In <K>Process</K> &gt; <K>Window</K> you choose the start and end of the segment on the chart; PySQA shows the windowed signal and the window curve before
            creating the new file.
          </P>
        </Section>

        <Section id="p-rampas" title="Ramps (fade)" level={3}>
          <P>
            A sound that starts or ends away from zero clicks on headphones. The <K>Ramps</K> tool raises the gain from 0 to 1 at the start of the section and lowers it from
            1 to 0 at the end, with half a cosine cycle, w(t) = ½ [1 − cos(π t / T)], and changes nothing in between. The default is 10 ms on each side; 0 turns a side off. The
            two ramps together must fit in the section. Every channel gets the same gain.
          </P>
          <P>
            Use it on the stimuli of the <K>Listening test</K>, which warns when a sound starts or ends abruptly. To compare metrics, apply the same ramps to every file:
            they take a little energy from the ends, which weighs more in short sounds.
          </P>
        <Figure n={8} title="Why a hard cut clicks. With a 0 ms ramp the tone starts and ends on a crest; make the ramp longer and watch the spectrum clean up."
          source={<>PySQA (computed on this page, the same cosine ramp as the server); on windows see <Cite ids={['harris1978']} />.</>}
          note="A 40 ms tone at 1 kHz. The fade-in and the fade-out have the same length.">
          <RampDemo />
        </Figure>
        </Section>

        <Section id="p-ponderacao" title="Frequency weighting (A and C)" level={3}>
          <P>
            The human ear is not very sensitive to extreme lows and highs. The <strong>A</strong> and <strong>C</strong> weightings of the sound level
            meter standard <Cite ids={['iec61672']} /> imitate this sensitivity: the A curve strongly attenuates low frequencies and is the one
            used in noise limits (dB(A)); the C curve is flatter and is usually applied to high-level sounds.
          </P>
          <Figure n={9} title="A and C weighting curves (magnitude response) and the values tabulated in the standard."
            note="Both are 0 dB at 1 kHz. The circles and diamonds are the nominal values of IEC 61672-1; the curves pass through them.">
            <WeightingDemo />
          </Figure>
          <P>
            PySQA applies the weighting <strong>only once</strong>, in the frequency domain, with the exact analytic response of the standard and zero
            phase. We checked the weighting against the standard's table at 44.1, 48 and 96 kHz, with a maximum difference of 0.1 dB.
          </P>
          <Callout kind="tip" title="Do not weight before computing psychoacoustic metrics">
            Loudness, sharpness, roughness and the other metrics already include the response of the ear within the model. Applying A before them
            counts the same effect twice.
          </Callout>
        </Section>

        <Section id="p-loudness" title="Loudness adjustment" level={3}>
          <P>
            To compare the <em>timbre</em> of two sounds without the volume difference getting in the way, the <K>Loudness Adj.</K> tab adjusts the level
            of one file until its loudness (ISO 532-1, stationary method, free field) equals that of a reference file
            <Cite ids={['iso532']} />. Since loudness is not proportional to amplitude (it grows with the amplitude raised to about 0.6),
            PySQA starts from this power law and corrects the gain in successive steps, measuring the real loudness, until it hits the target within
            0.5 %. Each file is read with its own calibration (in pascals), so the reference and the adjusted file may have been recorded with
            different microphones or gains. The result is a mono file, and the gain applied goes into the processing history of the export.
          </P>
        </Section>
      </Section>

      {/* ── 7 ── */}
      <Section id="metricas" title="Psychoacoustic metrics">
        <P>
          Psychoacoustics measures <em>sensations</em>, not just pressures. Each metric below models one sensation, has its own unit and
          a well-defined reference point (the sound that is worth “1 unit”). The charts in this section were computed by PySQA with synthetic sounds:
          the amber circle marks the reference point, and the curve passes through it. This is the first sanity test of any implementation.
        </P>
        <P>
          The computations use the open-source library MoSQITo <Cite ids={['mosqito', 'eomys', 'sanmillan2021']} />, which provides the metrics of ISO 532-1,
          DIN 45692, Daniel and Weber, and also those of ECMA-418-2 (Sottek model). For the ECMA-418-2 family PySQA preferably uses the Sottek Hearing
          Model by Lotinga <Cite ids={['lotinga']} />, and falls back to MoSQITo when it is not available. NumPy and SciPy do the rest <Cite ids={['harris2020', 'virtanen2020']} />. Several metrics also show
          a <strong>critical-band distribution</strong>. The scale is the Bark scale:
        </P>
        <Figure n={10} title="Bark scale and critical bandwidth as a function of frequency."
          source="PySQA (own computation), with the expressions of Traunmüller (1990) and of Zwicker and Terhardt (1980)."
          note="Below 500 Hz the critical band is about 100 Hz; above, it grows in proportion to frequency. 24 bands cover the whole range of hearing.">
          <BarkDemo />
        </Figure>
        <P>
          The Bark is the unit of the critical-band scale <Cite ids={['zwicker1961', 'traunmuller1990', 'zwicker1980']} />: frequency ranges
          within which the ear sums energy. The loudness, sharpness, roughness and fluctuation strength models work
          band by band and then combine the result.
        </P>

        <Section id="m-loudness-iso" title="Loudness – ISO 532-1 (Zwicker)" level={3}>
          <P>
            <strong>What it is:</strong> the sensation of “volume”. Unit: <strong>sone</strong>. 1 sone is the loudness of a 1 kHz tone at 40 dB SPL;
            doubling the loudness (2 sone) corresponds to approximately +10 dB.
          </P>
          <Figure n={11} title="Loudness (ISO 532-1) of a 1 kHz tone as a function of level."
            note="The vertical axis is logarithmic: the straight line shows that loudness doubles every 10 dB (1 sone point at 40 dB).">
            <LoudnessChart />
          </Figure>
          <P>
            <strong>How PySQA computes it:</strong> by the Zwicker method of ISO 532-1 <Cite ids={['iso532', 'fastl2007']} />: the signal is decomposed into
            bands, the level of each one is converted into excitation and then into <em>specific loudness</em> (sone per Bark, in 240 steps of 0.1 Bark);
            the integral of this curve is the overall loudness. PySQA shows <strong>both</strong> results of the standard: the
            <strong>stationary N</strong> loudness (the stationary method applied to the whole segment, as if the sound were constant) and the <em>N(t)</em> curve
            of the time-varying method (with the signal converted to 48 kHz), from which <strong>N5</strong> (the value exceeded in 5 % of the time) and <strong>Nmax</strong> come.
          </P>
          <P>
            <strong>Which number to use.</strong> ISO 532-1 <Cite ids={['iso532']} /> recommends <strong>N5</strong> as the single number of a sound that varies in time
            (a run-up, a door slam, an intermittent noise); the stationary N only describes constant sounds well and, for a sound that is silent part of the time,
            underestimates what is heard in the loud parts. The <K>Method</K> switch beside the value picks the headline number: <em>time-varying (N5)</em> (default)
            or <em>stationary</em>; the other two stay on the line beside it. The chosen method is saved in the analysis configuration. For a constant sound N and N5 coincide
            (a difference larger than 5 % tells you that the sound varies).
          </P>
          <P>
            <strong>Silence at the ends.</strong> As in ISO 532-1 Annex B, N5, Nmax and the other statistics leave out the digital silence
            (samples 100 dB below the peak) at the start and the end of the file: a file with 100 ms of silence before and 500 ms after has the same N5 as the sound alone.
            The curve over time stays whole. A background noise is not silence, and a sound shorter than 1 s (a click, a pulse) keeps the whole file,
            as the standard's workbooks do for their tone pulses.
          </P>
          <P><strong>Interpretation:</strong> for sounds with strong temporal variation, use N5 and the curve over time and, if
            necessary, select the segment of interest.</P>
        </Section>

        <Section id="m-loudness-ecma" title="Loudness – ECMA-418-2 (Sottek)" level={3}>
          <P>
            Computes the same sensation with the Sottek Hearing Model <Cite ids={['ecma418', 'sottek2016']} />, standardized in ECMA-418-2. The result
            is given in sone<sub>HMS</sub> and the frequency scale is the <strong>Bark<sub>HMS</sub></strong>. The global value is the time power average. PySQA
            preferably uses the implementation by Lotinga <Cite ids={['lotinga']} /> (ECMA-418-2:2025); if it is not available, it falls back to the
            MoSQITo implementation <Cite ids={['eomys']} />, which also includes the model.
          </P>
          <P>
            The loudness comes from the same tonal and noise components as the tonality, which PySQA computes with a reorganised version of Lotinga's code{' '}
            <Cite ids={['lotinga']} />: the same result (global value identical to 1e-11), with about a fifth of the memory and half the time. On an ordinary
            computer it takes about 1.3 s for each second of audio. On the hosted site, which has a single CPU, it takes about 2.2 s per second and the server
            accepts segments of up to about 22 s; see the table in “Limits and good practices”.
          </P>
          <Callout kind="info">
            The ISO 532-1 and ECMA-418-2 values are <em>not interchangeable</em>: they are different models. Always compare within the same method.
          </Callout>
        </Section>

        <Section id="m-sharpness" title="Sharpness – DIN 45692" level={3}>
          <P>
            <strong>What it is:</strong> how “sharp” or “shrill” the sound is, related to the weight of the high frequencies. Unit: <strong>acum</strong>.
            1 acum is the sharpness of a one-critical-band noise centered at 1 kHz at 60 dB.
          </P>
          <Figure n={12} title="Sharpness (DIN 45692) of a one-critical-band-wide noise, at 60 dB, as a function of center frequency."
            note="The curve rises slowly up to about 15 Bark and shoots up in the highest bands, where the weighting grows exponentially.">
            <SharpnessChart />
          </Figure>
          <Eq n={3} where={<>N′(z) is the specific loudness (ISO 532-1); z, the band in Bark; g(z), the weighting (equal to 1 up to 15.8 Bark and growing exponentially above); N, the total loudness. The constant 0.11 is the normalization that makes the reference noise worth 1 acum.</>}>
            S = 0.11 · ∫ N′(z) · g(z) · z dz / N
          </Eq>
          <P>
            <strong>How PySQA computes it:</strong> the global value comes from MoSQITo, following DIN 45692 <Cite ids={['din45692', 'bismarck1974']} />, from the ISO 532-1 specific
            loudness in the chosen field (free or diffuse). The per-Bark curve shown is the contribution of each band to the sum.
          </P>
        </Section>

        <Section id="m-sharpness-variants" title="Sharpness – Aures, von Bismarck and Fastl" level={3}>
          <P>
            <strong>What they are:</strong> the same quantity as the DIN 45692 sharpness (unit <strong>acum</strong>, same ISO 532-1 specific loudness), with another
            weighting g(z) of the high bands. The weighting of <strong>Aures</strong> also depends on the total loudness (the louder the sound, the more the high bands
            count); those of <strong>von Bismarck</strong> <Cite ids={['bismarck1974']} /> and <strong>Fastl</strong> <Cite ids={['fastl2007']} /> do not, like DIN. The four are
            anchored to 1 acum for the same reference noise (in PySQA&apos;s checks: 1.00 for DIN and Bismarck, 0.99 for Fastl and 0.94 for Aures), but for ordinary sounds
            they give <strong>different numbers</strong>, sometimes by tens of percent. Use the one your reference or listening test used and compare only within it.
          </P>
          <P>
            <strong>How PySQA computes it:</strong> with MoSQITo, from the specific loudness in the chosen field (free or diffuse), exactly as for DIN. The per-Bark curve is the
            contribution of each band; the area under it is the global value. They are in the <K>Sharpness</K> group of the Metrics tab and in the batch.
          </P>
        </Section>

        <Section id="m-roughness" title="Roughness – Daniel and Weber and ECMA-418-2" level={3}>
          <P>
            <strong>What it is:</strong> the sensation of “harshness” of rapidly modulated sounds (between about 20 and 300 Hz): engines, bearings,
            hoarse voices. Unit: <strong>asper</strong>. 1 asper is the roughness of a 1 kHz tone at 60 dB with 100 % amplitude modulation at 70 Hz.
          </P>
          <Figure n={13} title="Roughness (Daniel and Weber) of a 1 kHz tone at 60 dB with 100 % modulation, as a function of modulation frequency."
            note="The maximum is near 70 Hz (1 asper), where the ear is most sensitive to this “harshness”.">
            <RoughnessChart />
          </Figure>
          <UL>
            <li>
              <strong>Daniel and Weber</strong> <Cite ids={['daniel1997']} />: classic model, with 47 bands of 0.5 Bark and analysis of the modulation
              depth in each one. The global value used is the <strong>90th percentile</strong> of the roughness over time (value exceeded 10 % of the time),
              which is not diluted by pauses. The per-band curve is the mean of the instants above the median.
            </li>
            <li>
              <strong>ECMA-418-2</strong> <Cite ids={['ecma418', 'eomys']} />: model based on the same Sottek Hearing Model, available in MoSQITo and in Lotinga's package; the
              global value is the 90th percentile of the curve over time (asper<sub>HMS</sub>).
            </li>
          </UL>
          <P>
            Both are slow. On the hosted site Daniel and Weber takes about 2.4 s per second of audio and ECMA-418-2 about 2.1 s, and the server accepts
            segments of up to about 30 s and 10 s, respectively. Selecting the segment of interest solves it (see “Limits and good practices”).
          </P>
        </Section>

        <Section id="m-fluctuation" title="Fluctuation strength – ECMA-418-2" level={3}>
          <P>
            <strong>What it is:</strong> the sensation of slow “beating” of the volume (up to about 20 Hz), like a siren or an engine running unevenly.
            Unit: <strong>vacil</strong>. 1 vacil is that of a 1 kHz tone at 60 dB with 100 % modulation at 4 Hz; the maximum occurs near 4 Hz
            <Cite ids={['fastl2007']} />. PySQA uses the standardized version, clause 9 of ECMA-418-2 (2025 edition), on top of the same Sottek hearing
            model as loudness, roughness and tonality <Cite ids={['ecma418']} />.
          </P>
          <Figure n={14} title="Fluctuation strength (ECMA-418-2) of a 1 kHz tone at 60 dB with 100 % modulation, as a function of modulation frequency."
            note="The curve peaks at 4 Hz, as predicted by the literature, and falls on both sides.">
            <FluctuationChart />
          </Figure>
          <P>
            The signal goes through the outer and middle ear and is split into 53 auditory bands (0.5 to 26.5 Bark HMS); in each one the envelope
            spectrum is fitted by least squares with pairs of spectral lines, and the most prominent modulation (with its harmonics) gives the
            specific fluctuation strength, every 20 ms. The single value is the <strong>90th percentile</strong> of the curve over time, leaving out the first
            0.7 s, and the analysis needs <strong>at least 1 s of signal</strong> (a shorter file or segment gives a message instead of a value). For files of 1 to 2 s the value
            tends to fall below the true one, because the discarded start weighs a lot: prefer 4 s or more. A <strong>calibrated</strong> file (in pascals) is needed for the absolute value,
            and the <K>Field Type</K> applies to it.
          </P>
          <Callout kind="info" title="Origin of the code and validation">
            It is a NumPy version of the <em>ecma418-torch</em> package (A. A. Grathwohl, MIT licence), which reproduces the standard's reference code.
            Against that package's test files the relative difference is at most 2 × 10<sup>-4</sup>, and the calibration tone gives 0.994 vacil.
            By default PySQA uses the parameters of the standard authors' reference code, which differ from the printed text by tenths of a percent.
            On the site's server it needs about 10 MB of memory per second of audio and takes about 2 s per second of audio (about 30 s fit on the site): much slower than the in-house model it replaced.
          </Callout>
          <Callout kind="warn" title="Why the in-house model was removed (version 0.3.0)">
            Up to version 0.2 PySQA also had an in-house model, inspired by Fastl and Zwicker. An evaluation against ECMA-418-2 showed that it agrees
            with the standard only near the point where it was calibrated (1 kHz tone, 60 dB, 100 % modulation, 1 to 8 Hz). Away from it, it was <strong>independent of level</strong>
            (0.991 vacil from 40 to 80 dB, while ECMA goes from 0.61 to 1.63, as Fastl and Zwicker describe); it gave values <strong>4 to 30 times larger</strong> for noise, FM and clicks
            (AM white noise: 10.9 against 1.28; click train: 11.0 against 0.86); and it gave 0.5 to 2.1 vacil for stationary noise, which should be about zero.
            Over 36 cases the correlation with ECMA was only 0.41 (Pearson) and 0.68 (Spearman). ECMA-418-2 is therefore now the only fluctuation strength in PySQA,
            including in the Zwicker and Fastl annoyance of the Batch. Old results change; saved setups and user models that named the old metric
            use ECMA-418-2 when they are loaded.
          </Callout>
        </Section>

        <Section id="m-tonality" title="Tonality – ECMA-418-2" level={3}>
          <P>
            <strong>What it is:</strong> how much the sound contains audible tonal components (a hum, a whistle) amid the noise. Unit:
            <strong> tu<sub>HMS</sub></strong>; 1 tu corresponds, approximately, to a 1 kHz tone at 40 dB SPL.
          </P>
          <Figure n={15} title="Tonality (ECMA-418-2) of a 1 kHz pure tone and of a broadband noise, as a function of level."
            note="The tone has high tonality that grows with level; the noise stays close to zero.">
            <TonalityChart />
          </Figure>
          <P>
            <strong>How PySQA computes it:</strong> through the implementation of the Sottek Hearing Model <Cite ids={['ecma418', 'lotinga']} />, which separates, in each
            critical band, the tonal part from the noise part. PySQA uses a reorganised version of that code, which gives the same result (difference
            below 1e-6) with about a sixth of the memory and a third of the time. It is still one of the heaviest metrics: on an ordinary computer it takes
            about 1 s for each second of audio. On the hosted site, which has a single CPU, it takes about 2.5 s per second (plus 1.5 s fixed) and the
            server accepts segments of up to about 23 s for this metric. It uses about 55 MB of memory per second of audio. For long files, select a segment.
          </P>
          <P>
            In the Metrics tab (and in the batch bar) the <strong>Tonality precision</strong> selector chooses between <strong>Exact</strong>, the default,
            and <strong>Fast</strong>. Fast uses a shorter transform in the lag window and interpolates the peak: it takes 55% to 65% of the time of Exact (about
            1.5 s per second of audio on the site), with the
            overall value within 0.2% of the exact one and the tonal frequency within about 1 Hz. The two results are kept apart, and the choice also
            applies to the export.
          </P>
        </Section>

        <Section id="m-tonality-aures" title="Tonality – Aures (1985)" level={3}>
          <P>
            <strong>What it is:</strong> Aures tonality <Cite ids={['aures1985']} />, the classic model of how tone-like a sound is, older than the ECMA-418-2 one and used by the annoyance models
            of More and of Di et al. (see Batch). Unit: <strong>t.u.</strong>; a pure 1 kHz tone at <strong>60 dB</strong> is 1 t.u. (ECMA-418-2 uses another reference, 1 kHz at 40 dB:
            the two numbers do not compare).
          </P>
          <P>
            <em>K = C · w<sub>T</sub><sup>0.29</sup> · w<sub>Gr</sub><sup>0.79</sup></em>, with <em>w<sub>T</sub> = √Σ(w₁′·w₂′·w₃′)²</em> summed over the tonal components and
            <em> w<sub>Gr</sub> = 1 − N<sub>noise</sub>/N</em>.
          </P>
          <UL>
            <li>The signal is cut into 250 ms frames (Hann window, 50 % overlap, 4 Hz resolution). In each frame the tonal components are found by Terhardt's criterion <Cite ids={['terhardt1982']} /> (a peak 7 dB above the lines 25 and 37.5 Hz away on each side, from 20 Hz to 5 kHz) and the regions narrower than a critical band whose neighbouring bands are 7 dB lower, as Aures asks (geometry of Hastings, 2004).</li>
            <li>w₁ weights the bandwidth of each component (a pure tone has w₁ = 1), w₂ its frequency (largest near 700 Hz) and w₃ its level excess over the masking by the noise, the other tones and the threshold of hearing (Terhardt).</li>
            <li>w<sub>Gr</sub> compares the ISO 532-1 stationary loudness of the frame with and without its tonal components: a noise without tones gives w<sub>Gr</sub> ≈ 0, so K ≈ 0. The <K>Field Type</K> applies to that loudness.</li>
            <li>The <strong>global value</strong> is the mean of K(t); the card also gives K5, K10, K50 and the maximum. The bar chart shows the components of the most tonal frame and the level excess of each.</li>
          </UL>
          <P>
            The code is a NumPy port of <code>Tonality_Aures1985.m</code> of SQAT <Cite ids={['sqat']} /> (GPL-3.0, compatible with the PySQA licence; the file header says what changed).
            The constant C = 1.1055 comes from SQAT and gives 1.000 t.u. for the reference tone (Documentation &gt; Validation). It needs at least 0.5 s and takes about 0.2 s per second of audio.
          </P>
        </Section>

        <Section id="m-audibility" title="Tonal audibility – ISO/TS 20065" level={3}>
          <P>
            <strong>What it is:</strong> the engineering method of ISO/TS 20065 <Cite ids={['iso20065']} /> (from DIN 45681) to say how far a tone stands out of the noise that masks it, in dB.
            ΔL &gt; 0 means the tone is audible. It underlies the tonal penalties of environmental noise standards.
          </P>
          <UL>
            <li>Narrow-band spectra with a Hann window and a line spacing of 2.93 Hz (the standard asks for 1.9 to 4 Hz), averaged over 3 s blocks.</li>
            <li>Critical band around the tone: <em>Δf<sub>c</sub> = 25 + 75·(1 + 1.4·(f<sub>T</sub>/1000)²)<sup>0.69</sup></em> Hz, placed geometrically.</li>
            <li>Masking noise level L<sub>S</sub>: energy mean of the lines of the critical band, repeated without the lines more than 6 dB above the mean until it changes by less than 0.005 dB; critical band level <em>L<sub>G</sub> = L<sub>S</sub> + 10·lg(Δf<sub>c</sub>/Δf)</em>.</li>
            <li>A line 6 dB above L<sub>S</sub> is a tone; its neighbours belong to it while they are within 10 dB of its maximum and more than 6 dB above L<sub>S</sub>. Tones in the same critical band add up in L<sub>T</sub>.</li>
            <li><em>ΔL = L<sub>T</sub> − L<sub>G</sub> − a<sub>v</sub></em>, with the masking index <em>a<sub>v</sub> = −2 − lg(1 + (f<sub>T</sub>/502)<sup>2.5</sup>)</em> dB. Each spectrum gives its decisive audibility (the largest); the <strong>global value</strong> is their energy mean.</li>
          </UL>
          <Callout kind="warn" title="What is not implemented yet">
            The distinctness criterion of the tone (edge steepness and limiting bandwidth Δf<sub>R</sub>) and the uncertainty of clause 6 are not applied; the result says how many spectra went into the mean
            (the standard asks for about 12 for ±1.5 dB) and how many had a tone. A spectrum without a tone does not enter the mean. The formula of a<sub>v</sub> is the one of DIN 45681 and ISO 1996-2; it was not checked
            in the full text of ISO/TS 20065, so the validation cases are marked as source not checked. Tones below 50 Hz are not searched for (the standard did not validate them).
          </Callout>
        </Section>

        <Section id="m-tnr-pr" title="Tone-to-noise ratio and prominence ratio – ECMA-74" level={3}>
          <P>
            <strong>What they are:</strong> two classic ways of saying how much a tone stands out. The <strong>TNR</strong> compares the level of the tone with the noise in its
            own critical band; the <strong>PR</strong> compares the critical band that holds the tone with the two neighbouring bands. Both are in <strong>dB</strong> and
            follow Annex D of ECMA-74. A tone counts as <em>prominent</em> when its value passes a limit that depends on its frequency, set in the standard.
          </P>
          <P>
            <strong>How to read the plot:</strong> one vertical line for each prominent tone, at its frequency, with its value; the tones found but not prominent appear as grey dots.
            The <strong>global</strong> value is the largest TNR/PR among the tones found, prominent or not, and the card shows that tone’s frequency, so a tone just under the criterion stays visible (the global used to be 0 when no tone was prominent). With no tone it shows “—”. The <strong>sum of the prominent</strong> tones (10·log₁₀ of the sum of 10<sup>x/10</sup>, MoSQITo’s global) is shown beside it, and the dashed line on the plot is the ECMA-74 criterion: a tone above it is prominent. The calculation uses the spectrum of the whole segment, so it suits <em>steady</em> sounds: for a sound that changes use a short segment or the
            tonality of ECMA-418-2. They are ratios, so they do not need calibration, and they do not depend on the field type. They take about a second for 30 s of audio.
          </P>
          <P>
            <strong>How PySQA computes them:</strong> with MoSQITo's method <Cite ids={['eomys']} /> (tone search, bands of Annex D), in a copy with two corrections
            (<code>psychoacoustics/ecma74_tonal.py</code>). Compared with tones in white noise, whose TNR and PR follow straight from the definition, MoSQITo 1.2.1 was wrong in two cases:
          </P>
          <ul className="list-disc pl-6 space-y-1 text-sm">
            <li><strong>TNR:</strong> when another candidate peak lay far from the tone, it took the tone from a single line of the spectrum. The rest of the tone's energy became noise, and a
              500 Hz tone with a TNR of 19.3 dB came out at 2.8 dB. The tone is now always the sum of the lines of its peak.</li>
            <li><strong>TNR and PR:</strong> the bands were summed over the spectrum cut at 89.1 Hz (the limit of the tone search). For low tones the lower band lost part of its noise or was
              empty: the PR of a 125 Hz tone came out about 3 dB high. The bands now use the whole spectrum.</li>
          </ul>
          <P>
            With this, TNR and PR are within 0.5 dB of the definition from 125 Hz to 3 kHz (Documentation &gt; Validation). The edges of the PR's neighbouring bands come from the equations
            MoSQITo cites and have not been checked in the text of ECMA-74 yet; for broadband noise they move the PR by a few tenths of a dB.
          </P>
        </Section>

        <Section id="m-sii" title="Speech Intelligibility Index – ANSI S3.5" level={3}>
          <P>
            <strong>What it is:</strong> a number from 0 to 1 that says what fraction of the information of speech is still audible above the recording taken as
            <em> background noise</em>. The speech is the standard spectrum of ANSI S3.5 <Cite ids={['ansi_s35']} /> for a <em>normal</em> vocal effort, and the calculation is done in 18 one-third octave bands (160 Hz to 8 kHz, Table 3 of the standard), each one
            weighted by its importance for understanding speech. As a rule of thumb, above about 0.75 the intelligibility is good and below about 0.45 it is poor.
          </P>
          <P>
            <strong>What it needs:</strong> the file must be <strong>calibrated</strong> (microphone sensitivity in the left column), because the noise level in dB SPL is compared with the
            level of the speech; without calibration the result has no meaning, so the calculation is refused and the message asks for the calibration. The sample rate must be at least 16 kHz. The plot shows the contribution of each of the 18 bands
            and the field type does not apply. It is quick (below one second for 30 s of audio). The listener is taken to have normal hearing (threshold 0 dB HL).
          </P>
          <P>
            <strong>How PySQA computes it:</strong> the noise spectrum level of each band (dB per Hz, what the standard calls the <em>equivalent noise spectrum level</em>) is the mean power
            spectral density in the band (Welch, Hann window, 1 s segments). From there, the procedure of clause 4: self-speech masking, upward spread of masking, internal noise,
            level distortion factor and audibility. The result matches the two test cases of the ASA working group's reference program (SII 0.445 and 0.438) <Cite ids={['googlesii']} />.
          </P>
          <Callout kind="info" title="Changed after version 0.6.0">
            Up to 0.6.0 the SII came from MoSQITo, which compares the noise <em>band</em> level with the speech spectrum in dB <em>per Hz</em>: the noise counted 16 to 30 dB too much and the
            SII came out far too low (white noise of 20 dB/Hz gave 0.04 instead of 0.50). SII results computed before that should be redone.
          </Callout>
        </Section>

        <Section id="m-levels" title="Time-weighted levels – IEC 61672-1 (LAF and LAS)" level={3}>
          <P>
            <strong>What it is:</strong> what a sound level meter shows. The signal is A-weighted and goes through the <strong>exponential time weighting</strong> of the standard <Cite ids={['iec61672']} />:
            the mean square of the pressure with a memory that fades with time constant τ = <strong>125 ms (F, Fast)</strong> or <strong>1 s (S, Slow)</strong>,
          </P>
          <P><em>p²<sub>τ</sub>(t) = (1/τ) ∫ p²<sub>A</sub>(ξ) e<sup>−(t−ξ)/τ</sup> dξ,   L<sub>AF</sub>(t) = 10·log₁₀(p²<sub>τ</sub>(t) / p₀²)</em></P>
          <P>
            <strong>How to read it:</strong> the time view has the curve LAF(t) or LAS(t) (read every 10 ms, like the meter's display) and, as dotted steps, the <strong>LAeq per interval</strong>
            (1 s, or 0.125 s for sounds shorter than 5 s). The other view is the <strong>statistical distribution</strong>: the level exceeded in N % of the time, from L1 to L99, the classic chart of environmental noise.
            The result card shows <strong>LAeq</strong> (the energy mean, the same with F and S), LAFmax and LAFmin, L10, L50, L90, <strong>LCpeak</strong>, the sound exposure level
            <strong> LAE (SEL)</strong> = LAeq + 10·log₁₀(T/1 s) and LCeq. LN is a percentile of the curve: L10 is the level exceeded 10 % of the time (the peaks), L90 the background.
          </P>
          <UL>
            <li>The meter starts as if it had been running before the recording (its initial state is the mean square of the first τ): the curve, the minimum and the LN use the whole file, and a stationary sound reads its level at any length. The maximum comes from the meter switched on with the sound (from zero), so an event at the start is not counted twice.</li>
            <li>In digital silence the time-weighted level decays without end (34.7 dB/s with F); the curve, the minimum and the LN stop at −20 dB, far below the hearing threshold and the self-noise of any microphone.</li>
            <li>The arithmetic mean of dB values has no physical meaning, so the statistics table of this metric does not show it: the mean is LAeq.</li>
            <li>The frequency weighting is applied with zero phase (the exact response of the standard); on a very impulsive sound the peak can differ slightly from that of a causal meter.</li>
            <li>Without a calibration the levels are in <strong>dBFS</strong>: a full-scale sine has an LAeq of 0 dBFS (at 1 kHz), and the peaks (LCpeak, LZpeak) are relative to the largest possible sample. With a calibration they are in dB re 20 µPa again. In Batch, the column shows LAeq, L5, L10 or the maximum of the curve.</li>
          </UL>
          <P>
            To see the time weighting at work, open the <strong>4 kHz bursts</strong> of the library of reference sounds (Documentation &gt; Validation): with F, a 100 ms burst reaches 2.6 dB
            below the level of the steady tone; with S, about 10 dB below. The tone-burst response and the decay rates (34.7 dB/s with F and 4.3 dB/s with S) are on the Validation page.
          </P>
        </Section>

        <Section id="m-modulation" title="Modulation spectrum per critical band" level={3}>
          <P>
            <strong>What it is:</strong> how much the envelope of each critical band fluctuates, against the modulation frequency. It is the diagnosis behind <strong>roughness</strong>
            (modulations near 70 Hz) and <strong>fluctuation strength</strong> (near 4 Hz): it shows <em>which band</em> is modulated, <em>at what rate</em> and <em>how deeply</em>
            <Cite ids={['fastl2007', 'dau1997']} />. It is an analysis, not a standardized metric.
          </P>
          <UL>
            <li>Each of Zwicker's 24 critical bands <Cite ids={['zwicker1961']} /> is isolated by <strong>complex demodulation</strong>: the signal is multiplied by e<sup>−j2πf<sub>c</sub>t</sup> and low-passed (4th order, cut-off at half the critical bandwidth), which is a band-pass filter one critical band wide centred at f<sub>c</sub>. The magnitude of the result is the Hilbert envelope of the band.</li>
            <li>The envelope is resampled to 1 kHz and its amplitude spectrum is taken with a flat-top window over 4 s blocks (50 % overlap) and divided by the mean of the envelope. For an amplitude-modulated band, A·(1 + m·cos 2πf<sub>m</sub>t), the value at f<sub>m</sub> is the <strong>modulation depth m</strong> (0 to 1 for AM; it can exceed 1 for very irregular envelopes).</li>
            <li>The <strong>map</strong> shows m per band (vertical axis, in Bark) and per modulation frequency (horizontal axis, 0.5 to 300 Hz, logarithmic). Bands more than 40 dB below the strongest are left blank: their envelope is only noise.</li>
            <li>The <strong>global value</strong> is the peak of the modulation depth of the whole signal, the mean of the bands weighted by their power, with the frequency of the peak. The card also gives the most modulated band and its m. A band at the skirt of a strong tone sees the carrier and one side band unequally and reads a deeper modulation than the signal has; the weighted mean is not fooled by it, the peak of a single band can be.</li>
            <li>The filter is one critical band wide, like the ear's: a modulation faster than about half the bandwidth (above some 50 Hz under 500 Hz) has its side bands attenuated and reads lower. A random noise has a modulation spectrum of its own (its envelope fluctuates): about 0.2 per band for white noise, the floor against which a modulation stands out.</li>
          </UL>
          <P>
            It needs at least 1 s of audio; under 8 s, the resolution in f<sub>m</sub> is that of the whole stretch. It depends on neither the calibration nor the field type. With files compared, the chart shows
            each file's whole-signal curve (and the Δ mode); with one file, the map. The 1 asper and 1 vacil sounds of the library of reference sounds are good first examples.
          </P>
        </Section>

        <Section id="m-binaural" title="Binaural loudness and roughness – ECMA-418-2" level={3}>
          <P>
            For a binaural recording (artificial head), ECMA-418-2 <Cite ids={['ecma418']} /> computes each ear and combines the two <em>band by band and instant by instant</em>:
            <em> X′<sub>B</sub>(l, z) = √((X′<sub>L</sub>(l, z)² + X′<sub>R</sub>(l, z)²)/2)</em> (loudness: 8.1.5, Formula 118; roughness: 7.1.11, Formula 112), then integrates and averages as for one channel.
            Equal ears give the value of one ear; a silent ear gives 1/√2 of the other. The tonality of the standard has no binaural form.
          </P>
          <P>
            With ECMA-418-2 loudness or roughness selected and a file of two channels or more, the Metrics tab (and the Batch bar) shows <K>Binaural (L+R)</K>: channels 1 and 2 are
            the left and the right ear. The card gives the binaural value and that of each ear; the export says the calculation was binaural. It takes twice the time and memory, and the limits of the site count both ears.
          </P>
        </Section>

        <Section id="m-ipm" title="IPM – Impulsive Prominence Metric" level={3}>
          <P>
            <strong>What it is:</strong> a measure of how much <em>impulsive</em> sounds (clicks, bangs, compressor start-ups) stand out from the rest.
            PySQA uses the model by Silveira and colleagues, developed in the doctoral thesis of PySQA's author <Cite ids={['silveira2024tese', 'silveira2024', 'silveira2026']} />, which extends the Nordtest NT ACOU 112 method
            <Cite ids={['nordtest']} /> to critical bands.
          </P>
          <UL>
            <li>The signal goes to 48 kHz and through the <strong>53 auditory filters of ECMA-418-2</strong> (0.5 to 26.5 Bark<sub>HMS</sub>, half-Bark step); the envelope of each band is the magnitude of the complex output.</li>
            <li>The level history of each band uses 2.5 ms blocks. The <strong>stationary level</strong> is the median of the history in the 3 s around the peak, without the event itself (from 0.25 s before to 1 s after). <strong>LDI</strong> is the peak minus that stationary level, and the <strong>onset rate</strong> (OR, in dB/s) comes from the 10 to 90 % rise time, counted from the stationary level.</li>
            <li>In each band the six highest peaks above the local level are candidates, and the one with the highest prominence is kept. A candidate is an <strong>event</strong> only if it passes these criteria: (1) it is at least 6 robust deviations (of the stationary part itself) and 3 dB above the stationary level; (2) it <strong>decays</strong>: within 1 s the level falls by at least 30 % of LDI (and 3 dB), otherwise it is a step (a machine switching on, a tone starting) and not an impulse; (3) it <strong>starts from the stationary level</strong>: in the 0.5 s before the peak the level was back near it, otherwise it is a bump on the shoulder of another sound; (4) <strong>the bands agree</strong>: the peaks of the bands with an event lie within 0.15 s of their median, and a band that peaked at another time is dropped.</li>
            <li>Steady noise, hum, a continuous tone and steps give no event, whatever the length. Each event also gets a <strong>reliable</strong> mark: stationary part found around it, decay checked (the record does not end right after the peak) and at least 10 deviations above the stationary level.</li>
            <li>The prominence is <em>P = 3·log₁₀(OR) + 2·log₁₀(LDI) − 6</em>, as in NT ACOU 112 and the tables of the thesis; a band without event has P = 0.</li>
            <li>A psychoacoustic weighting curve, derived from perception thresholds (Table 24 of the thesis), is added to each band. <strong>MPI &gt; 5 dB in some band</strong> marks the signal as impulsive.</li>
            <li>The <strong>global value</strong> adds up, as amplitudes, only the bands that have an event and an MPI above 0: 20·log₁₀(Σ 10<sup>MPI/20</sup>), in dB; with no event it is 0. It grows with the prominence and with how much of the spectrum the impulse takes (one band with MPI of 8 dB gives 8 dB; all 53 bands give about 41 dB). It is a PySQA proposal: the thesis gives no formula for its own global value (16.6 to 77.9 dB), so the scale is not that of Table 41. The amplitude sum reproduces the 32.5 dB the thesis prints for Fig. 68.</li>
          </UL>
          <P>The chart shows the IPM per band (in Bark<sub>HMS</sub>) and a dashed line at the <strong>impulsiveness threshold of 5 dB</strong>. It needs at least 0.5 s of audio and a sample rate of 16 kHz or more.
            The previous version (21 1/3-octave bands, without measuring the event onset) was replaced in October 2026 and stays in the code as <code>mpi_legacy.py</code>.</P>
          <Figure n={16} title="The IPM of a click that gets smaller, from 40 dB down to 0 dB above the background noise."
            note="Drag the control: with a large click every band has an event and the MPI goes above 5 dB; as it shrinks, the low bands drop out first (the click is white noise, and the high bands respond faster), then the MPI falls below the threshold, and at the end there is no event and the global value is 0.">
            <IpmEventDemo />
          </Figure>
          <Figure n={17} title="The IPM of a click of the same size (28 dB above the background noise) that gets longer, from 1 ms to 200 ms of rise."
            note="The shorter the event, the more impulsive: with a rise of up to 20 ms almost every band has an event and the MPI goes above 6 dB; at 40 and 80 ms the MPI falls close to the 5 dB threshold (5.9 and 5.2) and bands drop out; from 120 ms on it is below 5 dB (4.2 and, at 200 ms, 3.9): the sound grows too slowly to be impulsive. Below about 5 ms the MPI changes little (8.3 to 8.0), because the auditory filter of the low bands already smooths the rise.">
            <IpmDurationDemo />
          </Figure>
        </Section>
      </Section>

      {/* ── 8 ── */}
      <Section id="campo" title="Free field or diffuse field">
        <P>
          A microphone measures the pressure at a point; the ear, however, receives sound differently depending on the environment. In a <strong>free field</strong>,
          the sound comes from one direction (anechoic room, open air); in a <strong>diffuse field</strong>, it arrives equally from all directions (reverberant room).
          The models correct the response of the ear according to this choice. In the Metrics tab, <K>Field Type</K> appears beside the metrics that use it: ISO 532-1 loudness,
          sharpness (DIN, Aures, Bismarck and Fastl), ECMA-418-2 loudness, ECMA-418-2 roughness, ECMA-418-2 fluctuation strength, ECMA-418-2 tonality and Aures tonality (in the loudness of w<sub>Gr</sub>). The other metrics (D&amp;W roughness, IPM, TNR, PR, SII, ISO/TS 20065 tonal audibility, LAF/LAS levels and modulation spectrum)
          do not depend on the field. The default is free field.
        </P>
      </Section>

      {/* ── 9 ── */}
      <Section id="lote" title="Batch analysis and annoyance">
        <AccountNote />
        <AccountItemsNote />
        <P>
          <K>Batch</K> computes several metrics on several files and gathers everything in a table. It is a page of its own (the <K>Batch</K> item of the menu, or the <K>Batch</K>
          button of Post-Processing) that shares the files, the calibrations and the sections with Post-Processing; the last result is kept while you
          visit other pages. Tick the files in the left column, choose the columns
          and click <K>Compute</K>. The <K>Columns</K> row shows only what will become a column of the table (metrics in green, annoyance indices and your own
          models in amber), each with a × to remove it. <K>Add column</K> opens a panel with the metrics by group (loudness, sharpness, roughness and
          fluctuation, sound level, tonality, other), each with its unit and a hint, the annoyance indices (with the metrics each one uses and those that
          will be calculated as well) and your models; there is a search (by name, standard or unit, accents not needed) and <strong>ready-made sets</strong>
          (classic psychoacoustics N, S, R, F; Zwicker–Fastl annoyance; tonality; sound level; ECMA-418-2), which add their columns to the ones already chosen.
          <K>Esc</K> or a click outside closes the panel; on a phone it fills the screen. The computation runs one file and one metric at a time, with a progress bar, a time estimate and a cancel button
          (what was already computed is kept). If a file has a selected segment, only that segment enters the computation. Calculations that the server refuses because of lack of
          memory appear in a list of warnings. The result can be exported as XLSX or turned into a report (button <K>Report</K>: the table with the pass/fail marks, the pass/fail summary, the ranking, the charts, the correlation, the regression on the jury, the formulas and the calculations that were skipped, see <a href="#exportacao">Export</a>).
        </P>
        <P>
          <strong>Statistic of each column.</strong> Under the name of every metric that varies in time there is a selector with <em>global</em> (the value of the metric for the whole segment),
          <em> N5</em> and <em>N10</em> (the values exceeded in 5 % and 10 % of the time) and <em>max</em> (the largest value of the curve). The default is the global value for every metric, except
          ISO 532-1 loudness, whose default is <strong>N5</strong>, which the standard recommends for time-varying sounds. The column name and the workbook say which statistic was used, and switching the selector
          does not need a new computation. The SIL annoyance column always uses the global values (stationary ISO 532-1 loudness, DIN sharpness, D&W roughness global, IPM global), because the thesis regression was fitted on those values (confirmed by the author), whatever statistic the columns show; the Zwicker and Fastl annoyance always uses N5.
        </P>
        <P>
          Optional columns combine metrics into a single <strong>annoyance</strong> number, and the necessary data are added automatically:
        </P>
        <Eq n={4} where={<>N in sone (ISO 532-1, the statistic of the loudness column: N5 by default), S in acum, R in asper (Daniel and Weber) and IPM in dB. It is a multiple linear regression, fitted to subjective annoyance judgments, developed in Silveira's thesis <Cite ids={['silveira2024tese']} />.</>}>
          Annoyance SIL = −25.95 + 10.24·N + 13.29·S + 7.75·R + 0.13·IPM
        </Eq>
        <Eq n={5} where={<>Psychoacoustic annoyance model of Zwicker and Fastl <Cite ids={['fastl2007']} />, with F in vacil: the ECMA-418-2 fluctuation strength (its global value, the 90th percentile), which needs at least 1 s of audio and is slower; for a shorter file or segment the ZWK annoyance cell is left empty, with a notice. N is N<sub>5</sub> (the ISO 532-1 loudness exceeded in 5 % of the time), as in the definition; the Batch takes it from the N(t) curve, whatever statistic the loudness column shows.</>}>
          <span>PA = N · [ 1 + √( w<sub>S</sub>² + w<sub>FR</sub>² ) ]</span><br />
          <span>w<sub>S</sub> = (S − 1.75) · 0.25 · log₁₀(N + 10), if S &gt; 1.75, otherwise 0</span><br />
          <span>w<sub>FR</sub> = 2.18 / N<sup>0.4</sup> · (0.4·F + 0.6·R)</span>
        </Eq>
        <Callout kind="info" title="Origin of the SIL model">
          The model comes from the thesis <Cite ids={['silveira2024tese']} text="(SILVEIRA, 2024)" />, in which the perception of annoyance of refrigerator noises was measured in tests
          with listeners and related to the Loudness, Sharpness, Roughness and MPI metrics (the IPM of this PySQA). The thesis presents a fit for impulsive signals
          (adjusted R² of 0.933) and another for stationary signals (adjusted R² of 0.890). The coefficients of equation (4) are the ones implemented in PySQA; to
          exactly reproduce one of the published fits, see Table 54 and Table 57 of the thesis. The model was calibrated with refrigerator sounds: outside that kind
          of source, treat it as a comparison index.
        </Callout>
        <P>
          Two more models extend the Zwicker and Fastl one with a <strong>tonality</strong> term K (Aures tonality), both with the values exceeded in 5 % of the time N<sub>5</sub>, R<sub>5</sub>, F<sub>5</sub> and K<sub>5</sub>
          (DIN sharpness enters with its global value, as it has no time curve here), with w<sub>S</sub> and w<sub>FR</sub> as above:
        </P>
        <UL>
          <li><strong>More (2010)</strong> <Cite ids={['more2010']} />: <em>PA = N<sub>5</sub>·[1 + √(γ₀ + γ₁·w<sub>S</sub>² + γ₂·w<sub>FR</sub>² + γ₃·w<sub>T</sub>²)]</em>, <em>w<sub>T</sub> = (1 − e<sup>−γ₄·N₅</sup>)·(1 − e<sup>−γ₅·K₅</sup>)</em>, with γ₀ = −0.16, γ₁ = 11.48, γ₂ = 0.84, γ₃ = 1.25, γ₄ = 0.29 and γ₅ = 5.49. When the term under the root is negative (a sound with almost no sharpness, roughness or tonality), the model is not defined and the Batch uses the Zwicker and Fastl one, as More did. Fitted on <strong>aircraft noise</strong> <Cite ids={['boucher2024']} />.</li>
          <li><strong>Di et al. (2016)</strong> <Cite ids={['di2016']} />: <em>PA = N<sub>5</sub>·[1 + √(w<sub>S</sub>² + w<sub>FR</sub>² + w<sub>T</sub>²)]</em>, <em>w<sub>T</sub> = 6.41·K<sub>5</sub>/N<sub>5</sub><sup>0.52</sup></em>. Fitted on <strong>transformer noise</strong> (tonal).</li>
        </UL>
        <Callout kind="warn" title="Domain of validity">
          Each annoyance model was fitted to listeners' judgements for one kind of sound (refrigerators for SIL, aircraft for More, transformers for Di). Outside that kind, use them to compare sounds with each other, not
          as an absolute annoyance value. The Batch screen repeats this warning under the table (and on each column name), and the XLSX carries it in the notes and on the Metadata sheet. The More and Di columns stay empty when a value is missing (fluctuation strength needs at least 1 s, Aures tonality 0.5 s).
        </Callout>
        <Section id="l-juri" title="Jury and regression" level={3}>
          <P>
            Below the charts, the <K>Jury and regression</K> panel brings the scores of a listening test in as a <K>Jury</K> column of the table. The source is a test of the
            {' '}<K>Listening test</K> page in this browser (only finished sessions count) or a CSV with the name of each sound and its score per line (<K>name;score</K>), from a
            test run elsewhere. The score may use a decimal comma with <K>;</K> or a tab (<K>sound;3,5</K>), or in quotes with a comma (<K>sound,"3,5"</K>);
            a line such as <K>sound,3,5</K> is ambiguous (3.5, or 3 and another column) and is left out with a notice naming the line, like every line without a number. Sounds are matched to the Batch files by name, ignoring extension, case and separators; <K>Check the matching</K> shows each pair and lets you fix it.
            In a paired comparison the score is <em>ln π</em> of the Bradley–Terry scale: it is the interval scale of the model, because
            {' '}<em>ln π<sub>i</sub> − ln π<sub>j</sub></em> is the logit of the probability of i being chosen over j (π, the scale the test page shows, is also available, and the
            listeners with ζ &lt; 0.5 can be left out). On the 0 to 10 scale the score is the mean over listeners; on the semantic differential, the mean of one adjective pair.
            The column enters the charts and the correlation like the others.
          </P>
          <P>
            Once the metrics that explain the jury are chosen, PySQA fits by least squares <em>y = b<sub>0</sub> + b<sub>1</sub>·x<sub>1</sub> + … + b<sub>k</sub>·x<sub>k</sub></em>
            {' '}<Cite ids={['montgomery2012']} />, with the files that have the score and all the metrics. For each term: coefficient, standard error, t, two-sided p and the 95 %
            Student interval with n − k − 1 degrees of freedom, the standardised coefficient <em>β = b·s<sub>x</sub>/s<sub>y</sub></em> and the variance inflation factor
            {' '}<em>VIF = 1/(1 − R<sub>j</sub>²)</em> (above 5 the panel warns that the metrics are confounded). For the model: R², adjusted R², the F test, the residual
            standard error s and leave-one-out cross-validation, without refitting, from the hat matrix: <em>PRESS = Σ [e<sub>i</sub>/(1 − h<sub>ii</sub>)]²</em>
            {' '}<Cite ids={['allen1974']} />, <em>Q² = 1 − PRESS/SST</em> and the leave-one-out RMSE. The chart shows the observed score against the predicted one, in the fit and
            leaving each sound out. The numbers are checked against statsmodels in <K>dev-tests/test_stats.js</K>.
          </P>
          <P>
            Each metric enters with the statistic its column shows (global, N5, N10 or maximum). <K>Save as a model</K> creates a user model with the intercept, the weights
            and those statistics: it becomes a Batch column, goes into the saved setup and can be applied to new sounds. The exported workbook gets a
            {' '}<K>Jury regression</K> sheet with the coefficients and the fit summary.
          </P>
          <Callout kind="warn" title="Few sounds, many metrics">
            With fewer than five sounds per metric the model tends to fit chance: R² stays high and Q² drops. Compare the two before trusting the equation. Like the SIL,
            fitted on refrigerators, the model holds for sounds like those of the test and within the range measured; a high correlation does not say which metric causes the annoyance.
          </Callout>
        </Section>
        <Section id="l-fluxo" title="Processing flow" level={3}>
          <P>
            The <K>Processing flow</K> tab of the Batch page applies the same <strong>chain of blocks</strong> to every ticked file and compares the results
            as <strong>curves</strong>, not only as numbers. The processing blocks are <K>Trim</K>, <K>Gain</K>, <K>Weighting</K> (exact IEC 61672-1 A or C),
            <K> Filter</K> (zero-phase Butterworth: high-pass, low-pass, band-pass, band-stop) and <K>Window</K> (Tukey with ramps, Hann, Hamming, Blackman); the
            analyses are <K>Spectrum (Welch)</K>, <K>1/3-octave spectrum</K>, <K>Envelope spectrum</K> (modulation depth in %: an AM with m = 0.9
            reads 90 % whatever its level; the lines below 1 Hz, next to DC, are left out; <K>Modulation up to</K> bounds the search, 500 Hz by default), <K>Order map</K> (order cuts × RPM) and any
            <K> Metric</K> of Post-Processing (global value, time curve and specific curve, for example N&apos;(z) against Bark).
          </P>
        <Figure n={18} title="An example flow: a common trunk and two branches. The dots show each file going through the chain."
          source={<>PySQA.</>}
          note="Sketch. An analysis gets the trunk and the processing blocks above it in its branch.">
          <FlowDiagram />
        </Figure>
          <P>
            The flow has a <strong>common trunk</strong> (blocks that apply to everything) and one or more <strong>branches</strong>. Inside a branch, each analysis gets the
            trunk and the processing blocks above it: for example, trunk <K>High-pass 10 Hz</K>; branch 1 <K>A-weighting</K> → <K>Order map</K>; branch 2
            <K> Loudness ZWK</K> (unweighted). Tap <K>+</K> between two blocks to insert one, and a block to set it up, move it or remove it. The analysed
            channel is each file&apos;s metric channel (Post-Processing &gt; Channels); for the order map with a tachometer, choose the <K>Tachometer channel</K> in
            <K> Batch files</K>: that channel does not go through the filters (only through the trim), so the RPM stays right after a weighting.
          </P>
          <P>
            <K>Run flow</K> calculates file by file, one analysis at a time (the time estimate is shown next to the button; <K>Cancel</K> stops at the next calculation and
            keeps what has finished). Nothing is written to the file list: the processed signals exist only during the calculation, and the same chain on the same file is
            processed once and reused by the next analyses. The progress shows a file × analysis grid; a red cell says why that calculation was not done (file too short
            for the metric, no tachometer, a server limit...).
          </P>
          <P>
            In <K>Results</K>, pick the curve: those of every file are overlaid, with the same letters and colours as the comparison of Post-Processing.
            <K> Δ vs A</K> draws the difference of each file from the reference file (A, or another one chosen beside the button), on its axis (linear
            interpolation; outside the common range, no value); with levels in dB the difference is in dB. Files can be hidden one by one, and <K>CSV</K> downloads
            the curve shown with one column per file and the chain in the header. The <strong>single values</strong> of each analysis (total level, peak, maximum of
            each order cut and its RPM; of a metric, the global value and the statistics with its own symbol: N5, S5, R5, LAF5, maximum) are listed in a table
            and, with <K>Values in the table</K> ticked, become columns of the <K>Metrics table</K>, where they can be sorted, correlated with the metrics,
            compared with limits and exported. The name you give a branch appears in the titles, the columns, the Excel file and the report.
          </P>
          <P>
            <strong>Run-ups.</strong> The <K>Order map</K> block also returns the <strong>maps of each file</strong>: order × RPM and RPM × frequency
            (Campbell, with the cut orders drawn as lines f = order × RPM / 60), in the <K>Maps per file</K> card, with one colour range for the whole batch
            (from the loudest level down to 80 dB below it); the report has one map per file. In the <K>Metric</K> block, <K>Also × RPM</K> groups the
            metric's curve over time by RPM steps (from the tachometer or the sound), energy mean for dB and plain mean for other units, and gives the RPM
            of the maximum: loudness, sharpness or tonality × RPM, as in Post-Processing.
          </P>
          <P>
            <strong>Long files.</strong> Before computing, the flow checks which metrics do not fit this server with the whole file (minus the chain's trims)
            and offers <K>Compute those on the first stretch that fits</K>: only those cells use the stretch from the start; the rest of the flow uses the
            whole file. Running PySQA locally removes the limit.
          </P>
          <P>
            <strong>Whole batch: statistics and limits.</strong> Two blocks work on every file at once and go in a branch after an analysis.
            <K>Batch statistics</K> draws, point by point, the mean (energy for dB levels, arithmetic for other units), the ± one standard deviation
            band (of the dB values) and the min/max envelope; with groups, one mean per group. <K>Limit / target</K> gives pass or fail per file
            against a mask (lines <code>x; upper; lower</code>, pasted or read from a CSV; with semicolons a decimal comma is accepted), against the
            batch reference or a group's ± a tolerance, or against a golden unit ± a tolerance; the margin is the smallest distance to the limit inside
            the chosen x range (negative: the limit was exceeded) and the worst point says where; the golden unit is found by the exact file name,
            and a limit can also be on a single value of the analysis (LAeq ≤ x, N5 ≤ y, order 2 maximum ≤ z). Against the mean, each file is
            compared with the reference of the <em>others</em>, so a bad part does not pull its own limit. The batch reference is the point-by-point
            <strong>median</strong> by default (or the arithmetic or energy mean, as chosen), with the values more than 3 MAD from the median left out: a
            few bad parts in the batch neither move the reference nor make a bad part pass or a good one fail. A file with a configuration warning is
            in neither the reference nor the batch statistics. The <K>Reference group</K> (e.g. <code>ok</code>) restricts the reference to that
            group's parts. The golden unit is not counted among its own limit's passes. Pass, margin and worst point become columns of the
            Batch table, the Excel file and the report, and a <K>Verdict</K> column joins every limit: failed if a limit failed, passed only when every
            limit checked the file and passed, otherwise <em>not evaluated</em>, with the reason. The verdict never passes by mistake: a file whose
            analysis gave a configuration warning (tachometer RPM out of range, analysed channel = tachometer) is not evaluated (or failed, if the limit
            says so), an absolute limit (mask or value in dB) on an uncalibrated file is not evaluated, a file not evaluated shows no margin nor worst
            point (the raw margin is only in the tip), the RPM taken from the sound is checked (a weak ridge, one stuck at an end of the range, jumps,
            or a strong line at half its frequency: a configuration warning), and the points of a curve outside the mask's x
            range are counted and reported (or fail, if the limit says so). The statistics, limits and exports use the curve at the resolution asked
            for: the chart shows the maximum of each bucket above 2000 points, so no peak disappears, and says so. Values computed on a shorter
            stretch than the file (first stretch that fits) carry a *. <K>Groups by name</K> (e.g. <code>base, var</code>) put each file in the first group whose text is in its
            name; the Group column of the values corrects it by hand. These blocks and the groups are computed in the browser from the curves that
            already arrived: changing them needs no new run. Files on another unit or calibration are left out of the statistics and are not checked
            against a reference on another scale.
          </P>
        <Figure n={19} title="Why the default reference is the median. Put bad parts in the batch and compare who passes and who fails with each reference."
          source={<>PySQA (computed on this page).</>}
          note="Illustrative N5 values; the reference of each part leaves that part out and is computed by the same function the Batch page uses. An × marks a bad part; orange = failed. With almost half of the batch bad even the median gives way: use a reference group or a golden unit then.">
          <RobustReferenceDemo />
        </Figure>
          <P>
            <strong>Parts that stand apart and incomplete ranges.</strong> Before any block the server measures the analysed channel (RMS and peak in
            dBFS, 0 dBFS = full-scale sine) and warns when samples are stuck at full scale (clipping). With 3 files or more (per group, when there
            are groups), a channel 30 dB or more under the batch median (a silent or unplugged microphone) and a highest or lowest tachometer RPM
            more than 20 % from the median (a run cut short, wrong pulses per revolution) become warnings: the file is left out of the reference
            and the statistics and is not evaluated. A limit passes a file only when its curve covers the limit's range (<K>Least coverage</K>, 95 %
            by default): a run-up that stopped half-way or an order cut full of holes is not evaluated, with the coverage measured (an exceedance on
            the measured part still fails). The batch reference needs a minimum of files (<K>Fewest files in the reference</K>, 5 by default), and
            the tolerance can be <K>k · robust σ of the batch</K>: k times 1.4826 × MAD of the other files at each point, never under the smallest
            tolerance. A single value can be limited relative to the batch median or the golden (e.g. N5 ≤ median + 2 sone). <K>Batch
            statistics</K> shows the median and the P10–P90 band by default, which one or two loud parts do not pull. Notes that do not block the
            verdict (e.g. the ratio between the reference order and a strong spectral line, when the RPM comes from the sound) are shown apart.
            The Excel file gets a <K>Flow</K> sheet with every block's parameters and <K>Warnings</K> and <K>Notes</K> columns per file; the report
            carries the same, and the verdict's reason repeats the warning.
          </P>
          <P>
            <strong>Variants, recording warnings and line noise.</strong> A limit with a reference group judges only that group's parts
            (<K>Apply to groups</K>: empty = the reference group, <K>*</K> = all, or a list): variant A's limit does not fail the B parts. The
            golden can be one per group (<K>A_ok, B_ok</K>), each part compared with its variant's; a value limit relative to the median uses the
            median of the reference group. A file no limit applies to is not passed. Warnings about the recording (clipping, tachometer RPM
            out of range, analysed channel = tachometer, a silent channel, a run unlike the batch) hold in every branch: the part is not
            evaluated in any limit, not only in the analysis that warned, and the warning is listed once. For curves with line noise,
            <K>Smooth the curve over n points</K> (energy mean for dB) and <K>Fail only on n consecutive points outside</K> keep a single point
            from failing the part. With a robust σ from fewer than 10 files the limit says the tolerance is rough. The fields whose default suits
            most lines sit under <K>Advanced</K>; the Excel <K>Flow</K> sheet lists only the fields the limit's mode uses. A level meter (LAF/LAS)
            after an A-weighting block weights twice: its unit reads dB(A+A). The <K>test_flow_truth</K> suite (a synthetic batch with the
            right verdict of each part) runs in continuous integration.
          </P>
          <P>
            <strong>Units and calibration.</strong> Each file keeps its own unit: a spectrum, an order cut or a 1/3 octave after a weighting block is in dB(A) or
            dB(C) (dBFS(A) for an uncalibrated file), and an uncalibrated file is marked <K>uncal.</K> in the legend, the table, the Excel file (column
            <K> Calibrated</K>) and the report. The Δ is drawn only between files on one scale: an uncalibrated file has no Δ against a calibrated one. The
            <K> Global</K> of Loudness ZWK is the stationary loudness of the whole record (<K>Stationary N</K>); for sounds that vary, such as a run-up, ISO 532-1
            calls for N5. With a tachometer, the measured RPM is checked against the block's expected range: outside it (or above 20 000 rpm) the result carries a
            warning, usually of wrong pulses per revolution or a wrong channel.
          </P>
          <Callout kind="tip" title="The same numbers as Post-Processing">
            Each block uses the same function as Post-Processing: a chain in the flow gives the same value as applying the same blocks in Processing and running
            the analysis on the new file (checked by <K>dev-tests/test_flow.py</K>).
          </Callout>
          <Callout kind="warn" title="When to weight">
            Do not put a <K>Weighting</K> before a <K>Metric</K>. The psychoacoustic models (ISO 532-1 and ECMA-418-2 loudness, sharpness, roughness, fluctuation
            strength, tonality) already include the outer- and middle-ear filter and expect the unweighted signal, in Pa; the sound level meter (LAF, LAS) applies
            the A-weighting itself; TNR, PR, SII and tonal audibility read the unweighted spectrum. Weighting before them applies the correction twice: for a noise
            with low frequencies the loudness comes out well below the real one. Weighting is for the spectra and the order map in dB(A); in the <K>1/3-octave
            spectrum</K>, use the block&apos;s own weighting. The flow warns when a weighting comes before a metric or an already weighted spectrum. To remove DC and
            infrasound without touching the loudness bands, use a low high-pass (10 Hz), as in the example flow. The filter is zero-phase, −3 dB at the
            cut-off (Butterworth). A Hann, Hamming or Blackman window over the whole file lowers the level at its ends
            (about 3 to 4 dB in the levels, and the start and end of a run-up): the flow warns about that too; to remove clicks, use Tukey.
          </Callout>
          <P>
            <strong>Canvas and list.</strong> On a computer the flow is a <strong>canvas</strong>: the palette of blocks on the left, the linked boxes in the middle (the
            trunk on top, one branch per row below) and the settings of the selected block on the right. Drag a block from the palette into the gap between two boxes
            (or click it to add it after the selected block), drag a box to move it, to another branch too, and press <K>Delete</K> to remove the selected one. An
            analysis cannot go in the trunk. The <K>List</K> button brings back the vertical list, which is what a phone shows.
          </P>
          <P>
            <strong>Vold-Kalman.</strong> The <K>Vold-Kalman</K> block (Orders and RPM group) is the order tracking of Post-Processing (joint extraction, 1 or 2 poles,
            −3 dB bandwidth) as a step of the chain: <K>Keep orders</K> leaves only the orders named, <K>Remove orders</K> takes them out of the signal, and the
            analyses after it get the result. For example, <K>Vold-Kalman</K> removing order 1 followed by <K>Loudness ZWK</K> shows how much the loudness drops
            without the imbalance. It is a heavy block: the time grows with the number of orders, and the RPM comes from the tachometer or the sound, as in the order map.
          </P>
          <P>
            <strong>Save and export.</strong> <K>Save flow</K> downloads a <K>.pysqa-fluxo</K> file with the blocks (no results), to open again on another batch
            or hand to someone else; the flow is also kept in this browser and goes inside the <K>.pysqa</K> project (with its last run, when the project keeps
            results). <K>Excel</K> writes one sheet per chart (one column per file), a sheet of single values and the metadata sheet with the chain of each analysis;
            <K> Report</K> makes the HTML or PDF with the chain, the values and every chart. The report of the <K>Metrics table</K> also includes the flow when it has run.
          </P>
        </Section>
        <Section id="l-limites" title="Pass/fail limits" level={3}>
          <P>
            Under each column name there are two fields, <K>min</K> and <K>max</K>. Type a limit on one of the metrics (or on the annoyance columns) and each file
            is compared with it: a value <strong>below the minimum</strong> or <strong>above the maximum</strong> fails. A cell that passes gets ✓ and a green background;
            one that fails gets ✗ and a red background. The symbols are there so that reading does not depend on colour alone.
          </P>
          <P>
            A <K>Result</K> column sums up each file: <strong>Pass</strong> if every limit holds, <strong>Fail</strong> if any is broken,
            <strong> Not judged</strong> if there is a value that may not be compared with its limit (see below) and <strong>No value</strong> if there is a limit but the
            calculation returned no number. In the last two cases the file is not counted as a pass. Above the table you see the count, and <K>Clear limits</K> removes
            them all. The value compared is the one shown in the table (and of the section, if one was selected); PySQA sets no limits of its own, they come from your
            standard, your requirement or your study.
          </P>
          <Callout kind="warn" title="An absolute limit does not judge an uncalibrated file">
            Without calibration the value is on an arbitrary scale: the file reads <strong>Not judged</strong>, neither passed nor failed. To judge it, calibrate it in
            Post-Processing (mV/Pa or a calibrator recording) and compute again. This holds for a typed limit and for one of a target set, on the table, the count, the
            bar chart, the XLSX and the report.
            <ul>
              <li><strong>Levels (LAeq):</strong> if <em>every</em> file of the table is uncalibrated, the column is in dBFS and a limit typed there is read in dBFS
                (the table says <K>limit in dBFS</K>). A number above full scale, such as 66, can only be dB SPL: the files then read <strong>Not judged</strong>. In a mixed batch the column is in dB SPL and the
                uncalibrated files are not judged.</li>
              <li><strong>Level-independent</strong>, so judged without calibration too: tonal audibility (ISO/TS 20065), modulation depth and IPM (the same signal at
                another gain gives the same value, checked by PySQA's tests). So are an own model that only uses these, and the jury score. TNR and PR are not: they only
                find a tone above the threshold of hearing.</li>
              <li><strong>All the others</strong> (loudness, sharpness, roughness, fluctuation strength, tonality, TNR, PR, annoyance models) need calibration. In a flow
                column the calibration the flow computed that file with counts; frequencies, rpm and percentages are always judged.</li>
            </ul>
          </Callout>
          <P>
            In the XLSX the cells that pass or fail are coloured, the <K>Result</K> column follows, and two lines under the table record the limits used and the count.
            The limits are also part of the saved setup (see the next section).
          </P>
        </Section>

        <Section id="l-metas" title="Target sets per product" level={3}>
          <P>
            If you keep comparing the same product, keep its targets as a <K>target set</K>: name, description and, for each limit, the metric, the statistic
            (global, N5, N10 or maximum), the minimum and/or maximum and the unit it was written in. The set also takes the limit blocks of the processing flow that
            are <strong>absolute</strong> (curve masks, with axis and unit, and a minimum/maximum of a single value). Limits relative to the batch or to the golden
            part, and limits on own-model, jury or flow columns, stay out, and PySQA says which when you save.
          </P>
          <P>
            The <K>Targets</K> button, above the table and the flow, opens the sets. <K>Save what is on screen</K> makes a set you can <K>Download file</K>
            (<code>.pysqa-metas</code>, to hand to a colleague) or, with a free account, <K>Save to the account</K>. <K>Open a file…</K> needs no account; the file is
            read and checked in the browser, and a set saved by a newer version of PySQA is refused with that explanation. The sets of the account are also on
            <K>My account</K>, where you can rename, delete, download and import them; they are part of your data export and are deleted with the account.
          </P>
          <P>
            Before applying, PySQA shows what changes: typed limits that are replaced or removed, columns whose statistic changes and targets with no column.
            Applying only fills the same fields and blocks you would type; the result is computed the same way. The values are <strong>copied</strong>: changing or
            deleting the set later alters nothing on screen, in an exported file or in a project. The name of the set and the date it was saved appear on the table,
            in the XLSX, in the report and in the project file; if a limit is edited by hand, it says <K>changed by hand</K>.
          </P>
          <Callout kind="warn" title="A set never passes a file by omission">
            A file reads <strong>Not judged</strong>, never passed, while a limit of the set is not checked and none fails: a metric with no column (use <K>Add columns</K> and compute), an analysis the flow
            does not have (<K>Add to the flow</K>), a statistic the metric does not have, an uncalibrated file or another scale. A value the calculation did not return
            reads <strong>No value</strong>. A limit in dB SPL is never compared with values in dBFS. The calibration rule is the same as for typed limits (section
            <K> Pass/fail limits</K>); a set with a limit in dBFS judges uncalibrated files.
          </Callout>
        </Section>

        <Section id="l-modelos" title="Own models (weighted index)" level={3}>
          <P>
            Besides SIL and ZWK, you can build your own index under <K>Own models</K> &gt; <K>New model</K>. The model is <strong>linear</strong>: the result is a
            <strong> constant</strong> plus the sum of <strong>weight × global value</strong> of each batch metric. Give it a name and, if you like, a unit; type the constant and
            the weights (leave blank or 0 the metrics that do not take part). The formula is written under the fields so you can check it. <K>Start from SIL</K> fills the fields with the SIL
            equation (equation 4), a good starting point to adjust with your own data.
          </P>
          <P>
            The model becomes an amber column in the table, like the annoyance models. Only metrics with a non-zero weight are calculated, and they are added to the batch automatically. If one
            of them has no value for a file, that file's result is left empty rather than a partial number. The column accepts <strong>pass/fail limits</strong> like the others,
            goes into the XLSX and the model is saved in the setup file. You can have up to 20 models; the name button switches the model on and off in the table and the pencil opens the editor.
          </P>
          <Callout kind="warn" title="The weights are yours">
            PySQA does the arithmetic but <strong>does not validate the coefficients</strong>: an index is only valid for the kind of sound and the group of listeners it was fitted to.
            Describe the model (the equation and where the weights come from) in the method of your study.
          </Callout>
        </Section>

        <Section id="l-graficos" title="Charts, ranking and correlation" level={3}>
          <P>
            Under the table, the <K>Charts</K> area uses the same numbers as the table (the statistic chosen in each column, the annoyance models and your own models),
            so what you see is what you export. To sort the table, click a column name (highest first, then lowest first, then unsorted); the <K>#</K> column
            then appears with the rank of each file (1 is the first row; equal values share the rank, and empty cells have none). The charts follow the order of the table.
          </P>
          <ul className="list-disc pl-5 space-y-1">
            <li><strong>Bars.</strong> One bar per file for the chosen column. If the column has pass/fail limits, the bars that pass keep their colour and the ones that fail are red <em>and hatched</em>, with dashed lines at the limits.</li>
            <li><strong>Scatter.</strong> Choose the X and Y columns (any metric, annoyance model or own model). Each point is a file, with its name on hover (or written on the point, if you tick it). <K>Linear fit</K> draws the least-squares line and writes the equation, R², the r and ρ coefficients and the number of files n.</li>
            <li><strong>Correlation.</strong> A matrix of all computed columns, with the value in every cell, as <em>Pearson</em> or <em>Spearman</em>. Each pair uses the files that have both values (n shows on hover); a dash means there is no coefficient (a column with the same value in every file, or fewer than two files).</li>
          </ul>
          <Eq n={6} where={<>x<sub>i</sub> and y<sub>i</sub> are the values of two columns for file i, and x̄ and ȳ the means, over n files. r goes from −1 to +1 and measures <em>linear</em> association.</>}>
            r = Σ (x<sub>i</sub> − x̄)(y<sub>i</sub> − ȳ) / √[ Σ (x<sub>i</sub> − x̄)² · Σ (y<sub>i</sub> − ȳ)² ]
          </Eq>
          <Eq n={7} where={<>Spearman's coefficient is the r of equation (6) applied to the <em>ranks</em> of the values (1 for the smallest); equal values get the mean of the ranks they occupy. It therefore captures any monotonic relation, not only a straight line, and is less affected by one extreme file.</>}>
            ρ = r( rank(x), rank(y) )
          </Eq>
          <Eq n={8} where={<>Ordinary least squares. R² is the share of the variance of y that the line explains (with one explanatory variable, R² = r²).</>}>
            y = a·x + b,  a = Σ (x<sub>i</sub> − x̄)(y<sub>i</sub> − ȳ) / Σ (x<sub>i</sub> − x̄)²,  b = ȳ − a·x̄,  R² = 1 − Σ (y<sub>i</sub> − a·x<sub>i</sub> − b)² / Σ (y<sub>i</sub> − ȳ)²
          </Eq>
          <Eq n={9} where={<>Two-sided p-value of "no correlation", from Student's t distribution with n − 2 degrees of freedom (n = files with both values). For Spearman's ρ the same formula is the usual approximation (the one scipy uses), rough below about 10 files; ties are not corrected.</>}>
            t = r · √[ (n − 2) / (1 − r²) ],  p = P( |T<sub>n−2</sub>| ≥ |t| )
          </Eq>
          <Eq n={10} where={<>95 % confidence interval of Pearson's r by the Fisher z transform (needs n ≥ 4). Spearman's ρ gets no interval, because the transform is only exact for Pearson.</>}>
            z = atanh(r),  SE = 1 / √(n − 3),  r<sub>low,high</sub> = tanh( z ∓ 1.96 · SE )
          </Eq>
          <P>
            The scatter shows p and the interval beside r (and p beside ρ). In the matrix, cells with <strong>p ≥ 0.05 are faded</strong>, and hovering a cell shows n, p and, for Pearson, the interval.
          </P>
          <Callout kind="warn" title="Few files, many pairs, and correlation is not causation">
            With few files a correlation says little: with 4 files that have no relation at all, |r| &gt; 0.8 appears by chance in about 1 case in 5. That is why PySQA
            warns when there are fewer than 5 files: use the matrix to <em>look for</em> relations and confirm them with more samples. <strong>Multiple comparisons:</strong> a matrix of k columns
            tests k(k−1)/2 pairs at once, and at p &lt; 0.05 about 1 pair in 20 looks significant by chance even when nothing is related. The matrix states the number of pairs and the Bonferroni threshold
            (0.05 divided by the number of pairs; strict, but safe); it does not adjust the fading, so read the faded cells as a first filter, not as proof. A high correlation between two metrics can also come from their measuring almost the same thing (for example, SIL contains the loudness, sharpness and roughness)
            or from a third cause; it does not show that one quantity causes the other.
          </Callout>
          <P>
            The Batch XLSX gets a <K>Correlation</K> sheet (Pearson, Spearman, the number of files of each pair, the p-values and the 95 % interval of Pearson's r) when there are at least 3 files and 2 columns with values, besides the <K>Metadata</K> sheet.
          </P>
        </Section>
      </Section>

      <Section id="configuracao" title="Setup and project">
        <P>
          To repeat an analysis with the same settings, use <K>Save</K> under <K>Analysis setup</K>, in the left column. PySQA downloads a
          <K>.json</K> file with the view and metric chosen, the field type, the tonality precision, the options of the spectrogram, the envelope and the 1/3-octave weighting, the
          batch metrics and annoyance models, the pass/fail limits, the own models and, <strong>for each file, the calibration (sensitivity in mV/Pa and full-scale voltage) and the selected section</strong>, and the comparison in progress (file A, the compared files and the Δ mode; old files with a single compared file are still read). Files of an old setup, without the full-scale voltage, are read as 1 V.
          <K>Load</K> reads that file back and applies everything.
        </P>
        <UL>
          <li><strong>The audio is not in the file.</strong> Only the settings. Upload the same WAV files and load the setup: the calibration and the section go to the files
            with the <strong>same name</strong>. If a file of the setup is not in the list, PySQA tells you how many are missing.</li>
          <li><strong>What the file does not mention stays as it is.</strong> Loading does not remove a calibration you have already set on a file.</li>
          <li><strong>Processing is not saved.</strong> Filters, windows, weighting and loudness adjustment make a new file; redo that step, upload the processed file or save a <strong>project</strong> (below).</li>
          <li>A file that is not JSON, is not from PySQA or was saved by a newer version is refused with a message, changing nothing.</li>
        </UL>
        <P>
          Keep the setup with the study data and cite the PySQA version in the method: it is what lets someone else repeat the analysis.
        </P>
        <P>
          <strong>Project (.pysqa).</strong> To keep the whole work, use <K>Save project</K>, in the same place. The project holds the setup above and also
          <strong> the files</strong> (processed ones as the list of steps that made them, done again from the original when opening), the calibration, section and channels of each,
          file A and the compared files, <strong>the results already calculated</strong> (the metrics shown on screen and the Batch result, with the jury scores). Two options:
        </P>
        <UL>
          <li><K>Include the audio</K> (default): the file is as large as the audio, but opens on its own on any computer. Without it, the project keeps the name and size of
            each original, and when opening it you choose those files (<K>Open</K> is enabled only when all of them were found).</li>
          <li><K>Include the calculated results</K> (default): the metrics come back without calculating again, which saves minutes with the ECMA-418-2 metrics. Without them, each metric is calculated again when it is shown.</li>
        </UL>
        <P>
          <K>Open project</K> (also on the Post-Processing start screen, before any audio is imported) <strong>replaces the files in the list</strong> with those of the project and puts the screen
          back as it was: view, metric, options, comparison, calibration, sections, Batch. The project becomes the browser's copy, so reloading the page keeps it too. It is a ZIP file
          (<code>project.json</code> and the <code>audio/</code> folder), read only in the browser; a damaged file, one from another program or from a newer PySQA version is refused without
          changing anything. The saved results are those of the version that calculated them (shown when opening): after updating PySQA, calculate again if the <K>CHANGELOG</K> says a number changed.
        </P>
      </Section>

      {/* ── 10 ── */}
      <Section id="exportacao" title="Export">
        <UL>
          <li><strong>WAV:</strong> downloads the file (the original or the processed one). Processed files are saved as lossless 32-bit floating point.</li>
          <li><strong>XLSX:</strong> spreadsheet with the tables of the displayed data, one sheet per table (for example, waveform, spectrum and metrics). The metric summary carries the same headline value as the result card (N5 of the time-varying ISO 532-1 loudness, with the stationary N beside it; otherwise the global value), whether the file is calibrated, and a <K>Statistics</K> sheet with mean, minimum, maximum and L5…L95 of the time curve.</li>
          <li><strong>CSV:</strong> one table at a time, generated in the browser itself, with no size limit. If a segment was selected, the file name indicates it.</li>
          <li><strong>Report (HTML / PDF):</strong> a document ready to send or file, with title, author, organisation, notes and your logo (PNG, JPEG, GIF or WebP up to 400 kB; author, organisation and logo are kept in the browser for the next reports). It holds the <strong>results</strong> (global value of each file with its standard, the N5 … N95 or L5 … L95 statistics and, for the sound level meter, LAeq, LCpeak, SEL and the others), the <strong>charts on screen</strong> drawn again on white (with the legend of the compared files), the small tables (long ones, such as time curves, are left to the XLSX) and the <strong>provenance</strong> (the same lines as the <K>Metadata</K> sheet). <K>Download HTML</K> saves one file with no dependencies that opens in any browser; <K>Download PDF</K> makes the PDF file in the browser itself, without the print dialog, and works the same on a phone: A4 page, real text (selectable and searchable), long tables that continue on the next page with their header row, charts as images and “Page x / y” in the footer; <K>Print</K> opens the browser's print dialog, for those who would rather print directly. The report is built in the browser: nothing is sent to another service. In Batch, the <K>Report</K> button builds the report of the batch analysis: the <strong>results table</strong> (with the pass/fail marks), the <strong>pass/fail summary per limit</strong> (how many files pass and which fail in each column with a limit), the <strong>ranking</strong> by the column the table is sorted on, a <strong>bar chart per column</strong> with its limits (drawn for paper, even when the charts are closed on screen), the <strong>correlation between the columns</strong> (Pearson r with p and 95 % interval, Spearman ρ with p), the regression on the jury, the <strong>formulas</strong> of the annoyance models and of your own models used in the columns, the <strong>calculations that were not done</strong> with the reason, and the provenance with one row per file.</li>
          <li><strong>Several compared files:</strong> the export includes all of them. Each table has the axis (frequency, time, band) and <strong>one column per file</strong>, with the letter and the name in the heading; a file that does not share the axis (another sample rate or length) brings its own axis. The summary of a metric has a row per file, and the metadata list each file with its calibration and its section. The spectrogram is exported for A only. The Δ mode is not exported: subtract the columns in the spreadsheet.</li>
        </UL>
        <P>
          <strong>Traceability.</strong> Every XLSX (the export of a file and the Batch) has a <K>Metadata</K> sheet, and every CSV starts with lines beginning with <code>#</code>, holding: the version of
          PySQA Web and of the libraries (NumPy, SciPy, MoSQITo, Sottek Hearing Model, soundfile, Python), the date and time (UTC), the file, the sample rate, the channels, the calibration
          (mV/Pa and full-scale voltage, or &ldquo;not calibrated&rdquo;), the section, the field type, the metric with the standard it implements, the statistic or method
          (stationary, N5), the spectrum parameters (scaling, Δf, window, averages, overlap) and the 1/3-octave method, and the <strong>processing history</strong> of a processed file (each filter with its type, order and cutoff, window, weighting, the gain of the loudness adjustment). The CSV files of System Analysis and of Data Acquisition also carry the version and the date.
          The same version is shown in the footer of the app and under <K>About</K>; quote it when you publish results.
        </P>
      </Section>

      {/* ── 11 ── */}
      <Section id="limites" title="Limits and good practices">
        <UL>
          <li><strong>Calibrate whenever possible.</strong> Without calibration, the metrics are only useful to compare files recorded in the same way.</li>
          <li><strong>One channel at a time for metrics.</strong> Stereo and multichannel files use the channel chosen under <K>Channels</K> (the first, if you do not choose); the charts show up to two.</li>
          <li><strong>Stationary or short segments.</strong> The slow metrics (the three ECMA-418-2 ones, ISO 532-1 loudness and Daniel and Weber roughness) take a lot of time; the hosted site immediately refuses a computation that would take more than 75 s or does not fit in memory, and says which segment does fit. Select a segment and calculate again.</li>
          <li><strong>Sampling rate.</strong> Frequencies above half the sampling rate do not exist in the file; for the metrics, 44.1 and 48 kHz are adequate.</li>
          <li><strong>Zero-phase filters</strong> preserve the waveform; the cutoff is the −3 dB point (Butterworth) or −6 dB (Linkwitz-Riley).</li>
          <li><strong>Sessions.</strong> Your files stay in the server memory during the session; the browser keeps a copy and re-sends it automatically if the server restarts.</li>
        </UL>
        <P>
          The hosted site runs on a server with 2 GB of memory and a single CPU, and one heavy calculation at a time. The table shows, for each analysis,
          how long it takes and the longest segment the server accepts when it is free. Each file can be up to 240 s long. A local installation has none of these limits.
        </P>
        <Table
          head={['Analysis', 'Time on the site (s per s of audio)', 'Longest segment on the site']}
          widths={['44%', '28%', '28%']}
          rows={[
            ['Tonality ECMA-418-2 (Exact / Fast)', '2.3 / 1.5', 'about 23 s'],
            ['Loudness ECMA-418-2', '2.2', 'about 22 s'],
            ['Roughness ECMA-418-2', 'about 1 (estimated)', 'about 60 s'],
            ['Loudness ISO 532-1', '2.4', 'about 28 s'],
            ['Roughness (Daniel and Weber)', '2.4', 'about 30 s'],
            ['Fluctuation strength ECMA-418-2', '1.5', 'about 48 s'],
            ['IPM', '0.15', 'the whole file (up to 240 s)'],
            ['Sharpness DIN 45692', '0.04', 'the whole file (up to 240 s)'],
            ['Spectrum, spectrogram, 1/3-octave and envelope', 'under 0.05', 'the whole file (up to 240 s)'],
          ]}
        />
        <Callout kind="info">
          With other files open in the session the server has less free memory, and the longest segment may be shorter. When a calculation does not fit,
          PySQA refuses it at once, without spending time, and says which segment does fit.
        </Callout>
        <Section id="l-cabe" title="What fits, said before computing" level={3}>
          <P>
            Instead of waiting for the refusal, the site <strong>tells you first</strong>. The server publishes its memory and time model (<code>GET /api/limits/table</code>, and
            <code> /api/limits/estimate</code> for a single question) and the browser applies it to each file and section, with the same arithmetic as the refusal: the expected time of
            a calculation cannot exceed the server's cap (75 s) and the memory it needs must fit in what is free at that moment. On a local installation there is no limit,
            and none of this shows.
          </P>
          <UL>
            <li><strong>Post-Processing.</strong> If the selected file (or section) is longer than the chosen metric accepts, instead of starting and failing the plot area says
            “this metric fits about X s of this file on this server”, with the reason (time or memory), a <K>Select the first X s</K> button and <K>Try anyway</K>
            (the estimate is cautious and the free memory changes; the server decides). Under the metric selector the same information appears in one line and, for the slow metrics, the estimated time.</li>
            <li><strong>Batch.</strong> Before <K>Compute</K>, a table marks with ⚠ the cells (file × metric) that would be refused, with the stretch each metric accepts, and the option to
            calculate those files on the first stretch that fits all their metrics (the table says which stretch was used). Next to the <K>Compute</K> button goes the estimated time of the batch.</li>
          </UL>
          <P>
            The estimated time is the average of the latest real runs on that server, when there is one, or its cautious model (measured on one CPU, with a margin). It is an estimate: it helps you decide, it is not a promise.
          </P>
        </Section>
      </Section>

      {/* ── 12 ── */}
      <Section id="agradecimentos" title="Acknowledgements">
        <P>
          A good part of what PySQA computes exists only because other people decided to share their work as open source. We especially thank:
        </P>
        <UL>
          <li>
            the <strong>MoSQITo</strong> team (Eomys Engineering and Green Forge Coop) <Cite ids={['eomys', 'mosqito']} />, who brought together in a free library the metrics
            of ISO 532-1, DIN 45692, Daniel and Weber and ECMA-418-2 (Sottek model), and everyone who contributes to it;
          </li>
          <li>
            <strong>Mike Lotinga</strong> <Cite ids={['lotinga']} />, for the Python implementation of the Sottek Hearing Model, and <strong>Roland Sottek</strong> <Cite ids={['sottek2016']} />,
            author of the model;
          </li>
          <li>the <strong>NumPy</strong> and <strong>SciPy</strong> communities <Cite ids={['harris2020', 'virtanen2020']} />.</li>
        </UL>
      </Section>

      <Section id="referencias" title="References">
        <Bibliography />
      </Section>
    </article>
  )
}
