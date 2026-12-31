// Listening test (Teste de júri): trial schedule, test file checks, analysis and the browser XLSX writer.
// Run from frontend/: node ../dev-tests/test_jury.js. The reference numbers were computed with scipy, outside the code under test:
//  - Bradley-Terry: maximum likelihood by scipy.optimize.minimize (BFGS) on the log-strengths, normalised to sum 1;
//  - Student quantiles: scipy.stats.t.ppf(0.975, df);
//  - Kendall's W with ties: 12 S / (m^2 (n^3 - n) - m sum(t^3 - t)) with scipy.stats.rankdata.
const { loadTs, check, close, done } = require('./ts_load')
const M = loadTs('pages/Jury/model.ts')
const S = loadTs('pages/Jury/juryStats.ts')
const X = loadTs('utils/xlsxLite.ts')

const stim = (k) => Array.from({ length: k }, (_, i) => ({ id: `s${i}`, name: `s${i}.wav`, mime: 'audio/wav', data: '', durationS: 4, sampleRate: 48000, channels: 1, rmsDbfs: -20, peakDbfs: -10 }))
const key = (t) => t.kind === 'pair' ? `${Math.min(t.a, t.b)}-${Math.max(t.a, t.b)}` : `${t.s}`

// ── Schedule ────────────────────────────────────────────────────────────────
{
  const test = { method: 'paired', bothOrders: false, presentations: 1, stimuli: stim(6), training: 2 }
  const tr = M.buildTrials(test, 7)
  const counted = tr.filter((t) => !t.training)
  check('paired: every pair once (6 sounds = 15 pairs)', counted.length === 15 && new Set(counted.map(key)).size === 15)
  check('paired: the practice trials come first and do not count', tr.slice(0, 2).every((t) => t.training) && tr.length === 17)
  check('paired: countedTrials agrees', M.countedTrials(test) === 15)
  check('paired: same seed, same order', JSON.stringify(M.buildTrials(test, 7)) === JSON.stringify(tr))
  check('paired: another seed, another order', JSON.stringify(M.buildTrials(test, 8)) !== JSON.stringify(tr))
  const sides = []
  for (let seed = 1; seed <= 40; seed++) M.buildTrials(test, seed).filter((t) => !t.training).forEach((t) => sides.push(t.a < t.b))
  const share = sides.filter(Boolean).length / sides.length
  check('paired: the A/B side is drawn (about half each way)', share > 0.4 && share < 0.6, share)
  const both = M.buildTrials({ ...test, bothOrders: true, training: 0 }, 3)
  const orders = new Set(both.map((t) => `${t.a}>${t.b}`))
  check('paired, both orders: 30 trials, each ordered pair once', both.length === 30 && orders.size === 30)
  check('paired, both orders: never the same pair twice in a row', both.every((t, i) => i === 0 || key(t) !== key(both[i - 1])))
  const sc = M.buildTrials({ method: 'scale', bothOrders: false, presentations: 2, stimuli: stim(5), training: 0 }, 11)
  check('scale: each sound twice', sc.length === 10 && [0, 1, 2, 3, 4].every((s) => sc.filter((t) => t.s === s).length === 2))
  check('scale: never the same sound twice in a row', sc.every((t, i) => i === 0 || t.s !== sc[i - 1].s))
}

// ── Test file and helpers ───────────────────────────────────────────────────
{
  const good = { format: 'pysqa-jury', formatVersion: 1, id: 'test-1', method: 'paired', question: 'q', stimuli: stim(2).map((s) => ({ ...s, data: 'AA==' })), adjectives: [] }
  check('a valid test file passes', 'test' in M.validateTest(good))
  check('another format is refused', 'errors' in M.validateTest({ ...good, format: 'x' }))
  check('a newer format version is refused', 'errors' in M.validateTest({ ...good, formatVersion: 99 }))
  check('paired needs two sounds', 'errors' in M.validateTest({ ...good, stimuli: good.stimuli.slice(0, 1) }))
  check('semantic needs adjective pairs', 'errors' in M.validateTest({ ...good, method: 'semantic' }))
  check('participant codes: next free one', M.nextParticipant(['P01', 'P03']) === 'P02' && M.nextParticipant([]) === 'P01')
  check('ear level: a full-scale sine (RMS -3.01 dB) reads the calibration level', close(M.earLevel({ fsDbSpl: 100 }, { rmsDbfs: 20 * Math.log10(Math.SQRT1_2) }), 100, 1e-9))
  check('ear level: none without calibration', M.earLevel({ fsDbSpl: null }, { rmsDbfs: -20 }) === null)
}

// ── Analysis ────────────────────────────────────────────────────────────────
{
  const W = [[0, 7, 8, 9], [3, 0, 6, 8], [2, 4, 0, 5], [1, 2, 5, 0]]
  const ref = [0.5615857502963673, 0.23607282773204274, 0.11923590652341391, 0.083105515448176]
  const bt = S.bradleyTerry(W)
  check('Bradley-Terry = maximum likelihood (scipy)', bt.every((v, i) => close(v, ref[i], 1e-6)), JSON.stringify(bt))
  check('Student t quantiles (scipy)', close(S.tQuantile(0.95, 1), 12.706204736174694, 1e-6) && close(S.tQuantile(0.95, 4), 2.7764451051977934, 1e-9) && close(S.tQuantile(0.95, 11), 2.200985160091639, 1e-9))
  // A cycle 0>1>2>0 and a sound that loses to all: one circular triad of at most 2 (n = 4) -> zeta = 0.5
  const cyc = [[0, 1, 0, 1], [0, 0, 1, 1], [1, 0, 0, 1], [0, 0, 0, 0]]
  const z = S.kendallZeta(4, cyc)
  check('Kendall zeta: one circular triad of 4 sounds = 0.5', z && z.triads === 1 && close(z.zeta, 0.5))
  const order = [[0, 1, 1, 1], [0, 0, 1, 1], [0, 0, 0, 1], [0, 0, 0, 0]]
  check('Kendall zeta: a transitive set = 1', close(S.kendallZeta(4, order).zeta, 1))
  check('Kendall zeta: a missing pair gives none', S.kendallZeta(4, [[0, 1, 1, 0], [0, 0, 1, 1], [0, 0, 0, 1], [0, 0, 0, 0]]) === null)
  const rev = order.map((r, i) => r.map((_, j) => order[j][i]))
  check('Kendall u: two listeners who agree = 1', close(S.kendallU(4, [order, order]), 1))
  check('Kendall u: two listeners who disagree on everything = -1', close(S.kendallU(4, [order, rev]), -1))
  check('Kendall W with ties (scipy rankdata)', close(S.kendallW([[1, 2, 3, 4], [2, 1, 3, 3], [1, 3, 2, 4]]), 0.7241379310344828, 1e-12))

  // Two fictional listeners of a paired test: P01 orders 0 > 1 > 2 > 3 and repeats it; P02 has a cycle
  const ans = (pairs) => pairs.map(([a, b, v], i) => ({ trial: i, stimuli: [a, b], training: false, value: v, rtMs: 900, at: '' }))
  const p1 = { id: 'x1', testId: 't', participant: 'P01', answers: [{ trial: 0, stimuli: [3, 2], training: true, value: 3, rtMs: 1, at: '' }, ...ans([[0, 1, 0], [2, 0, 0], [1, 2, 1], [3, 0, 0], [1, 3, 1], [2, 3, 2], [1, 0, 0], [0, 2, 0]])] }
  const p2 = { id: 'x2', testId: 't', participant: 'P02', answers: ans([[0, 1, 0], [1, 2, 1], [2, 0, 2], [0, 3, 0], [1, 3, 1], [2, 3, 2]]) }
  const r = S.analyzePaired(4, [p1, p2])
  check('paired: practice trials are left out of the counts', r.wins[3][2] === 0)
  check('paired: zeta of each listener (1 and 0.5)', close(r.perListener[0].zeta, 1) && close(r.perListener[1].zeta, 0.5))
  check('paired: a repeated pair answered the same way = agreement 1', r.perListener[0].repeatAgreement === 1 && r.perListener[1].repeatAgreement === null)
  check('paired: zeta below 0.5 is flagged, 0.5 is not', !r.perListener[1].flagged && S.ZETA_FLAG === 0.5)
  check('paired: scale sums to 1 and puts sound 0 first', close(r.scale.reduce((s, v) => s + v, 0), 1, 1e-9) && r.scale[0] === Math.max(...r.scale))
  check('paired: no interval below 3 listeners', r.ci.every((c) => c === null))
  const r1 = S.analyzePaired(4, [p1, p2], (s) => s.participant === 'P01')
  check('paired: excluding a listener changes the counts', r1.listeners === 1 && r1.wins[2][0] === 0)
  const r3 = S.analyzePaired(4, [p1, p2, { ...p1, id: 'x3', participant: 'P03' }], undefined, 200)
  check('paired: bootstrap interval with 3 listeners contains the estimate', r3.ci.every((c, i) => c && c[0] <= r3.scale[i] + 1e-9 && c[1] >= r3.scale[i] - 1e-9))

  // Scale: P01 rates sound 0 twice (6 and 8), P02 once each
  const single = (rows) => rows.map(([s, v], i) => ({ trial: i, stimuli: [s], training: false, value: v, rtMs: 1, at: '' }))
  const q1 = { id: 'y1', participant: 'P01', answers: single([[0, 6], [1, 2], [0, 8], [2, 5]]) }
  const q2 = { id: 'y2', participant: 'P02', answers: single([[0, 9], [1, 3], [2, 4]]) }
  const rr = S.analyzeRatings(3, [q1, q2], S.scalePick)
  check('scale: mean of the listeners\' means (sound 0: (7 + 9)/2 = 8)', close(rr.perStimulus[0].mean, 8))
  check('scale: 95 % interval with 2 listeners (t = 12.706)', close(rr.perStimulus[0].ci[1] - 8, 12.706204736174694, 1e-6))   // SD of (7, 9) = √2, half-width = t·√2/√2
  check('scale: repeat difference of P01 = 2, none for P02', rr.repeatDiff[0] === 2 && rr.repeatDiff[1] === null)
  check('scale: W = 1 when both order the sounds alike', close(rr.w, 1))
  const sem = [{ id: 'z', participant: 'P01', answers: [{ trial: 0, stimuli: [0], training: false, value: [2, 6], rtMs: 1, at: '' }] }]
  check('semantic: one value per adjective pair', S.analyzeRatings(1, sem, S.adjectivePick(1)).perStimulus[0].mean === 6)
}

// ── Significance (#331): reference values by scipy.stats and by listing every possible set of choices ──
{
  const U = loadTs('utils/stats.ts')
  const near = (a, b) => Math.abs(a / b - 1) < 1e-9
  check('chi-square tail (scipy)', near(U.chi2Sf(3.84, 1), 0.05004352124870519) && near(U.chi2Sf(0.5, 3), 0.9188914116546758) && near(U.chi2Sf(80, 45.7), 0.0012734514078860941) && near(U.chi2Sf(200, 50), 7.857610724654791e-20) && U.chi2Sf(0, 4) === 1,
    [U.chi2Sf(3.84, 1), U.chi2Sf(80, 45.7), U.chi2Sf(200, 50)].join())
  check('binomial against 1/2 (scipy)', near(U.binomialHalfP(12, 15), 0.03515625) && near(U.binomialHalfP(3, 10), 0.34375) && near(U.binomialHalfP(130, 276), 0.3666096709216109) && U.binomialHalfP(5, 10) === 1)
  // 3 sounds: the sum of agreeing pairs of listeners in every one of the 8^m sets of choices
  const uOf = (sigma, m) => (2 * sigma) / (3 * m * (m - 1) / 2) - 1
  const p = (sigma, m) => S.agreementP(3, m, uOf(sigma, m)).p
  check('p of u, 3 listeners (every set of choices listed)', close(p(9, 3), 0.015625) && close(p(7, 3), 0.15625) && close(p(5, 3), 0.578125) && close(p(3, 3), 1))
  check('p of u, 4 listeners (every set of choices listed)', close(p(18, 4), 0.001953125) && close(p(15, 4), 0.025390625) && close(p(10, 4), 0.330078125) && close(p(6, 4), 1))
  const a = S.agreementP(8, 20, 0.05, 'exact').p, b = S.agreementP(8, 20, 0.05, 'chi2').p
  check('p of u: the chi-square approximation meets the exact one with 20 listeners', Math.abs(Math.log(a / b)) < 0.3 && a < 0.01, `${a} ${b}`)
  const big = S.agreementP(24, 100, 0.01)
  check('p of u: a large test uses the approximation and answers', big && !big.exact && big.p > 0 && big.p < 1, JSON.stringify(big))

  const rate = (rows, id) => ({ id, participant: id, answers: rows.map((v, s) => ({ trial: s, stimuli: [s], training: false, value: v, rtMs: 1, at: '' })) })
  const fr = S.analyzeRatings(4, [rate([1, 2, 3, 4], 'a'), rate([2, 1, 3, 3], 'b'), rate([1, 3, 2, 4], 'c')], S.scalePick)
  check('W: Friedman with ties (scipy.stats.friedmanchisquare)', near(fr.wTest.chi2, 6.517241379310349) && near(fr.wTest.p, 0.08898502094740217) && fr.wTest.df === 3, JSON.stringify(fr.wTest))
  const two = [rate([5, 9], 'a'), rate([6, 10], 'b')]
  const cut = S.analyzeRatings(2, two, S.scalePick, undefined, S.SCALE_RANGE).perStimulus, open = S.analyzeRatings(2, two, S.scalePick).perStimulus
  check('Student interval cut at the ends of the 0-10 scale, and said so', cut[1].ci[1] === 10 && cut[0].ci[0] === 0 && cut[1].ciCut && open[1].ci[1] > 10 && !open[1].ciCut, JSON.stringify(cut))

  // a listener who always takes the first sound, and one who does not
  const choose = (id, f) => { const ans = []; let k = 0; for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) { const [x, y] = k++ % 2 ? [i, j] : [j, i]; ans.push({ trial: k, stimuli: [x, y], training: false, value: f(x, y), rtMs: 1, at: '' }) } return { id, participant: id, answers: ans } }
  const r = S.analyzePaired(6, [choose('first', (x) => x), choose('order', (x, y) => Math.max(x, y))], undefined, 0)
  check('side tendency: always the first sound in 15 pairs, p = 2/2^15; choosing by the sound, none', close(r.perListener[0].firstSideP, 2 / 2 ** 15, 1e-12) && r.perListener[1].firstSideP > 0.5 && r.side.n === 30 && r.side.first === 15 + Math.round(15 * r.perListener[1].firstSide), JSON.stringify(r.side))
}

// ── Hearing every sound first (#329), levels and tones (#330) ──
{
  const base = { method: 'paired', bothOrders: false, presentations: 1, stimuli: stim(8), training: 4 }
  let whole = true, distinct = true, single = true
  for (let seed = 1; seed <= 200; seed++) {
    const pr = M.buildTrials(base, seed).slice(0, 4)
    if (new Set(pr.flatMap((t) => [t.a, t.b])).size !== 8) whole = false
    for (const t of M.buildTrials({ ...base, stimuli: stim(3), training: 5 }, seed)) if (t.a === t.b) distinct = false
    if (new Set(M.buildTrials({ ...base, method: 'scale', training: 5 }, seed).slice(0, 5).map((t) => t.s)).size !== 5) single = false
  }
  check('practice draws without replacement: 4 pairs of 8 sounds show all 8, 5 ratings show 5', whole && single)
  check('practice: a pair is always two different sounds', distinct)
  const o = M.familiarOrder(8, 7)
  check('familiarisation: every sound once, drawn by the seed of the listener', [...o].sort().join() === '0,1,2,3,4,5,6,7' && M.familiarOrder(8, 7).join() === o.join() && M.familiarOrder(8, 8).join() !== o.join())
  const file = { format: 'pysqa-jury', formatVersion: 1, id: 't', method: 'paired', question: 'q', stimuli: stim(2).map((s) => ({ ...s, data: 'AA==' })) }
  check('a test file of an earlier version has no familiarisation; a wrong type is refused', M.validateTest(file).test.familiarize === false && 'errors' in M.validateTest({ ...file, familiarize: 1 }))
  check('its time enters the estimate', M.estimateMinutes({ ...base, adjectives: [], familiarize: true }) > M.estimateMinutes({ ...base, adjectives: [] }))

  const L = loadTs('pages/Jury/stimulusLevels.ts')
  const nominal = { 63: -26.2, 125: -16.1, 1000: 0, 4000: 1.0 }
  const FS = 48000, sine = (f, amp, sec, fs = FS) => Float32Array.from({ length: Math.round(sec * fs) }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / fs))
  for (const [f, a] of Object.entries(nominal)) {
    const m = L.measureStimulus([sine(+f, 0.1, 4)], FS)
    check(`A-weighted level of a ${f} Hz sine at -20 dBFS (IEC 61672-1: ${a} dB)`, Math.abs(m.rmsDbfsA + 23.01 - a) < 0.4 && Math.abs(m.rmsDbfs + 23.01) < 0.01, JSON.stringify(m))
  }
  // a 125 ms burst of 1 kHz every 2 s: its maximum is the level of the burst, 12 dB above the RMS of the file
  const burst = sine(1000, 0.5, 8); burst.forEach((_, i) => { if ((i % (2 * FS)) >= FS / 8) burst[i] = 0 })
  const b = L.measureStimulus([burst], FS)
  check('impulsive sound: the 125 ms maximum is 12 dB above the RMS', Math.abs(b.maxDbfsA - b.rmsDbfsA - 12.04) < 0.3 && Math.abs(b.maxDbfsA + 9.03) < 0.3, JSON.stringify(b))
  const as = (m) => ({ ...stim(1)[0], ...m })
  check('exposure uses that maximum: 83 dB of RMS and 95 dB(A) in the bursts gives the warning', (() => { const r = M.levelRisk({ fsDbSpl: 101, stimuli: [as(b)] }); return r.warn && r.unit === 'dB(A)' && Math.abs(r.maxDb - 95) < 0.5 })())
  check('a sound that starts at its full level is told; with 10 ms ramps it is not', (() => {
    const x = sine(997, 0.5, 1).map((_, i) => 0.5 * Math.cos(i / 7)), y = x.map((v, i) => v * Math.min(1, i / 480, (x.length - 1 - i) / 480))
    return L.measureStimulus([x], FS).edgeDb > L.EDGE_WARN_DB && L.measureStimulus([y], FS).edgeDb < L.EDGE_WARN_DB })())
  check('silence is a number, so the test file stays valid', L.measureStimulus([new Float32Array(100)], FS).rmsDbfs === -200)
  const hum = as(L.measureStimulus([sine(50, 0.5, 2)], FS)), soft = as(L.measureStimulus([sine(1000, 0.01, 2)], FS))
  check('reference tone: as loud in dB(A) as the loudest sound (a -40 dBFS tone gives -40, a 50 Hz hum at -6 gives -36)', Math.abs(M.referenceDbfs({ stimuli: [soft] }) + 40) < 0.2 && Math.abs(M.referenceDbfs({ stimuli: [hum, soft] }) + 36.3) < 0.5, [M.referenceDbfs({ stimuli: [soft] }), M.referenceDbfs({ stimuli: [hum, soft] })].join())
  check('reference tone: never above -3 dBFS, and at most -20 for sounds of an older file', M.referenceDbfs({ stimuli: [as({ rmsDbfsA: 0 })] }) === -3 && M.referenceDbfs({ stimuli: [as({ rmsDbfs: -10 })] }) === -20)
}

// ── XLSX writer ─────────────────────────────────────────────────────────────
{
  check('CRC-32 of "123456789" = cbf43926', X.crc32(new TextEncoder().encode('123456789')) === 0xcbf43926)
  check('column names A, Z, AA, AZ, BA', ['A', 'Z', 'AA', 'AZ', 'BA'].join() === [0, 25, 26, 51, 52].map(X.columnName).join())
  check('sheet names: forbidden characters, 31 characters, unique', JSON.stringify(X.sheetNames(['a/b', 'x'.repeat(40), 'A/B'])) === JSON.stringify(['a b', 'x'.repeat(31), 'A B (2)']))
  const bytes = X.buildXlsx([{ name: 'Dados', rows: [['Som', 'Valor'], ['ação <&>', 1.5], [null, -2]] }])
  check('XLSX starts with a ZIP header and ends with the directory end', bytes[0] === 0x50 && bytes[1] === 0x4b && new DataView(bytes.buffer).getUint32(bytes.length - 22, true) === 0x06054b50)
  const text = new TextDecoder().decode(bytes)
  check('XLSX escapes text and keeps numbers as numbers', text.includes('ação &lt;&amp;&gt;') && text.includes('<v>1.5</v>') && text.includes('<v>-2</v>'))
  if (process.env.JURY_XLSX_OUT) require('fs').writeFileSync(process.env.JURY_XLSX_OUT, bytes)
}
// ── Texts ───────────────────────────────────────────────────────────────────
{
  const fs = require('fs'), path = require('path')
  const pt = loadTs('i18n/locales/pt/jury.ts').default, en = loadTs('i18n/locales/en/jury.ts').default
  const diff = [...Object.keys(pt).filter((k) => !(k in en)), ...Object.keys(en).filter((k) => !(k in pt))]
  check('jury texts: the same keys in PT and EN', diff.length === 0, diff.join(', '))
  const dir = path.join(__dirname, '..', 'frontend', 'src', 'pages', 'Jury')
  const src = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n')
  const used = [...new Set([...src.matchAll(/'(jury\.[A-Za-z0-9_.]+)'/g)].map((m) => m[1]))]
  const dynamic = ['paired', 'scale', 'semantic'].flatMap((m) => [`jury.method.${m}`, `jury.methodHelp.${m}`, `jury.run.how.${m}`])
    .concat(Object.values(M.QUESTION_PRESETS).flat().map((q) => `jury.q.${q}`), M.QUESTION_PRESETS.paired.map((q) => `jury.qName.${q}`))
  const missing = [...used, ...dynamic].filter((k) => !(k in pt))
  check('jury texts: every key the page uses exists', missing.length === 0, missing.join(', '))
  // Batch > Jury and regression panel (bj.*)
  const bpt = loadTs('i18n/locales/pt/batchjury.ts').default, ben = loadTs('i18n/locales/en/batchjury.ts').default
  const bdiff = [...Object.keys(bpt).filter((k) => !(k in ben)), ...Object.keys(ben).filter((k) => !(k in bpt))]
  check('batch jury texts: the same keys in PT and EN', bdiff.length === 0, bdiff.join(', '))
  const bdir = path.join(__dirname, '..', 'frontend', 'src', 'pages', 'Batch')
  const bsrc = ['JuryPanel.tsx', 'exportBatch.ts', 'useBatchTable.ts'].map((f) => fs.readFileSync(path.join(bdir, f), 'utf8')).join('\n')
  const bused = [...new Set([...bsrc.matchAll(/'(bj\.[A-Za-z0-9_.]+)'/g)].map((m) => m[1]))].filter((k) => !k.endsWith('.'))   // 'bj.kind.' + kind: listed below
    .concat(['logbt', 'bt', 'scale', 'semantic', 'csv'].map((k) => `bj.kind.${k}`), ['few', 'collinear', 'constant'].map((k) => `bj.err.${k}`))
  const bmissing = bused.filter((k) => !(k in bpt) || !(k in ben)).concat(['jury.method.paired', 'nav.jury'].filter((k) => !(k in pt) && !(k in loadTs('i18n/locales/pt/jury.ts').default)))
  check('batch jury texts: every key the panel uses exists', bmissing.length === 0, bmissing.join(', '))
}

// ── Scores of a test as a Batch column (pages/Batch/jury.ts, issue #27) ──
{
  const J = loadTs('pages/Batch/jury.ts')
  check('baseName: extension, case and separators', J.baseName('C:\\audio\\Sound_01.WAV') === 'sound 01' && J.baseName('sound-01.flac') === J.baseName('Sound 01'))
  const items = [{ name: 'fan_A.wav' }, { name: 'fan_B.wav' }, { name: 'pump.wav' }]
  const files = [{ audio_id: 'f1', name: 'Fan B.wav' }, { audio_id: 'f2', name: 'fan-a.flac' }, { audio_id: 'f3', name: 'other.wav' }]
  check('autoMatch: by name, unknown file left out', JSON.stringify(J.autoMatch(items, files)) === JSON.stringify({ f1: 1, f2: 0, f3: null }))
  const csv1 = J.parseScoresCsv('\uFEFFsom;nota\n# comment\nfan_A.wav;3,5\n"fan_B.wav";-1,25\npump.wav;\n', 'x.csv')
  check('CSV: semicolon, decimal comma, header and comment skipped, empty score skipped', csv1.items.length === 2 && csv1.items[0].value === 3.5 && csv1.items[1].value === -1.25 && csv1.items[1].name === 'fan_B.wav' && csv1.kind === 'csv')
  const csv2 = J.parseScoresCsv('name,score\r\nA,1.5\r\nB,2e1\r\n', 'y.csv')
  check('CSV: comma separated, CRLF', csv2.items.length === 2 && csv2.items[1].value === 20)
  check('CSV: tab separated with decimal comma', J.parseScoresCsv('A\t0,5', 'z').items[0].value === 0.5)
  check('CSV: nothing usable gives null', J.parseScoresCsv('name;score\nA;x', 'w') === null)

  // Paired test with the two fictional listeners above (finished), plus one unfinished session that must not count
  const stim4 = ['s0.wav', 's1.wav', 's2.wav', 's3.wav'].map((name) => ({ name }))
  const test = { id: 't', title: 'T', method: 'paired', question: 'Q', adjectives: [], stimuli: stim4 }
  const fin = (s) => ({ ...s, testId: 't', finished: 'x' })
  const ans = (pairs) => pairs.map(([a, b, v], i) => ({ trial: i, stimuli: [a, b], training: false, value: v, rtMs: 900, at: '' }))
  const p1 = fin({ id: 'x1', participant: 'P01', answers: ans([[0, 1, 0], [2, 0, 0], [1, 2, 1], [3, 0, 0], [1, 3, 1], [2, 3, 2], [1, 0, 0], [0, 2, 0]]) })
  const p2 = fin({ id: 'x2', participant: 'P02', answers: ans([[0, 1, 0], [1, 2, 1], [2, 0, 2], [0, 3, 0], [1, 3, 1], [2, 3, 2]]) })
  const open = { ...p2, id: 'x9', finished: null, answers: ans([[3, 0, 3], [3, 1, 3], [3, 2, 3]]) }
  const bt = S.analyzePaired(4, [p1, p2], () => true, 0).scale
  const sc = J.scoresFromTest(test, [p1, p2, open])
  // sound 3 never wins here: the plain scale does not exist, so the regularized one is used and every sound has an ln π (#306)
  check('scores: paired = ln of the Bradley–Terry scale, every sound finite (regularized), unfinished session left out', sc.kind === 'logbt' && sc.listeners === 2 && sc.regularized === true && sc.items.every((it, i) => close(it.value, Math.log(bt[i]), 1e-12)), JSON.stringify(bt))
  const sc2 = J.scoresFromTest(test, [p1, p2], { kind: 'bt' })
  check('scores: paired π option', sc2.items.every((it, i) => close(it.value, bt[i], 1e-12)))
  const single = (rows) => rows.map(([s, v], i) => ({ trial: i, stimuli: [s], training: false, value: v, rtMs: 1, at: '' }))
  const tScale = { ...test, method: 'scale', stimuli: stim4.slice(0, 3) }
  const q1 = fin({ id: 'y1', participant: 'P01', answers: single([[0, 6], [1, 2], [0, 8], [2, 5]]) })
  const q2 = fin({ id: 'y2', participant: 'P02', answers: single([[0, 9], [1, 3], [2, 4]]) })
  const ss = J.scoresFromTest(tScale, [q1, q2])
  check('scores: scale = mean of the listeners\' means', ss.kind === 'scale' && close(ss.items[0].value, 8) && close(ss.items[1].value, 2.5))
  const tSem = { ...test, method: 'semantic', adjectives: [['calm', 'agitated'], ['soft', 'harsh']], stimuli: stim4.slice(0, 1) }
  const sm = J.scoresFromTest(tSem, [fin({ id: 'z', participant: 'P01', answers: [{ trial: 0, stimuli: [0], training: false, value: [2, 6], rtMs: 1, at: '' }] })], { adjective: 1 })
  check('scores: semantic picks the adjective pair', sm.items[0].value === 6 && sm.adjective[1] === 'harsh')
  const bj = { ...sc, map: { f1: 2, f2: null } }
  check('juryValue: matched file, unmatched file, no jury', close(J.juryValue(bj, 'f1'), Math.log(bt[2]), 1e-12) && J.juryValue(bj, 'f2') === null && J.juryValue(null, 'f1') === null)

  // A model saved from the regression reads the statistic it was fitted on
  const B = loadTs('utils/batchModels.ts')
  const row = { loudness_zwk: 10, raw: { loudness_zwk: { global: 10, n5: 12, n10: 11, max: 14 } } }
  check('user model: global by default, N5 when saved with it', B.computeModel({ intercept: 1, weights: { loudness_zwk: 2 } }, row) === 21 && B.computeModel({ intercept: 1, weights: { loudness_zwk: 2 }, stats: { loudness_zwk: 'n5' } }, row) === 25)
}

// ── Review wave 1 (#299-#306): each check failed on the previous version ─────
{
  // #299: a sound that wins every comparison: no maximum-likelihood scale. Reference: scipy BFGS on the wins + 0.5 per side
  // of every compared pair (dev-tests: same estimator as btFit), normalised to sum 1.
  const Wall = [[0, 4, 4, 4], [0, 0, 3, 2], [0, 1, 0, 3], [0, 2, 1, 0]]
  const refReg = [0.7492810624237027, 0.10426754052081443, 0.08211152192668164, 0.06433987512880122]
  check('BT: a sound that wins every comparison is detected (no MLE) (#299)', S.btIdentifiable(Wall) === false && S.btIdentifiable([[0, 7, 8, 9], [3, 0, 6, 8], [2, 4, 0, 5], [1, 2, 5, 0]]) === true)
  const f = S.btFit(Wall)
  check('BT: regularized scale = scipy MLE with half a win per side of each pair (#299; was 0.99985, set by the iteration cap)', f.regularized && f.scale.every((v, i) => close(v, refReg[i], 1e-6)), JSON.stringify(f.scale))
  const plain = S.btFit([[0, 7, 8, 9], [3, 0, 6, 8], [2, 4, 0, 5], [1, 2, 5, 0]])
  check('BT: a matrix with a scale is not regularized and keeps the plain MLE (#299)', !plain.regularized && close(plain.scale[0], 0.5615857502963673, 1e-6))
  // four listeners who all put sound 0 first: the bootstrap interval must contain the estimate
  const all0 = (id) => ({ id, participant: id, testId: 't', finished: 'x', answers: [[0, 1, 0], [0, 2, 0], [0, 3, 0], [1, 2, id === 'a' ? 2 : 1], [1, 3, 1], [2, 3, id === 'b' ? 3 : 2]].map(([a, b, v], i) => ({ trial: i, stimuli: [a, b], training: false, value: v, rtMs: 900, at: '' })) })
  const rr = S.analyzePaired(4, ['a', 'b', 'c', 'd'].map(all0), () => true, 300)
  check('BT: the bootstrap interval contains the estimate when it is regularized (#299; was [0.99900, 0.99925] around 0.99985)', rr.regularized && rr.ci.every((c, i) => c && c[0] <= rr.scale[i] + 1e-12 && rr.scale[i] <= c[1] + 1e-12), JSON.stringify([rr.scale, rr.ci]))
  check('BT: two groups never compared are flagged as disconnected (#299)', S.btFit([[0, 2, 0, 0], [1, 0, 0, 0], [0, 0, 0, 2], [0, 0, 1, 0]]).disconnected === true && !plain.disconnected)

  const J2 = loadTs('pages/Batch/jury.ts')
  const stim4 = ['s0.wav', 's1.wav', 's2.wav', 's3.wav'].map((name) => ({ name }))
  const tt = { id: 't', title: 'T', method: 'paired', question: 'Q', adjectives: [], stimuli: stim4 }
  const scr = J2.scoresFromTest(tt, ['a', 'b', 'c', 'd'].map(all0))
  check('Batch: a sound that never wins keeps a finite ln π and stays in the regression (#306)', scr.regularized && scr.items.every((it) => Number.isFinite(it.value)), JSON.stringify(scr.items))
  const ex = ['a', 'b', 'c', 'd'].map(all0); ex[0] = { ...ex[0], excluded: true }
  check('Batch: a listener excluded on the Results tab is left out (#305)', J2.scoresFromTest(tt, ex).listeners === 3)

  // #300: a retry of the headphone check keeps the failed attempt
  check('headphone check: every attempt is shown (#300; a retry erased the failure)', M.headphoneText({ headphoneScore: { correct: 3, of: 6 }, headphoneAttempts: [{ correct: 0, of: 6 }, { correct: 3, of: 6 }] }) === '0/6 → 3/6' && M.headphoneText({ headphoneScore: { correct: 5, of: 6 } }) === '5/6' && M.headphoneText({ headphoneScore: null }) === '')

  // #301: level at the ear
  const loud = M.levelRisk({ fsDbSpl: 130, stimuli: [{ rmsDbfs: -11 }, { rmsDbfs: -20 }] })
  const calm = M.levelRisk({ fsDbSpl: 90, stimuli: [{ rmsDbfs: -20 }] })
  check('level: 122 dB SPL at the ear warns and asks to confirm; 73 dB does neither (#301)', loud && close(loud.maxDb, 122.01, 0.01) && loud.warn && loud.confirm && calm && !calm.warn && !calm.confirm && M.levelRisk({ fsDbSpl: null, stimuli: [{ rmsDbfs: 0 }] }) === null, JSON.stringify([loud, calm]))

  // #302: the file's sampling rate, not the AudioContext's
  const H = loadTs('pages/Jury/fileHeader.ts')
  const wav = Buffer.alloc(44); wav.write('RIFF', 0); wav.writeUInt32LE(36, 4); wav.write('WAVE', 8); wav.write('fmt ', 12); wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22); wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(48000 * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36)
  const wavJunk = Buffer.concat([wav.subarray(0, 12), Buffer.from('JUNK'), Buffer.from([3, 0, 0, 0, 1, 2, 3, 0]), wav.subarray(12)])
  const flac = Buffer.alloc(42); flac.write('fLaC', 0); flac[4] = 0x80; flac[7] = 34; flac[18] = 0x0b; flac[19] = 0xb8; flac[20] = 0x02
  const aiff = Buffer.alloc(38); aiff.write('FORM', 0); aiff.writeUInt32BE(30, 4); aiff.write('AIFF', 8); aiff.write('COMM', 12); aiff.writeUInt32BE(18, 16)
  aiff.writeInt16BE(1, 20); aiff.writeUInt32BE(100, 22); aiff.writeInt16BE(16, 26); Buffer.from([0x40, 0x0e, 0xac, 0x44, 0, 0, 0, 0, 0, 0]).copy(aiff, 28)
  const h = [wav, wavJunk, flac, aiff].map((b) => H.headerInfo(new Uint8Array(b)))
  check('file header: WAV 48 kHz stereo, after a JUNK chunk too, FLAC 48 kHz stereo, AIFF 44.1 kHz mono (#302; the page reported the AudioContext rate)', JSON.stringify(h) === JSON.stringify([{ sampleRate: 48000, channels: 2 }, { sampleRate: 48000, channels: 2 }, { sampleRate: 48000, channels: 2 }, { sampleRate: 44100, channels: 1 }]), JSON.stringify(h))
  check('file header: MP3 bytes or a truncated header give none (#302)', H.headerInfo(new Uint8Array([0xff, 0xfb, 0x90, 0, 0, 0, 0, 0, 0, 0, 0, 0])) === null && H.headerInfo(new Uint8Array(wav.subarray(0, 20))) === null)

  // #303: answers file, opened again on this or another computer
  const full = stim(2).map((s) => ({ ...s, data: 'AA==' }))
  const testA = { format: 'pysqa-jury', formatVersion: 1, id: 'test-a', method: 'paired', question: 'q', stimuli: full, adjectives: [] }
  const ses = (id, n, finished) => ({ id, testId: 'test-a', participant: id.toUpperCase(), ageBand: null, hearingIssue: null, headphoneScore: null, seed: 7, started: `2026-01-0${n}`, finished, answers: Array.from({ length: n }, (_, i) => ({ trial: i, stimuli: [0, 1], training: false, value: i % 2, rtMs: 800, at: '' })) })
  const file = JSON.parse(JSON.stringify(M.answersFile(testA, [ses('p1', 1, 'x'), ses('p2', 1, null)])))
  const back = M.parseAnswersFile(file, testA)
  check('answers file: round trip (#303; the exports could not be opened again)', 'sessions' in back && back.sessions.length === 2 && back.sessions[1].finished === null)
  const copyB = { ...testA, id: 'test-b' }   // the same test opened on a second computer where the id was taken
  const onB = M.parseAnswersFile(file, copyB)
  check('answers file: the same test under another id is accepted by its fingerprint and attached to it (#303)', 'sessions' in onB && onB.sessions.every((s) => s.testId === 'test-b'))
  check('answers file: another test is refused (#303)', 'errors' in M.parseAnswersFile(file, { ...testA, id: 'test-c', question: 'other' }))
  const badFile = JSON.parse(JSON.stringify(file)); badFile.sessions[0].answers[0].value = 5
  check('answers file: a session with an impossible answer is refused (#303)', 'errors' in M.parseAnswersFile(badFile, testA))
  const m = M.mergeSessions([ses('p1', 1, 'x'), ses('p2', 1, null)], [ses('p2', 2, 'y'), ses('p3', 1, 'z'), ses('p1', 1, 'x')])
  check('answers file: merge by session, the more complete one wins (#303)', m.added === 1 && m.updated === 1 && m.sessions.length === 3 && m.sessions.find((s) => s.id === 'p2').finished === 'y')

  // #304: a malformed test file is refused before it is saved
  const okTest = { ...testA }
  check('test file: an older file without the optional settings still opens (#304)', 'test' in M.validateTest(okTest))
  // a new test is saved with no sound and reopened from the browser: it must open (it was refused as corrupt, "Novo teste" did nothing)
  const draft = { ...okTest, stimuli: [] }
  check('a test being built (no sound yet) opens from the browser, but is not a valid test file', 'test' in M.validateTest(draft, { draft: true }) && 'test' in M.validateTest({ ...okTest, stimuli: [full[0]] }, { draft: true }) && 'errors' in M.validateTest(draft))
  const noRms = { ...okTest, stimuli: [{ ...full[0], rmsDbfs: undefined }, full[1]] }
  // ── wave 2 of the second independent review (#313-#317); every case failed on the version before ──
  {
    // #314: an answers file is read only by a test that means the same thing, whatever its id
    const t3 = { ...testA, stimuli: stim(3).map((s) => ({ ...s, data: 'AA==' })) }
    const f3 = JSON.parse(JSON.stringify(M.answersFile(t3, [ses('p1', 1, 'x')])))
    const reordered = { ...t3, stimuli: [t3.stimuli[1], t3.stimuli[0], t3.stimuli[2]] }
    check('answers file: the same id with the sounds reordered is refused (#314; answers were attached to the wrong sounds)', 'errors' in M.parseAnswersFile(f3, reordered))
    const sem = { ...t3, method: 'semantic', adjectives: [['calmo', 'agitado']], scaleEnds: ['a', 'b'] }
    const semAns = (v) => ({ ...ses('p1', 0, 'x'), answers: [{ trial: 0, stimuli: [0], training: false, value: [v], rtMs: 800, at: '' }] })
    const fs = JSON.parse(JSON.stringify(M.answersFile(sem, [semAns(2)])))
    check('answers file: a copy with the adjective poles swapped is refused (#314)', 'errors' in M.parseAnswersFile(fs, { ...sem, id: 'other', adjectives: [['agitado', 'calmo']] }) && 'sessions' in M.parseAnswersFile(fs, { ...sem, id: 'other' }))
    const sc = { ...t3, method: 'scale', scaleEnds: ['nada', 'muito'] }
    check('answers file: a scale test with other ends is refused (#314)', 'errors' in M.parseAnswersFile(JSON.parse(JSON.stringify(M.answersFile(sc, []))), { ...sc, scaleEnds: ['muito', 'nada'] }))
    const legacy = { ...file, fingerprint: JSON.stringify(['paired', 'q', testA.stimuli.map((s) => [s.name, 4000, -200])]) }
    check('answers file: a 0.6 file (old fingerprint) still opens on the same test', 'sessions' in M.parseAnswersFile(legacy, testA))

    // #316: Kendall's test of random choice; exact P(triads <= d) by enumeration of every tournament (Python, scratch triads.py)
    const exact = { 5: [0.1172, 0.2344, 0.4688, 0.7031, 0.9766, 1], 6: [0.022, 0.0513, 0.1196, 0.2075, 0.3979, 0.5093, 0.7729, 0.9194, 1], 7: [0.0024, 0.0064, 0.0168, 0.0328, 0.0689, 0.112, 0.1977, 0.2874, 0.4196, 0.5534, 0.7365, 0.8529, 0.9643, 0.9987, 1] }
    const worst = Math.max(...Object.entries(exact).flatMap(([n, v]) => v.map((p, d) => Math.abs(S.randomTriadsP(+n, d) - p))))
    check('consistency: P(triads <= d) of a random chooser matches the exact enumeration for 5-7 sounds within 0.01 (#316)', worst < 0.01, String(worst))
    // random choosers with 6 sounds: the share that escapes the flag (was 39 %)
    const n6 = 6, pairs = []
    for (let i = 0; i < n6; i++) for (let j = i + 1; j < n6; j++) pairs.push([i, j])
    const rand = M.rng(5)
    const randomSes = (k) => ({ ...ses(`r${k}`, 0, 'x'), answers: pairs.map(([i, j], q) => ({ trial: q, stimuli: [i, j], training: false, value: rand() < 0.5 ? i : j, rtMs: 800, at: '' })) })
    const sims = Array.from({ length: 400 }, (_, k) => randomSes(k))
    const escaped = S.analyzePaired(n6, sims, () => true, 0).perListener.filter((l) => !l.flagged).length / sims.length
    check('consistency: with 6 sounds at most ~10 % of random choosers escape the flag (#316; 39 % escaped with ζ < 0.5 alone)', escaped < 0.13, String(escaped))
    const perfect = { ...ses('c1', 0, 'x'), answers: pairs.map(([i, j], q) => ({ trial: q, stimuli: [i, j], training: false, value: i, rtMs: 800, at: '' })) }
    check('consistency: a perfectly consistent listener with 6 sounds is not flagged, p = P(no triad) ≈ 0.022', (() => { const l = S.analyzePaired(n6, [perfect], () => true, 0).perListener[0]; return !l.flagged && Math.abs(l.pRandom - 0.022) < 0.005 })())
    const four = S.analyzePaired(4, [], () => true, 0)
    check('consistency: with fewer than 6 sounds the result says ζ cannot separate random choice (#316)', four.consistencyWeak === true && S.analyzePaired(n6, [perfect], () => true, 0).consistencyWeak === false)

    // #313: the bootstrap interval with few listeners is marked indicative
    const r5 = S.analyzePaired(n6, sims.slice(0, 5), () => true, 100), r10 = S.analyzePaired(n6, sims.slice(0, 10), () => true, 100), r25 = S.analyzePaired(n6, sims.slice(0, 25), () => true, 100)
    check('bootstrap: with 5 and 10 listeners the interval is flagged as covering less than 95 % (10 covers 85-89 %, #323), with 25 not (#313)', r5.ciFew === true && r10.ciFew === true && r25.ciFew === false && r5.ci.every((c) => c != null))

    // ── wave 3 of the third independent review (#321-#325) ──
    // #324: 20 listeners who all agree: every resample is the same, no zero-width "95 %" interval
    const unanimous = Array.from({ length: 20 }, (_, k) => ({ ...perfect, id: `u${k}`, participant: `U${k}` }))
    const ru = S.analyzePaired(n6, unanimous, () => true, 200)
    check('bootstrap: unanimous listeners give no interval and say so, instead of [π, π] labelled 95 % (#324)', ru.ciDegenerate === true && ru.ci.every((c) => c == null) && ru.regularized === true)
    check('bootstrap: varied listeners keep their intervals (#324)', r25.ciDegenerate === false && r25.ci.every((c) => c != null && c[1] > c[0]))

    // #321: answers of a test opened in its copy must not take the original's sessions (sessions are stored by id)
    const orig = { ...testA, id: 'test-orig' }, copy = { ...testA, id: 'test-copy' }
    const fo = JSON.parse(JSON.stringify(M.answersFile(orig, [ses('p1', 1, 'x')])))
    const inCopy = M.parseAnswersFile(fo, copy), again = M.parseAnswersFile(fo, copy), inOrig = M.parseAnswersFile(fo, orig)
    check('answers file: opened in a copy, the sessions get ids of their own (the original kept its sessions), the same ids every time (#321)',
      'sessions' in inCopy && inCopy.sessions[0].id !== 'p1' && inCopy.sessions[0].id === again.sessions[0].id && inOrig.sessions[0].id === 'p1' && /^[A-Za-z0-9_-]+$/.test(inCopy.sessions[0].id))
    check('answers file: a copy with another design (each pair in both orders) is refused (#321)', 'errors' in M.parseAnswersFile(fo, { ...copy, bothOrders: true }))
    const v2 = { ...fo, fingerprint: JSON.stringify([2, 'paired', 'q', null, null, testA.stimuli.map((s) => [s.name, 4000, -200])]) }
    check('answers file: a file of the previous version opens on the same test, not on a copy (#321)', 'sessions' in M.parseAnswersFile(v2, orig) && 'errors' in M.parseAnswersFile(v2, copy))

    // #325: two computers both started at P01
    const twoP01 = M.mergeSessions([{ ...ses('a1', 1, 'x'), participant: 'P01' }], [{ ...ses('b1', 1, 'x'), participant: 'P01' }])
    check('merge: the same code in two sessions is reported (#325)', JSON.stringify(twoP01.duplicateCodes) === '["P01"]' && twoP01.sessions.length === 2)

    // #317: decimal comma in a comma-separated CSV
    const Jc = loadTs('pages/Batch/jury.ts')
    const amb = Jc.parseScoresCsv('nome,nota\nA,3,5\nB,"3,5"\nC,2.25\nD,x\n', 'c.csv')
    check('CSV: "A,3,5" is left out and reported (was read as 3), "B,\"3,5\"" is 3.5 (was dropped), a later line without a number is reported (#317)',
      amb.items.length === 2 && amb.items[0].name === 'B' && amb.items[0].value === 3.5 && amb.items[1].value === 2.25
      && JSON.stringify(amb.skipped) === JSON.stringify([{ line: 2, reason: 'ambiguous' }, { line: 5, reason: 'number' }]), JSON.stringify(amb))
    check('CSV: "1.234,5" style or text in the number is not read as a number', Jc.parseScoresCsv('A;1.234,5\nB;2', 'd').items.length === 1)
  }

  // researcher code: only the code opens the researcher's actions; older files have none
  check('researcher code: right code (spaces ignored) opens, wrong or empty does not, no code always opens',
    M.pinMatches({ researcherPin: '1234' }, ' 1234 ') && !M.pinMatches({ researcherPin: '1234' }, '123') && !M.pinMatches({ researcherPin: '1234' }, '') && M.pinMatches({ researcherPin: '' }, ''))
  const vp = M.validateTest(okTest)
  check('researcher code: an older test file opens with no code; a code that is not text is refused', 'test' in vp && vp.test.researcherPin === '' && 'errors' in M.validateTest({ ...okTest, researcherPin: 1234 }))

  // #328 phone layout (checked at 390 x 664 in Chromium): the export row wraps, the result tables scroll inside their card,
  // and the semantic scale puts both adjectives above seven full-width points
  {
    const fs = require('fs'), path = require('path')
    const res = fs.readFileSync(path.join(__dirname, '../frontend/src/pages/Jury/Results.tsx'), 'utf8')
    const run = fs.readFileSync(path.join(__dirname, '../frontend/src/pages/Jury/Runner.tsx'), 'utf8')
    check('phone: the export buttons of Results wrap', /data-testid="jury-export-row"/.test(res) && /flex flex-wrap gap-2" data-testid="jury-export-row"/.test(res))
    check('phone: every result table scrolls inside its card', (res.match(/<div className="overflow-x-auto">\s*<table/g) || []).length === 3)
    check('phone: semantic points take the whole width under the adjectives', /grid-cols-2 sm:grid-cols-\[8rem_1fr_8rem\]/.test(run) && /col-span-2 order-last sm:order-none/.test(run))
  }

  const r304 = [noRms, { ...okTest, fsDbSpl: '100' }, { ...okTest, presentations: 5000000 }, { ...okTest, id: '../x' }, { ...okTest, adjectives: [['a']] }].map((x) => M.validateTest(x))
  check('test file: missing level, level as text, 5 000 000 presentations, unsafe id, bad adjective pair are refused with the field (#304; the page went blank for good)', r304.every((r) => 'errors' in r) && r304[0].errors[0] === 'stimuli[1]' && r304[1].errors.includes('fsDbSpl') && r304[2].errors.includes('presentations'), JSON.stringify(r304.map((r) => r.errors)))

  // ── the example test (#404): four of the site's sounds, a valid test once they are measured ──
  {
    const fs = require('fs'), path = require('path')
    const X = loadTs('pages/Jury/example.ts')
    const py = fs.readFileSync(path.join(__dirname, '../backend/utils/example_sounds.py'), 'utf8')
    check('example test: its four sounds are served by the site', X.EXAMPLE_SOUNDS.length === 4 && X.EXAMPLE_SOUNDS.every((s) => {
      const [scale, level] = s.id.split('_')
      return py.includes(`"id": "${scale}"`) && ['low', 'mid', 'high'].includes(level) && s.fileName === `pysqa_ex_${s.id}.wav`
    }))
    const wavF = Buffer.alloc(52); wavF.write('RIFF', 0); wavF.writeUInt32LE(44, 4); wavF.write('WAVE', 8); wavF.write('fmt ', 12); wavF.writeUInt32LE(16, 16)
    wavF.writeUInt16LE(3, 20); wavF.writeUInt16LE(1, 22); wavF.writeUInt32LE(48000, 24); wavF.writeUInt32LE(48000 * 4, 28); wavF.writeUInt16LE(4, 32); wavF.writeUInt16LE(32, 34)
    wavF.write('data', 36); wavF.writeUInt32LE(8, 40); wavF.writeFloatLE(0.002, 44); wavF.writeFloatLE(-0.01, 48)
    const loudW = Buffer.from(X.amplifyFloatWav(new Uint8Array(wavF), 20))
    check('example test: the sounds are raised by one gain before being measured (-54 dBFS as served is too quiet), header untouched',
      X.EXAMPLE_GAIN_DB > 0 && close(loudW.readFloatLE(44), 0.02, 1e-6) && close(loudW.readFloatLE(48), -0.1, 1e-6) && loudW.subarray(0, 44).equals(wavF.subarray(0, 44))
      && Buffer.from(X.amplifyFloatWav(new Uint8Array([1, 2, 3]), 20)).equals(Buffer.from([1, 2, 3])))
    const measured = X.EXAMPLE_SOUNDS.map((s, i) => ({ id: `s-${i}`, name: s.fileName, mime: 'audio/wav', data: 'AA==', durationS: 5, sampleRate: 48000, channels: 1, rmsDbfs: -54, peakDbfs: -40, rmsDbfsA: -54, maxDbfsA: -52, edgeDb: -200 }))
    const texts = { title: 'Exemplo', question: 'Qual?', consent: 'Termo' }
    const base = { format: 'pysqa-jury', formatVersion: 1, id: 'test-x', title: 'novo', created: '2026-01-01', appVersion: null, method: 'scale', question: 'q', scaleEnds: ['a', 'b'], adjectives: [['a', 'b']], bothOrders: true, presentations: 3, training: 5, familiarize: false, pauseEvery: 20, consent: 'c', askAge: true, askHearing: true, headphoneCheck: true, fsDbSpl: 100, headphone: 'x', researcherPin: '1', stimuli: [] }
    const ex = X.exampleTest(base, texts, measured)
    check('example test: passes the normal validation, as a file too', 'test' in M.validateTest(ex) && 'test' in M.validateTest(JSON.parse(JSON.stringify(ex))), JSON.stringify(M.validateTest(ex).errors))
    check('example test: a short paired comparison, no calibration claimed, no code, no personal questions',
      ex.method === 'paired' && M.countedTrials(ex) === 6 && ex.training === 1 && ex.fsDbSpl === null && !ex.headphoneCheck && !ex.askAge && !ex.askHearing && ex.researcherPin === '' && ex.id.startsWith('example-') && M.estimateMinutes(ex) < 4)
    check('example test: the one already saved is reused; an edited one is left alone', X.isExample(ex, texts) && !X.isExample({ ...ex, question: 'outra' }, texts) && !X.isExample({ ...ex, stimuli: measured.slice(1) }, texts) && !X.isExample({ ...ex, stimuli: undefined }, texts))
  }
}

done()
