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
  const good = { format: 'pysqa-jury', formatVersion: 1, method: 'paired', question: 'q', stimuli: stim(2).map((s) => ({ ...s, data: 'AA==' })), adjectives: [] }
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
  check('scores: paired = ln of the Bradley–Terry scale (a sound that never wins has none), unfinished session left out', sc.kind === 'logbt' && sc.listeners === 2 && sc.items.every((it, i) => (bt[i] > 1e-300 ? close(it.value, Math.log(bt[i]), 1e-12) : it.value === null)) && bt.some((v) => v < 1e-9) && sc.items.filter((it) => it.value === null).length === 1, JSON.stringify(bt))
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

done()
