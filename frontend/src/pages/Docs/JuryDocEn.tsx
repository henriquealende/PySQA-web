import { Bibliography, Callout, Cite, Eq, Figure, K, P, Section, Table, UL } from './ui'
import { BradleyTerryDemo, HeadphoneCheckDemo, SessionDemo, TriadDemo } from './juryDemos'
import AccountNote from '../../components/account/AccountNote'

export default function JuryDocEn() {
  return (
    <article className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-fg">Listening test</h1>
        <P>
          A listening test (jury test) asks people what they perceive: which of two sounds is more annoying, what rating they would give a sound, how they would
          describe it. PySQA builds the test from the stimuli you have already prepared, runs it with one listener at a time on the lab computer and gives you the
          analysis ready.
        </P>
        <Callout kind="info" title="Everything stays in the browser">
          The test, the sounds and the answers are not sent to the server. They are kept in this browser, on this computer, until you export them. That is why
          the test runs in the lab, on one computer, and not over the internet.
        </Callout>
        <AccountNote body="gate.doc.jury" />
      </header>

      <Section id="visao-geral" title="Overview">
        <P>The <K>Listening test</K> page, in the menu below Audio Preparation, has three tabs:</P>
        <ol className="text-sm text-fg leading-relaxed list-decimal pl-5 flex flex-col gap-1 max-w-[72ch]">
          <li><strong>Build:</strong> stimuli, method and question, order, session (practice, breaks, consent form, questions to the participant) and playback.</li>
          <li><strong>Run:</strong> the listener's code and the <K>Start</K> button, which opens the test full screen, without the app's menu.</li>
          <li><strong>Results:</strong> the scale of each sound, each listener's consistency, the group's agreement and the XLSX and CSV exports.</li>
        </ol>
        <P>
          At the top of the page are the tests saved in this browser, <K>New test</K>, <K>Open .pysqa-teste</K> and <K>Save .pysqa-teste</K>. The .pysqa-teste
          file carries the script and the sounds themselves: opened on another computer it runs exactly the same test. The answers are not in the file.
        </P>
      </Section>

      <Section id="montar" title="Building the test">
        <P>
          <strong>Stimuli.</strong> Pick files from the Post-Processing list (including what Audio Preparation produced) or WAV/FLAC files from the computer. The
          sounds play <strong>as they are</strong>, without normalisation: the level of each file is what the listener hears. The table shows the duration, the
          RMS in dBFS and, with the playback calibration, the level at the ear. The page warns when durations or levels differ a lot, when a sound reaches 0 dBFS,
          when the sampling rates (read from the file header, not from playback, which the browser resamples) differ and when the loudest sound exceeds
          85 dB(A) at the ear; above 100 dB(A) it asks for a confirmation before each session. The listener only sees <K>Sound 1</K>, <K>Sound 2</K>..., never the file name.
        </P>
        <P>
          <strong>Order.</strong> The order of the trials is drawn for each listener, with a seed that goes into the export (the same seed gives the same order).
          In paired comparisons the sound played first (A) is drawn; with <K>Each pair in both orders</K> every pair is presented as A-B and as B-A. In the
          scales, each sound is presented once, twice or three times. When it can be avoided, the same pair or sound never comes twice in a row.
        </P>
        <P>
          <strong>Playback.</strong> Enter the level at the ear of a 0 dBFS sine on your equipment: the same number as in the <K>Level</K> step of Audio
          Preparation. With it, the level of each sound at the ear is
        </P>
        <Eq n={1} where={<>where L<sub>FS</sub> is the level of the 0 dBFS sine (dB SPL) and RMS<sub>dBFS</sub> the RMS of the loudest channel of the sound, dB re full scale (a 0 dBFS sine has an RMS of −3.01 dBFS).</>}>
          L<sub>ear</sub> = L<sub>FS</sub> + RMS<sub>dBFS</sub> + 3.01 dB
        </Eq>
        <P>Without that number the test runs all the same, but the level at the ear is left out of the results. Set the computer volume once, when calibrating, and do not touch it again.</P>
        <P>
          The <K>Headphone</K> field suggests the headphones Audio Preparation knows (the library of measurements and the files you loaded), and a button copies
          the one chosen there. Another model can also be typed. The name goes into the export metadata.
        </P>
        <P>
          <strong>A test with answers is locked.</strong> Changing a stimulus or the question after someone has answered would mix different results. To change
          something, use <K>Copy to edit</K>: the copy is a new test, without answers.
        </P>
      </Section>

      <Section id="metodos" title="The three methods">
        <Table
          head={['Method', 'The listener', 'Result', 'When to use it']}
          widths={['20%', '28%', '30%', '22%']}
          rows={[
            ['Paired comparison', 'hears two sounds (A and B) and picks one: "Which is more annoying?"', 'Bradley–Terry scale, each listener\'s ζ, the group\'s u', 'up to about 10 sounds (n sounds = n(n−1)/2 pairs)'],
            ['Annoyance scale', 'hears one sound and rates it 0 to 10', 'mean, SD and 95 % interval per sound; the group\'s W', 'many sounds, a quick test'],
            ['Semantic differential', 'hears one sound and marks a point from 1 to 7 on pairs of opposite adjectives', 'mean profile of each sound on each pair; W per pair', 'understanding why a sound annoys'],
          ]}
        />
        <P>
          The default question is about annoyance, in line with SIL and the annoyance models of Batch; the paired comparison also offers preference and
          pleasantness. The 0 to 10 scale is modelled on the numeric scale of ISO/TS 15666 <Cite ids={['iso15666']} /> (made for long-term annoyance surveys, not lab stimuli), with editable end labels ("not at all" and
          "extremely"). The semantic differential <Cite ids={['osgood1957']} /> comes with five pairs (quiet–loud, smooth–rough, dull–sharp, steady–fluctuating,
          pleasant–unpleasant) that you can change.
        </P>
      </Section>

      <Section id="aplicar" title="Running it">
        <P>In the Run tab, type the listener's code (P01, P02... is suggested) and click <K>Start</K>. The listener goes through:</P>
        <Figure n={1} title="The listener’s path, step by step. Play it or click a stage."
          source={<>PySQA.</>}
          note="The optional steps only appear when the researcher turns them on.">
          <SessionDemo />
        </Figure>
        <ol className="text-sm text-fg leading-relaxed list-decimal pl-5 flex flex-col gap-1 max-w-[72ch]">
          <li><strong>Consent form</strong>, with the text you wrote. Only those who agree continue.</li>
          <li><strong>Optional questions:</strong> age band and known hearing problems, if the test asks. No name or contact.</li>
          <li>
            <strong>Reference sound:</strong> a 1 kHz tone as loud, in dB(A), as the loudest sound of the test (never above −3 dBFS). It is the most the test asks of the
            ear, so this is the moment to say it is uncomfortable. With the calibration, the screen tells the researcher this tone's level at the ear.
          </li>
          <li>
            <strong>Headphone check</strong> <Cite ids={['woods2017']} />: six rounds of three 200 Hz tones (at the peak of the reference sound), one 6 dB softer and one with the channels in
            antiphase. Over headphones the soft one is the softest; over loudspeakers the antiphase one cancels in the air and seems softest. Five right
            answers pass. Every attempt is recorded (a retry does not erase a fail: Results shows, for example, <K>0/6 → 5/6</K>) and, on a fail, the
            screen asks to call the researcher; nobody is excluded.
          </li>
          <li>
            <strong>Hearing every sound</strong> (option of step 4, on in new tests): the listener hears each sound once, in a random order, with the question on
            the screen and nothing to answer. The whole range is known before the first answer. The numbers shown are the position in the draw, not the sound.
          </li>
          <li><strong>Practice:</strong> the practice trials (0 to 5) do not count. Their sounds are drawn without repeating while there are new ones.</li>
          <li>
            <strong>Trials.</strong> In paired trials the answer opens once A and B have played to the end (the A and B keys play them too). In the scales the
            sound plays by itself and can be repeated. The response time counts from the moment the answer opens. There is a break every N trials if you ask for one.
          </li>
          <li><strong>End:</strong> "Thank you". Answers are saved after every trial; an interrupted test shows as unfinished and can be resumed.
            If the browser refuses the write (storage full or blocked), a notice appears on the listener's own screen with a <K>Download answers</K> button;
            closing while the write still fails downloads the answers as a <K>.pysqa-respostas</K> file.
            Below the thank-you, in smaller type, a line for the researcher confirms that the answers were saved and offers <K>Next listener</K> (back to Apply
            with the next code) and <K>See results</K>; on closing, a notice confirms the saved session and how many trials it has.
            With a <K>Researcher code</K> set when building the test (step 4), every way out of the listener's screen (<K>Stop</K>, <K>Close</K>,
            <K>Next listener</K>, <K>See results</K>) asks for it, so a listener does not open the results by mistake. It prevents slips, it is not
            protection: it is kept in the test and in the <K>.pysqa-teste</K> file unencrypted.</li>
        </ol>
        <Figure n={2} title="Why the headphone check works. Switch the output and see which tone sounds weakest."
          source={<>Adapted from <Cite ids={['woods2017']} />.</>}
          note="Bar heights: perceived level, schematic.">
          <HeadphoneCheckDemo />
        </Figure>
      </Section>

      <Section id="resultados" title="Results and statistics">
        <h3 className="text-base font-semibold text-fg">Paired comparison</h3>
        <P>The Bradley–Terry model <Cite ids={['bradley1952']} /> gives each sound i a strength p<sub>i</sub> such that the probability of i being chosen over j is</P>
        <Eq n={2} where={<>with Σ p<sub>i</sub> = 1. The strengths are estimated by maximum likelihood from every choice of the listeners in the analysis, with Hunter's MM algorithm <Cite ids={['hunter2004']} />.</>}>
          P(i &gt; j) = p<sub>i</sub> / (p<sub>i</sub> + p<sub>j</sub>)
        </Eq>
        <Figure n={3} title="The Bradley–Terry model: the strengths of two sounds become a probability of choice."
          source={<>PySQA (Equation 2 on this page); model of <Cite ids={['bradley1952']} />.</>}
          note="Only the ratio of the strengths matters: 6 against 3 is the same as 2 against 1.">
          <BradleyTerryDemo />
        </Figure>
        <P>
          The 95 % interval of each p<sub>i</sub> comes from 1000 resamples of the listeners with replacement (percentile bootstrap <Cite ids={['efron1993']} />);
          it needs at least 3 listeners and measures the variation between people, not only between choices. With few listeners the percentile bootstrap is
          too narrow: in simulation the "95 %" interval covers the true value about 70–80 % of the time with 3 listeners, 80–86 % with 5, 85–89 % with 10 and
          92–93 % with 20 to 30. Below 20 listeners the column reads <K>≈95 % CI (indicative)</K>, with a notice. When every listener chose the same way in a
          pair, the resamples do not vary: those sounds get no interval (—), with a notice, instead of a zero-width one.
        </P>
        <P>
          When a sound wins (or loses) every comparison it was in, the maximum-likelihood estimate does not exist <Cite ids={['hunter2004']} />: p<sub>i</sub>
          would drift to 1 (or 0) with the iterations. The page detects it (the graph of wins is not strongly connected), warns, and adds half a win to each side
          of every compared pair before estimating; the estimate and the bootstrap use the same estimator, and every sound gets p<sub>i</sub> &gt; 0 (in Batch
          too). Groups of sounds never compared with each other (unfinished sessions) are flagged as well.
        </P>
        <P>
          The <strong>consistency of each listener</strong> is Kendall's coefficient ζ <Cite ids={['kendall1940']} />, on the first presentation of each pair. A
          circular triad is a choice like A &gt; B, B &gt; C and C &gt; A. With a<sub>i</sub> the number of times sound i was chosen and n sounds:
        </P>
        <Eq n={3} where={<>c<sub>max</sub> = (n³ − n)/24 for odd n and (n³ − 4n)/24 for even n. ζ = 1: no circular triad; ζ = 0: the most possible.</>}>
          c = n(n − 1)(2n − 1)/12 − ½ Σ a<sub>i</sub>² ,&nbsp;&nbsp; ζ = 1 − c / c<sub>max</sub>
        </Eq>
        <Figure n={4} title="The circular triad. Swap the choices and see when they contradict one another."
          source={<>After <Cite ids={['kendall1940']} />.</>}
          note="With more sounds ζ compares the number of circular triads with the largest possible.">
          <TriadDemo />
        </Figure>
        <P>
          ζ alone cannot separate a random chooser from a consistent listener when there are few sounds: someone choosing at random makes no circular triad
          75 % of the time with 3 sounds, 38 % with 4 and 12 % with 5. So the table also shows <K>p (random)</K>, the probability that a random chooser has this few
          circular triads (Kendall and Babington Smith's test <Cite ids={['kendall1940']} />; distribution by simulating 20 000 random listeners, checked against
          the exact enumeration up to 7 sounds). From 6 sounds a listener with p above 0.10 is flagged too; with fewer than 6 sounds the page says that
          consistency cannot be checked.
          Listeners with ζ below 0.5 (or p above 0.10) are <strong>flagged</strong>, not excluded: you decide. <K>Leave out the flagged</K> redoes the analysis without them, and
          each listener has an <K>In the analysis</K> box. With <K>Each pair in both orders</K> the table also shows the share of pairs answered the same way both
          times, and the column <K>Choices of the first sound (A)</K> shows whether someone tends to pick the same side (0.5 = no bias), with an
          exact binomial test against 0.5: below p = 0.05 the value is shown beside it. The line under the scale does the same with every choice of the group.
        </P>
        <P>The <strong>agreement of the group</strong> is Kendall's u <Cite ids={['kendall1940']} /> on the first presentation of each pair, with m listeners and a<sub>ij</sub> the number of listeners who preferred i to j:</P>
        <Eq n={4} where={<>u = 1: everyone chose alike; the minimum is −1/(m − 1) for even m and −1/m for odd m.</>}>
          u = 2 Σ<sub>i≠j</sub> C(a<sub>ij</sub>, 2) / [ C(m, 2) · C(n, 2) ] − 1
        </Eq>
        <P>
          The <strong>p of u</strong> is the probability of the same agreement or more if everyone chose at random (the test of Kendall and Babington Smith
          <Cite ids={['kendall1940']} />). It is exact, from the distribution of Σ C(a<sub>ij</sub>, 2); with many listeners and many sounds it uses the chi-square approximation. A small p
          says the group did not choose at random, not that it agrees much: that is u itself.
        </P>

        <h3 className="text-base font-semibold text-fg mt-2">Scale and semantic differential</h3>
        <P>
          For each sound, first each listener's mean (over the repeats), then the mean, SD and Student 95 % interval across listeners. The agreement is Kendall's
          W <Cite ids={['kendall1939']} />, with the tie correction, over the listeners who rated every sound:
        </P>
        <Eq n={5} where={<>R<sub>i</sub> is the rank sum of sound i, S = Σ (R<sub>i</sub> − R̄)², and T<sub>j</sub> = Σ (t³ − t) over the groups of t tied ratings of listener j. W goes from 0 (no agreement) to 1.</>}>
          W = 12 S / [ m²(n³ − n) − m Σ T<sub>j</sub> ]
        </Eq>
        <P>
          <strong>Friedman's test</strong> <Cite ids={['friedman1937']} /> uses the same W: χ² = m (n − 1) W, with n − 1 degrees of freedom and m listeners who rated every sound. A p below
          0.05 says the sounds were rated differently; it does not say which pairs differ. With few listeners the approximation is conservative.
          Student's interval does not know the ends of the scale; when it goes past them it is cut at the end of the scale and marked with *.
        </P>
        <P>With repeats, each listener gets the mean difference between the ratings given to the same sound. The formulas are checked against scipy in <K>dev-tests/test_jury.js</K>.</P>
        <P>
          To relate the scores to the metrics, take them to the <K>Batch</K>: the <K>Jury and regression</K> panel reads this test, matches each sound with its file, fits the
          regression of the scores on the chosen metrics and saves the equation as your own model (see Post-Processing, section “Jury and regression”).
        </P>
      </Section>

      <Section id="dados" title="Data, ethics and files">
        <UL>
          <li>The listener is identified only by the code. The consent form and the questions are your texts; PySQA asks for nothing else.</li>
          <li>A test with people needs the approval of your institution's ethics committee, and the data must be kept as data protection law requires. That is the researcher's responsibility.</li>
          <li>
            The answers stay in this computer's browser (IndexedDB); the page asks the browser for persistent storage and warns when it was not granted.
            Clearing the browser data deletes them: at the end of each session use <K>Save answers</K> (a <K>.pysqa-respostas</K> file), which
            <K>Open answers</K> reads again here or on another computer with the same test, joining the sessions. The file is accepted only by an
            identical test: the same sounds in the same order, question, scale ends, adjectives and design (each pair in both orders, number of presentations);
            an edited copy with its sounds reordered is refused even with the same identifier. The button is there on a test with no answers yet too, which is
            the case on another computer. Opened in a copy of the test, the file gives the sessions identifiers of their own: the original keeps its sessions.
            If the same listener code appears in two sessions (two computers that both started at P01), the page says so and the exports carry the
            <K>Session</K> column that tells the people apart.
          </li>
          <li>Listener exclusions (the <K>In the analysis</K> box) are saved with the answers and apply to Results, the exports and Batch.</li>
          <li>
            <strong>XLSX</strong> (made in the browser): sheets Results, Choice matrix (paired), Listeners, Answers (one row per answer, with its time) and
            Metadata (PySQA version, date, method, question, sounds with levels, calibration, headphone, each listener's seed, consent form). <strong>CSV</strong>:
            the answers, with the metadata on lines starting with <K>#</K>. Both exports carry every session, unfinished ones too, with the status of each.
          </li>
        </UL>
      </Section>

      <Section id="limites" title="Limits of this version">
        <UL>
          <li>Lab only: one computer, one listener at a time. Collecting over the internet would need a server with a database, accounts and a data policy.</li>
          <li>No multi-stimulus (MUSHRA-like), adaptive methods, principal component analysis or repeated-measures ANOVA.</li>
          <li>The level at the ear depends on the computer volume staying as calibrated; PySQA cannot read the system volume.</li>
          <li>A <K>.pysqa-teste</K> file is checked field by field when opened; a test corrupted in the browser is named and does not stop the others from opening.</li>
        </UL>
      </Section>

      <Section id="referencias" title="References">
        <Bibliography />
      </Section>
    </article>
  )
}
