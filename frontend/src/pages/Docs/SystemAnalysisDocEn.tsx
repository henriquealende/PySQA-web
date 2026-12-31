import AccountNote from '../../components/account/AccountNote'
import { Link } from 'react-router'
import { Bibliography, Callout, Cite, Eq, Figure, K, P, Section, Table, UL } from './ui'
import {
  BodeCoherenceChart, EstimatorsChart, HalfPowerDemo, ImpactWindowsDemo, ModesCheckTable, ModesFoundChart, NyquistModeChart, ResolutionDemo,
} from './saDemos'
import { ModeShapeDemo, StabilizationDemo } from './mdofDemos'

export default function SystemAnalysisDocEn() {
  return (
    <article className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-fg">System Analysis</h1>
        <P>
          System Analysis answers the question: <em>“if I push this system, how does it respond?”</em> From a measured input (a force, an excitation
          signal) and one or more responses (acceleration, sound pressure), it computes the <strong>frequency response function</strong> (FRF), shows
          the Bode diagrams, assesses the quality of the measurement through coherence, and finds the <strong>modes</strong> of the system, with their natural frequencies and damping.
        </P>
        <Callout kind="tip" title="How to read this page">
          Each feature explains what it is, how PySQA computes it and what to look for. The charts use a simulated three-mode system with known values (87.3, 213.6 and 390.2 Hz),
          so you can see how close PySQA gets. The references are listed at the end.
        </Callout>
      </header>

      <Section id="visao-geral" title="Overview">
        <P>The typical workflow:</P>
        <ol className="text-sm text-fg leading-relaxed list-decimal pl-5 flex flex-col gap-1 max-w-[72ch]">
          <li><strong>Load</strong> the records (UFF, WAV or CSV).</li>
          <li><strong>Indicate</strong> which channel is the <em>input</em> (the excitation) and which are the <em>outputs</em> (the responses).</li>
          <li><strong>Choose</strong> the estimator, the averaging type (continuous or impact) and the block length. The calculation runs by itself at every change.</li>
          <li><strong>Examine</strong> the Bode plot, the coherence, the real and imaginary parts, the Nyquist plot and the modes.</li>
          <li><strong>Export</strong> the FRF and the table of modes as CSV.</li>
        </ol>
      </Section>

      <Section id="mapa" title="Feature map">
        <Table
          head={['Feature', 'What it does', 'Options']}
          widths={['22%', '50%', '28%']}
          rows={[
            ['Files', 'Reads time records and ready-made FRFs', 'UFF (dataset 58), WAV, CSV'],
            ['Channels', 'Sets the inputs (forces) and the outputs; several inputs use multiple-input H1', 'Marking in the channel table'],
            ['Estimator', 'How the FRF is calculated', 'H1, H2, Hv'],
            ['Averaging', 'How the averages are formed', 'Random / continuous (Welch); Impact (hammer)'],
            ['Block length', 'Size of each FFT block', '512 to 65,536 samples'],
            ['Overlap / Window', 'Block overlap and window', '0 to 75%; Hann, Hamming, Blackman, flat-top, rectangular'],
            ['Impact', 'Hit detection and windows', 'Trigger level, Pre-trigger, Force window, Exp. window ends at'],
            ['Response quantity', 'Converts acceleration, velocity and displacement', 'Accelerance, mobility, receptance'],
            ['Frequency range', 'Range displayed and analyzed', 'From… to…; unwrap phase'],
            ['Views', 'Ways to look at the FRF', 'Bode, Real / Imag, Nyquist, Modes'],
            ['Modes', 'Mode detection and damping', 'Prominence, spacing, method'],
            ['Modal (MDOF)', 'Fits all modes at once (pLSCF), with mode shapes, MPC and MAC', 'Maximum order, range, automatic band and order'],
            ['Example measurements', 'Three simulated tests with known modes and a set of FRFs', 'CSV or UFF'],
            ['Export', 'Saves the results', 'FRF CSV; Modes CSV; UFF (datasets 58 and 55)'],
          ]}
        />
      </Section>

      <Section id="conceitos" title="Basic concepts">
        <P>
          Imagine striking a beam with a hammer (the <strong>input</strong>) and measuring with an accelerometer how it moves (the <strong>output</strong>). The FRF is the ratio,
          frequency by frequency, between what comes out and what goes in:
        </P>
        <Eq n={1} where={<>X(f): input spectrum; Y(f): output spectrum. H is a complex number at each frequency: its magnitude tells <em>how much</em> the system amplifies, and its phase, <em>how much it lags</em>.</>}>
          H(f) = Y(f) / X(f)
        </Eq>
        <P>
          Where the system has a <strong>resonance</strong> (a mode), the FRF magnitude has a peak: there, a small force produces a large response, and the phase changes
          by about 180°. The narrower the peak, the lower the damping.
        </P>
        <P>
          Depending on what you measure at the output, the FRF has a different name <Cite ids={['ewins2000']} />:
        </P>
        <Table
          head={['Measured output', 'FRF', 'Relation to receptance']}
          widths={['30%', '30%', '40%']}
          rows={[
            ['Displacement / force', 'Receptance (compliance)', 'H'],
            ['Velocity / force', 'Mobility', 'jω · H'],
            ['Acceleration / force', 'Accelerance (inertance)', '(jω)² · H = −ω² · H'],
          ]}
        />
        <P>
          PySQA converts between the three: you tell it what your sensor measures (<K>The response channel measures</K>) and how you want to see the FRF (<K>Show the FRF as</K>). The
          damping calculation is always done in receptance form, so the first choice must reflect your sensor.
        </P>
      </Section>

      <Section id="dados" title="Loading the measurements">
        <UL>
          <li><strong>UFF</strong> (<em>Universal File Format</em>, dataset 58): the format of most vibration acquisition systems. PySQA reads time records (type 1) and FRFs (type 4), using the pyuff library <Cite ids={['pyuff']} />, in ASCII or binary (58b). Spectra, PSDs and coherence in the same file are left out, and the notice says which. Reading is tested with pyuff's real test files (among them a 4-channel B&amp;K LAN-XI record at 65 536 Hz).</li>
          <li><strong>WAV:</strong> each channel in the file becomes a record. A stereo WAV with the force on one channel and the response on the other works.</li>
          <li><strong>CSV:</strong> a table with a time column followed by the channels (the sample rate comes from the time, even when it is written with few decimals; the samples stay as they are in the file. Only really uneven times are interpolated). Without a time column, enter the rate in <K>CSV sample rate (Hz)</K>.</li>
        </UL>
        <P>
          After loading, the <K>Channels</K> table lists each record. Select the orange circle under <strong>Input</strong> for the input (one channel) and the checkboxes under <strong>Output</strong> for the
          responses (as many as you like: all of them will be computed against the same input). With exactly two records, PySQA already marks the first as the input and the second as the output.
          FRFs that already come in a UFF file appear under <K>Measured FRFs in the files</K> and are drawn as they are, with no need for an input.
        </P>
        <Callout kind="info" title="No measurement? Use the examples">
          <K>Try with example measurements</K>, on the empty page, opens three simulated tests of a three-mass bar (shaker, shaker with a noisy load cell and
          impact hammer), whose exact modes are listed in <Link to="/docs/exemplos#medicoes" className="text-teal underline">Examples</Link>. There each test
          can also be downloaded as UFF (dataset 58, with the node and unit of each channel), and a fourth example, <em>Exported FRFs (UFF)</em>, holds the FRFs of
          the shaker test already computed, as measurement software exports them; it opens straight in the Modal (MDOF) view. The path
          {' '}<Link to="/docs/trilhas#trilha-frf" className="text-teal underline">First FRF and modes</Link> walks through the page step by step with them.
        </Callout>
        <P>
          <strong>Records in volts.</strong> If the records are in volts (or are WAV, with a full scale in volts), open <K>Channel calibration</K> and give the sensitivity of each sensor: force in mV/N at the input; at the output, acceleration in mV/(m/s²) or mV/g, or pressure in mV/Pa when the response quantity is not declared. Each sample is multiplied by full scale × 1000 / sensitivity before the calculation, and the sensor can come from the <Link to="/docs/pos-processamento#cal-sensores" className="text-teal underline">list saved in the account</Link>. Records already in physical units are not calibrated again: neither those that declare the unit (UFF), nor channels whose name ends in a unit in parentheses or brackets, such as <K>Força (N)</K> or <K>Acel. 1 (m/s²)</K>.
        </P>
        <Callout kind="info" title="Records and the server">
          The records are kept in the server's memory during the session (they may be discarded after about 30 minutes without use), and the browser keeps the original files. If the server restarts, PySQA re-uploads them
          by itself and redoes the calculation. All records of an analysis must have the same sample rate.
        </Callout>
      </Section>

      <Section id="estimar" title="Estimating the FRF">
        <Section id="e-welch" title="Averaging for continuous signals (Welch)" level={3}>
          <P>
            For long-lasting excitations (random noise from a shaker, a sweep), the record is split into overlapping <strong>blocks</strong>; each block is windowed
            and passed through the FFT, and the spectra are <strong>averaged</strong> across blocks. This is the idea of Welch's method <Cite ids={['welch1967']} />: averaging reduces the noise of the estimate,
            and the overlap makes good use of the data.
          </P>
          <UL>
            <li><strong>Block length:</strong> the block size sets the frequency resolution (Δf = fs / N). Long blocks separate close modes better but give fewer averages, and the block must be longer than the response of the system.</li>
            <li><strong>Overlap:</strong> 50% by default. With a Hann window, 50 to 75% makes good use of the data.</li>
            <li><strong>Window:</strong> Hann by default <Cite ids={['harris1978']} />. The flat-top measures peak heights better; the rectangular is only suitable for signals that fit exactly in the block.</li>
          </UL>
          <Figure n={1} title="Resolution, block duration and number of averages. Adjust the sample rate, the block and the recording duration." source="PySQA (simulation on this page)."
            note="Block length and recording duration are a trade-off: to get many averages with long blocks, you need to record for longer.">
            <ResolutionDemo />
          </Figure>
        </Section>

        <Section id="e-estimadores" title="H1, H2 and Hv estimators" level={3}>
          <P>
            Real measurements are noisy. Depending on where the noise is, one way of computing the FRF is better than another <Cite ids={['brandt2011', 'bendat2010']} />. With the averaged spectra of the
            input (S<sub>xx</sub>), the output (S<sub>yy</sub>) and the cross-spectrum (S<sub>xy</sub>):
          </P>
          <Eq n={2} where={<>S<sub>xy</sub> = E[X*·Y]: the average cross-spectrum between input and output; S<sub>xx</sub> and S<sub>yy</sub>, the auto-spectra.</>}>
            <span>H1 = S<sub>xy</sub> / S<sub>xx</sub></span><br />
            <span>H2 = S<sub>yy</sub> / S<sub>yx</sub></span>
          </Eq>
          <UL>
            <li><strong>H1:</strong> the best choice when the noise is on the <em>output</em>. If the input is noisy, H1 <em>underestimates</em> the FRF, mainly at the peaks.</li>
            <li><strong>H2:</strong> better when the noise is on the <em>input</em>. With noise on the output, it <em>overestimates</em> (the noise adds to the output auto-spectrum).</li>
            <li><strong>Hv:</strong> uses the total least squares method, which assumes noise on both sides. Since input and output have different units, PySQA first puts them on the same scale (by the ratio of the mean powers). It lies between H1 and H2.</li>
          </UL>
          <Figure n={2} title="The three estimators when the force is very noisy (70% of its standard deviation), at the 213.6 Hz peak."
            source="PySQA (own calculation, simulated three-mode system, 240 s of random noise)."
            note="The dashed line is the true FRF. H1 is almost 4 dB below it, because the noise on the input inflates the denominator; H2 and Hv stay very close to the true curve.">
            <EstimatorsChart />
          </Figure>
          <Callout kind="tip">A good routine is to compute H1 and H2 and compare them. If they are nearly equal, the noise is small; if they differ a lot, be suspicious of the measurement.
            As H2 = H1/γ², where the coherence is under 0.5 H2 stands more than 3 dB above H1: with H2, when this happens over more than 20 % of the range, PySQA warns and says where the coherence is good. With H1 a low coherence is flagged too: with noise on the force H1 reads low at the peaks; with noise on the response it is right on average, but scattered.</Callout>
        </Section>

        <Section id="e-coerencia" title="Coherence: the confidence meter" level={3}>
          <P>
            Coherence measures, frequency by frequency, the fraction of the response that can be explained by the input <Cite ids={['bendat2010']} />. It ranges from 0 to 1:
          </P>
          <Eq n={3}>γ²(f) = |S<sub>xy</sub>|² / ( S<sub>xx</sub> · S<sub>yy</sub> )</Eq>
          <UL>
            <li><strong>Close to 1:</strong> the output comes from the input you measured; the FRF is reliable.</li>
            <li><strong>Below 0.8:</strong> there is noise, nonlinearity, other excitation sources or spectral leakage. Be suspicious of that band.</li>
            <li><strong>Expected dips:</strong> at the <em>antiresonances</em> (the valleys) the response is small and the noise weighs more, so the coherence naturally drops.</li>
          </UL>
          <Callout kind="warn">Coherence can only be computed with <strong>two or more averages</strong>. With a single one, PySQA warns and does not show it.</Callout>
          <Figure n={3} title="FRF (accelerance), phase and coherence of a three-mode system, measured with random noise."
            source="PySQA (own calculation, H1 estimator, 119 averages, 240 s recording)."
            note="The result matches the true curve (dashed) at the peaks; the coherence stays close to 1, with dips in the valleys between the modes.">
            <BodeCoherenceChart />
          </Figure>
        </Section>
      </Section>

      <Section id="impacto" title="Impact hammer testing">
        <P>
          In an impact test, the excitation is a short hit. PySQA finds the hits, extracts a block around each one, computes the spectrum of each block and averages them,
          as in the impact mobility standard <Cite ids={['iso76265', 'ewins2000']} />.
        </P>
        <UL>
          <li><strong>Trigger level (default 20% of the peak):</strong> a hit is the first instant at which the force reaches this fraction of its maximum value. Faulty hits are left out of the average, and the notice counts them: a <em>double hit</em> (the hammer bounced: a second pulse, above 10 % of the hit, within 50 ms) and a <em>block holding another impact</em> (the next hit falls inside the block: space the hits further apart or use a shorter block). If every hit is faulty, the average uses them all and the notice says the damping is not valid. A second pulse that ends inside the <K>Force window</K>, with nothing after it, is part of the excitation the window keeps: the hit is used, and a note says to check the coherence (a bounce leaves dips in the force spectrum).</li>
          <li><strong>Response still ringing:</strong> when, before the trigger, the response still holds more than 3 % of its peak (RMS), it comes from the previous hit, and the FRF and above all the damping come out wrong. The notice asks to let the vibration die out between hits.</li>
          <li><strong>Force spectrum:</strong> the hammer excites well only where its force spectrum has not fallen much. When it falls 20 dB (against the first lines) before the end of the analysed range, PySQA warns with the frequencies of −10 and −20 dB: limit the range to about the first or use a harder tip.</li>
          <li><strong>Clipping:</strong> a channel that sits at its maximum value for 5 samples or more looks clipped (overload), and PySQA warns: the FRFs of that channel are not valid. Lower the gain or the hit.</li>
          <li><strong>Pre-trigger (default 5% of the block):</strong> the part of the block that comes before the hit, so the start of the signal is not cut off and the rest level (which is subtracted) can be estimated.</li>
          <li><strong>Force window (default 8 ms):</strong> the force is set to zero after this time, which removes the hammer's background noise after the hit. A soft tip gives a longer pulse:
            when the pulse (until it falls under 5 % of its peak) runs past the end of the window, the force is cut and the FRFs come out wrong, and PySQA warns with the window that fits.</li>
          <li><strong>Exponential window (default 1%):</strong> an exponential window on the response that makes it reach this percentage at the end of the block, so that it ends at zero and is not truncated.</li>
        </UL>
        <Figure n={4} title="The two windows of the impact test. Change the force window and the end of the exponential and see the damping it adds."
          source="PySQA (simulation on this page; 100 Hz mode with ζ = 2%)." note="The exponential is a useful tool, but it “fools” the damping: PySQA knows the rate it used and subtracts it from the estimate.">
          <ImpactWindowsDemo />
        </Figure>
        <Callout kind="warn" title="If no hit is found">
          PySQA warns and suggests lowering the <K>Trigger level</K>, checking the excitation channel or switching to <K>Random / continuous</K>. A record with a single hit has only one average,
          and the coherence cannot be computed: combine several hits.
        </Callout>
      </Section>

      <Section id="vistas" title="Result views">
        <UL>
          <li><strong>Bode:</strong> the FRF magnitude in dB, the phase in degrees and, below, the coherence, with a logarithmic or linear frequency axis. Each response has its own color. <K>Unwrap phase</K> unwraps the phase (no 360° jumps).</li>
          <li><strong>Real / Imag:</strong> the real and imaginary parts. Good for seeing the shape of each resonance: the imaginary part peaks at the resonance.</li>
          <li><strong>Nyquist:</strong> the imaginary part against the real part. Each mode draws a circle (figure below); well-separated modes are separate circles.</li>
          <li><strong>Modes:</strong> the mode indicator with the peaks marked and the results table.</li>
          <li><strong>Modal (MDOF):</strong> the stabilization diagram, the choice of poles, the mode shapes, the MAC and the synthesized FRF (see <Link to="/docs/system-analysis#mdof" className="text-teal underline">MDOF modal analysis</Link>).</li>
        </UL>
        <Figure n={5} title="Nyquist diagram of the receptance of one mode (100 Hz, ζ = 3%). The circle is traversed clockwise, from right to left, as the frequency rises."
          source="PySQA (simulation on this page)." note="When passing through the resonance, the point crosses the lowest point of the circle, where the imaginary part is largest in magnitude.">
          <NyquistModeChart />
        </Figure>
        <P>
          <K>Frequency range</K> restricts the range displayed and analyzed (zero frequency is never shown). The useful range is limited at the top by the Nyquist frequency and at the bottom
          by the block resolution.
        </P>
      </Section>

      <Section id="modos" title="Modes and damping">
        <Section id="m-deteccao" title="Finding the peaks" level={3}>
          <P>
            With several responses, which curve should be used to find the peaks? PySQA combines them all into the <strong>mode indicator function</strong> (MIF):
          </P>
          <Eq n={4} where={<>H<sub>i</sub>(f): the FRF of response i. With a single response, the MIF is simply the FRF magnitude.</>}>
            MIF(f) = √( Σ<sub>i</sub> |H<sub>i</sub>(f)|² )
          </Eq>
          <P>
            A mode shows up as a peak in the MIF even if it is barely visible in one of the responses (for example, near a node of that response's mode shape).
            PySQA looks for peaks in the curve in dB:
          </P>
          <UL>
            <li><strong>Peak prominence (default 6 dB):</strong> how much the peak must stand out from the surrounding valley. Raise it to ignore noise; lower it to see weak modes. A peak that is probably not a mode turns grey, with “?” for its number and the reason on hover: damping at the bound of the fit (the peak has no resonance shape), coherence under 0.5, or a level more than 40 dB under the strongest peak; a fit error above 20 % is named beside one of these reasons. It stays in the table and the CSV (column <em>Doubt</em>): check it before using it.</li>
            <li><strong>Min. spacing:</strong> minimum distance between two peaks (default: three FFT lines). Peaks are sought in the sum of the FRFs and also in each FRF near a peak of the sum: two close modes that the sum merges into one peak show up apart.</li>
            <li>At most 12 modes, the most prominent ones; with the hammer, peaks above where the force fell 20 dB come last and are marked doubtful. The frequency of each peak is refined by parabolic interpolation between the neighboring lines. Two peaks the fit takes to the same pole (within half a half-power band) are one mode: the stronger stays, and when the other peak stood far away, the notice says there is a close mode peak picking does not separate.</li>
          </UL>
          <Figure n={6} title="Mode indicator of the simulated system, with the three detected modes." source="PySQA (own calculation).">
            <ModesFoundChart />
          </Figure>
        </Section>

        <Section id="m-amortecimento" title="Measuring the damping" level={3}>
          <P>
            <strong>Damping</strong> tells how quickly the vibration dies out. It is given by the damping ratio ζ (a dimensionless number, in %) or, equivalently,
            by the quality factor Q = 1 / (2ζ): the sharper the peak, the higher the Q. PySQA gives two estimates <Cite ids={['ewins2000']} />:
          </P>
          <P><strong>1. Half-power method (−3 dB).</strong> The width of the peak is measured at 70.7% of the maximum (−3 dB):</P>
          <Eq n={5} where={<>f<sub>1</sub> and f<sub>2</sub>: the frequencies, before and after the peak, at which the magnitude drops to 1/√2 of the maximum; f<sub>n</sub>: the peak frequency.</>}>
            ζ ≈ ( f<sub>2</sub> − f<sub>1</sub> ) / ( 2 · f<sub>n</sub> )
          </Eq>
          <Figure n={7} title="The half-power method. Increase the damping and watch the width of the peak grow."
            source="PySQA (simulation on this page)." note="The approximation is excellent for low damping (generally up to a few percent) and drifts away as the damping increases.">
            <HalfPowerDemo />
          </Figure>
          <P>
            <strong>2. Single-mode fit.</strong> Around the peak, PySQA fits to the measured FRF the theoretical curve of a single-degree-of-freedom system,
            with the natural frequency and the damping as unknowns (shared by all responses) and a constant term that represents the influence of the neighboring modes.
            This fit uses the points of the whole curve, not just two, so it is more robust to noise and also works when modes are close.
            The <K>Damping ζ (%)</K> value shown in the table is the one from the fit when it converges, and the half-power one otherwise.
          </P>
          <Callout kind="info" title="Exponential window correction">
            In the impact test, the exponential window adds artificial damping. PySQA subtracts this addition (k / ω<sub>n</sub>) from the values shown.
          </Callout>
          <Callout kind="warn" title="When to distrust the damping">
            PySQA adds a warning to the mode when: the peak has few lines (fewer than 3 within the −3 dB width: use a longer block), there is another mode so
            close that the width cannot be measured, or the coherence at the peak is below 0.8.
          </Callout>
        </Section>

        <Section id="m-verificacao" title="Checking against the simulated system" level={3}>
          <P>
            To find out whether PySQA gets it right, a measurement was generated from a simulated system whose modes are known, with measurement noise, and the result was compared
            with the true value. The table shows the true and estimated frequencies and damping, both with random noise and with nine hammer hits (with the exponential window correction).
          </P>
          <ModesCheckTable />
          <p className="text-[12px] text-muted max-w-[72ch]">
            Source: PySQA (own calculation). Measurement of 240 s of random noise (8,192-sample block at 2,048 Hz, 0.25 Hz resolution) and of 40 s with nine hits. The differences in frequency are below 0.02 Hz,
            and those in damping from the fit are at most 3.5% of the true value (in the worst mode).
          </p>
          <Callout kind="tip">
            True values are not known in a real measurement. As a check, repeat the measurement, compare H1 and H2 and see whether the ζ from the fit and the half-power one agree: when they disagree a lot, something
            (noise, close modes, resolution) is getting in the way.
          </Callout>
        </Section>
      </Section>

      <Section id="mdof" title="Multi-degree-of-freedom modal analysis (MDOF)">
          <AccountNote />
        <P>
          Peak picking treats each mode on its own. With close modes, several responses and several references, the way is to fit <strong>a model of all modes at once</strong>
          to all FRFs. The <K>Modal (MDOF)</K> view does it in three steps: the stabilization diagram finds the poles, you choose the physical poles and PySQA computes the mode shapes.
        </P>
        <Section id="mdof-entradas" title="One or several inputs" level={3}>
          <P>
            Mark every force channel as <K>Input</K>. With one input, each FRF is estimated as before. With two or more (for example two shakers driven by independent noise),
            PySQA uses the multiple-input H1 estimator <Cite ids={['bendat2010']} />, which separates the contribution of each force to each response:
          </P>
          <Eq n={6} where={<>G<sub>xx</sub>(f): cross-spectral matrix of the inputs; g<sub>xy</sub>(f): cross spectra between the inputs and the response y; H<sub>y</sub>(f): the FRFs of response y, one per input.</>}>
            H<sub>y</sub>(f) = G<sub>xx</sub>(f)<sup>−1</sup> · g<sub>xy</sub>(f)
          </Eq>
          <P>
            The coherence shown becomes the <strong>multiple coherence</strong> of each response (the share of the response explained by all forces together).
            When the forces resemble each other, G<sub>xx</sub> is ill-conditioned and PySQA warns: use independent signals in each shaker.
            With several inputs the estimator is always H1, and impact averaging does not apply. UFF files with measured FRFs carry the point and reference of each curve
            and build the same matrix with nothing to mark. With one fixed response and the hammer moved around (<em>roving hammer</em>, one response × N hit points), PySQA uses
            reciprocity (H<sub>pq</sub> = H<sub>qp</sub>): the hit points become the points of the mode shape and the fixed response the one reference, without the limit of 8 references.
            A roving hammer recorded as time records (one file per point, each with its force and the fixed accelerometer) works the same way: mark the force of every file, and
            each response is computed with the force of its own file. With several fixed accelerometers (the same channels in every file, impact averaging) every
            file becomes a point of the shape and every accelerometer a reference: a matrix of N points × M references, fitted as a multi-reference test.
            With UFF records that carry nodes, the UFF export puts each FRF and each shape on the hit point's node (the one of the file's force), with the accelerometer as the reference. A force paired with responses of another file holds only if the files were recorded together, and PySQA says so.
            UFF values are brought to SI (g → m/s², mm → m, lbf → N; the notice says what was converted), and an FRF whose quantity (dataset 58: displacement,
            velocity or acceleration) is not the chosen <K>Response type</K> is converted to it, with a notice.
          </P>
        </Section>
        <Section id="mdof-estabilizacao" title="Stabilization diagram" level={3}>
          <P>
            PySQA fits the right matrix-fraction polynomial model of the pLSCF method (poly-reference least-squares complex frequency-domain, the basis of PolyMAX)
            <Cite ids={['guillaume2003', 'peeters2004']} /> to the FRFs, for every model order from 1 to the <K>Max. order</K> (default 32). Each order gives poles λ, from which
            the natural frequency and the damping follow:
          </P>
          <Eq n={7} where={<>λ: pole (rad/s), with a negative real part; f<sub>n</sub>: natural frequency (Hz); ζ: damping ratio.</>}>
            f<sub>n</sub> = |λ| / 2π, &nbsp; ζ = −Re(λ) / |λ|
          </Eq>
          <P>
            A physical mode comes back at the same place at every order and forms a column in the diagram; poles that move from one order to the next are numerical (noise, leakage).
            Each pole gets a symbol from the previous order: <strong>○ new</strong>; <strong>△ stable frequency</strong> (changes less than 1 %); <strong>□ stable frequency and damping</strong> (less than 5 %);
            <strong> ◇ stable frequency and shape</strong> (MAC of the participation vector above 0.98); <strong>+ stable</strong> (all three). With a single reference, stable frequency and
            damping already count as stable. The light curve behind is the sum of the FRFs; with several references it is the <strong>CMIF</strong> (the singular values of the FRF
            matrix at each line, the largest one solid), and the legend button switches between the two. Two modes at one frequency make one peak in the sum but a peak in two
            curves of the CMIF: when a singular value below the first makes a clear peak (12 dB of prominence, within 25 dB of the first there) where the suggestion has fewer
            poles, a notice gives the frequency.
          </P>
        <Figure n={8} title="Stabilization diagram of a three-mass system. Animate the model order: physical modes form columns; the rest scatters."
          source={<>PySQA (pLSCF computed by its own code on simulated FRFs with 3 % noise); method of <Cite ids={['peeters2004']} />.</>}
          note="One reference, three responses. The dotted lines are the exact frequencies; the amber curve is the sum of the FRFs.">
          <StabilizationDemo />
        </Figure>
          <P>
            PySQA suggests one pole per column: the column is followed from order to order (frequency, damping and, with several references, the participation vector) and must be
            stable in at least 4 orders and in a good share of the orders above where it began. Each candidate is then fitted together with the ones already accepted: it joins only if
            its term explains 20 % to 150 % of the FRFs near its frequency (a pole that explains little is computational; one that goes far past the FRF cancels against a neighbour)
            and is not a second pole inside the half-power band of a mode already accepted (with a like participation and shape, MAC over 0.9, or the same shape,
            MAC over 0.95: with one reference only the shape tells two close modes apart, and both columns of two modes 0.5 % apart join). This fit weights the lines so that every octave counts the same and lines of low coherence
            count little (in a wide band the high modes do not vanish behind the low ones). A pole that explains under 20 % still joins, marked <strong>weak</strong>, when it is stable in
            8 orders or more and explains nearly all the other modes leave around it: a weak mode beside a strong one, with a reliable frequency and shape and a less precise damping.
            When a clear peak of the sum of the FRFs has no suggested pole (most often: the order is low and the poles still move), the notice names the peaks and says what to do:
            raise <K>Max. order</K> or narrow the range; when the peak takes only one or two lines the cause is the resolution and the notice asks for a longer block.
            The <strong>coarse resolution</strong> notice says how many times longer the block should be. The table shows this <K>Contrib.</K> and, on hovering the order, in how many orders the pole was stable.
            Click a pole to choose or remove it; clicking another pole of the same mode (within 0.1 % in frequency) replaces the choice, and <K>Shift</K> + click adds the pole as
            one more mode, for two very close modes.
            Limit the <K>Frequency range</K> to the region of the modes: below and above it the model spends orders on what does not matter.
          </P>
          <P>
            With <K>Auto band and order</K> (on by default), PySQA does this itself. The peaks of the indicator (the sum of the FRFs as mobility, weighted by the coherence: 6 dB of
            prominence within 40 dB of the highest, or 10 dB at any level where the coherence is above 0.5) say where the modes are. The range ends 2 times above the last peak
            when it went beyond 2.5 times (1.5 times when the FRF has more lines than the diagram uses), and the order goes up, if needed, to 4 per mode and reference + 8 + 12 per
            decade spanned, up to 80. Heavily damped modes hardly make a peak: a rise of 1 dB where the coherence is above 0.8 also counts as a peak for the end of the range. With
            the hammer, the range stops where the force spectrum fell 20 dB. A typed end of the range is kept (only the order goes up), and when the range is cut with relevant
            response above, a notice says where and why. The same range holds for the diagram, the fit and the export; a badge shows the range and order used. Turn it off to use
            exactly the range and order chosen.
            With the response turned into receptance, the first lines from 0 Hz are noise divided by ω² and are left out of the modal analysis: the lines with coherence under
            0.5, from 2 to 8. If a peak of the FRFs lies in those lines, a notice gives its frequency and how much longer the block should be.
          </P>
          <P>
            The suggested pole of each column is the one of <strong>the last long stretch where it stands still</strong> (from order to order, under 0.1 % in frequency and 10 % in
            damping): at low orders one pole can stand for two close modes, and at high orders a mode can split and wander; the highest stable stretch is the converged one.
            The screening of the candidates uses the lines near them and stops after 20 s, saying how many columns were not tested. The diagram uses up to 4000 lines: with more, it
            takes 1 line in n, and a mode whose half-power band is narrower than that step is named in a notice (the shape fit uses every line). The diagram, the fit and the UFF
            export use the same compute slot as the metrics: a request waits for the previous one to finish.
          </P>
        </Section>
        <Section id="mdof-formas" title="Mode shapes, MPC and MAC" level={3}>
          <P>
            With the chosen poles, PySQA fits the <strong>residues</strong> of each mode by least squares in the frequency domain (LSFD), with two residual terms
            (mass and stiffness of the modes outside the band) <Cite ids={['peeters2004']} />. The fit runs on the receptance when the response quantity is known, with the same
            per-octave and coherence weights as the suggestion; the error of each FRF is weighted too. With several references, two poles at practically the same place
            (within 5 % of the half bandwidth, ζ·f<sub>n</sub>: <strong>repeated modes</strong>, common in symmetric parts) are told apart by their participation vectors, the PolyMAX way,
            because free residues are ill-conditioned there; so are poles within 30 % of ζ·f<sub>n</sub> when the free fit fails (the two terms cancel or come out with the same
            shape). Residues are free otherwise, close modes included. The shapes of repeated modes come out as a real basis of the plane of the two modes (any combination of them is equally valid). Two poles chosen for one mode (less than a half-power band apart, with like shapes, MAC over 0.9, and one of them explaining little,
            or the same shape, MAC over 0.95; for a pole explaining under 5 %, a MAC over 0.7 is enough) get a notice to remove one.
            Each residue gives the mode shape and the participation factor of each reference:
          </P>
          <Eq n={8} where={<>H<sub>pq</sub>(ω): FRF of point p with reference q; ψ<sub>p</sub>: mode shape at point p; L<sub>q</sub>: participation of reference q; LR, UR: residual terms; * : complex conjugate.</>}>
            H<sub>pq</sub>(ω) = Σ<sub>r</sub> [ ψ<sub>pr</sub> L<sub>qr</sub> / (jω − λ<sub>r</sub>) + ψ*<sub>pr</sub> L*<sub>qr</sub> / (jω − λ*<sub>r</sub>) ] + UR<sub>pq</sub> − LR<sub>pq</sub>/ω²
          </Eq>
          <UL>
            <li><strong>Mode shapes:</strong> the real part of each shape, scaled so its largest component is 1. With no geometry, each bar is one measurement point.</li>
            <li><strong>MPC</strong> (modal phase collinearity) <Cite ids={['pappa1993']} />: 1 for a real mode (all points in phase or in opposition); low values point to a complex or poorly estimated mode.</li>
            <li><strong>MAC</strong> <Cite ids={['allemang2003']} /> between the chosen modes: 1 on the diagonal and near 0 off it. Values above 0.9 off the diagonal point to one mode chosen twice or too few measurement points.</li>
            <li><strong>Measured × synthesized FRF:</strong> the FRF rebuilt from the model, for each response–reference pair. The difference in % is measured near the modes (within 3 half-power bands), where the coherence is above 0.5: it tells about the model. The difference over the whole range, which includes the noise of antiresonances and of the first lines, shows on hover. Where the curves part, a mode is missing.</li>
          </UL>
          <P>
            Notices per mode: a clear peak of the indicator with no pole in the fit (the modes on each side are told their shape may take part of it); complex shapes (MPC under
            0.8) of two modes inside each other's half-power bands (the shapes may be mixed); and MPC under 0.5 for a lightly damped mode (it may be mixed with a mode the model
            lacks, or be a numerical pole). A weak mode joins the suggestion only with an MPC of 0.5 or more.
          </P>
          <Callout kind="info" title="Impact testing">
            The poles and damping values shown already remove the exponential window (λ + k); the shape fit uses the FRFs as measured, with the windowed poles.
          </Callout>
          <P>
            Check: with a simulated three-mass system and two references (exact receptance with 1 % noise), the frequencies are within 0.01 % of the true ones,
            the damping within 0.5 % and the MAC with the exact shapes above 0.9999 (Documentation &gt; Validation, group “Modal analysis (pLSCF)”). The same holds for two modes 2 % apart.
          </P>
        <Figure n={9} title="The three mode shapes of the mass chain, in slow motion."
          source={<>PySQA (computed on this page).</>}
          note="Masses of 1.2, 0.9 and 0.6 kg; exact shapes of the simulated system, largest component 1. Opposite signs vibrate out of phase.">
          <ModeShapeDemo />
        </Figure>
        </Section>
      </Section>

      <Section id="exportacao" title="Export">
        <UL>
          <li><strong>FRF CSV:</strong> one row per frequency, with, for each response, magnitude (dB), phase (°), real part, imaginary part and coherence.</li>
          <li><strong>Modes (CSV)</strong> of the Modal (MDOF) view: frequency, damping, MPC and, for each point, magnitude and phase of the mode shape.</li>
          <li><strong>UFF</strong> of the Modal (MDOF) view: universal file with every FRF of the matrix (dataset 58, as text) and the complex mode shapes of the chosen modes (dataset 55), for other modal analysis programs. Points without a UFF node (WAV and CSV records) are numbered 1, 2, … in +Z; references without one, 1001, 1002, … The export reuses the last fit.</li>
          <li><strong>Modes CSV:</strong> one row per mode: frequency, damping (%) total, from the half-power and from the fit, Q, −3 dB bandwidth, coherence at the peak and level.</li>
        </UL>
      </Section>

      <Section id="limites" title="Limits and good practices">
        <UL>
          <li><strong>Linear, stationary system.</strong> The FRF only describes well systems that respond in proportion to the force and do not change during the measurement. Low coherence across the whole range suggests nonlinearity.</li>
          <li><strong>Resolution versus averages.</strong> The block must be longer than the decay time of the response, and the record must contain many blocks. See Figure 1.</li>
          <li><strong>Leakage.</strong> If the response does not die out within the block, use an exponential window (impact) or more overlap and a Hann window (continuous).</li>
          <li><strong>Clean hits.</strong> Avoid double hits; check the force window. A hard hit excites more high frequencies, a soft one fewer.</li>
          <li><strong>Sensors.</strong> A sensitivity is applied only if you give it under <K>Channel calibration</K>; without one, the FRF is in the units of the file.</li>
          <li><strong>Close modes.</strong> If two peaks merge, the half-power method fails; trust the fit, increase the resolution or use the Modal (MDOF) view, preferably with two references.</li>
          <li><strong>Resolution and damping.</strong> A mode's half-power band is 2·ζ·f<sub>n</sub> wide. With fewer than 4 spectral lines in it (2 with the exponential window of an impact test), leakage widens the peak, the damping comes out high whatever the method and the mode shape loses precision; PySQA warns on the mode and gives the Δf and block needed. A neighbouring mode overlapping the peak is also flagged in peak picking: use the Modal (MDOF) view.</li>
          <li><strong>MDOF analysis.</strong> Up to 64 responses, 8 references and order 80; above 4,000 spectral lines the diagram uses evenly spaced lines (the shape fit uses all of them).</li>
          <li><strong>Server limits.</strong> The server stores a limited number of records per session and reports if they do not fit.</li>
        </UL>
      </Section>

      <Section id="referencias" title="References">
        <Bibliography />
      </Section>
    </article>
  )
}
