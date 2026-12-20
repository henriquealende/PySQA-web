// Learning paths for students (#118): utils/trails.ts (steps, checks, memory) and its texts. Run from frontend/: node ../dev-tests/test_trails.js
const fs = require('fs'), path = require('path')
const { loadTs, check, done } = require('./ts_load')
const T = loadTs('utils/trails.ts')
const ROOT = path.join(__dirname, '..')
const SRC = path.join(ROOT, 'frontend', 'src')
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8')
const dict = (lang) => {
  const keys = {}
  for (const f of fs.readdirSync(path.join(SRC, 'i18n/locales', lang))) {
    for (const m of read(`i18n/locales/${lang}/${f}`).matchAll(/^\s*'([^']+)':\s*'((?:[^'\\]|\\.)*)'/gm)) keys[m[1]] = m[2]
  }
  return keys
}
const PT = dict('pt'), EN = dict('en')

// ── the trails as data ────────────────────────────────────────────────────────────────────────────────────────────
const types = read('types/index.ts')
const union = (name) => {
  const m = types.match(new RegExp(`export type ${name} =([\\s\\S]*?)\\n\\n`))
  return new Set([...(m ? m[1] : '').matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]))
}
const METRICS = union('MetricKey'), VIEWS = union('ViewMode')
const glossary = read('pages/Docs/glossary.ts')
const refPy = fs.readFileSync(path.join(ROOT, 'backend/utils/reference_sounds.py'), 'utf8')
const exPy = fs.readFileSync(path.join(ROOT, 'backend/utils/example_sounds.py'), 'utf8')
const annoyance = read('pages/Batch/config.ts')
const frfPy = fs.readFileSync(path.join(ROOT, 'backend/utils/example_frf.py'), 'utf8')
const FRF_VIEWS = new Set(['bode', 'complex', 'nyquist', 'modes', 'mdof'])
const frfOk = (x) => frfPy.includes(`{"id": "${x.example}"`) && FRF_VIEWS.has(x.view ?? 'bode')

check('four paths, ids unique', T.TRAILS.length === 4 && new Set(T.TRAIL_IDS).size === 4)
const bad = []
const textOk = (x, max) => x && typeof x.pt === 'string' && typeof x.en === 'string' && x.pt.trim() && x.en.trim() && x.pt.length <= max && x.en.length <= max
const soundOk = (s) => s.source === 'ref' ? refPy.includes(`"id": "${s.id}"`) : exPy.includes(`"id": "${s.id}"`)
const metricOk = (m) => m === undefined || METRICS.has(m)
const viewOk = (v) => v === undefined || VIEWS.has(v)
for (const tr of T.TRAILS) {
  check(`${tr.id}: 3 to 6 steps`, tr.steps.length >= 3 && tr.steps.length <= 6, String(tr.steps.length))
  check(`${tr.id}: step ids unique`, new Set(tr.steps.map((s) => s.id)).size === tr.steps.length)
  if (!textOk(tr.title, 40) || !textOk(tr.about, 220) || !(tr.minutes > 0)) bad.push(`${tr.id}: title/about/minutes`)
  for (const s of tr.steps) {
    const where = `${tr.id}.${s.id}`
    if (!textOk(s.title, 40)) bad.push(`${where}: title`)
    if (!textOk(s.body, 260)) bad.push(`${where}: body`)
    if (s.glossary && !glossary.includes(`id: '${s.glossary}'`)) bad.push(`${where}: glossary ${s.glossary}`)
    const c = s.check, a = s.action
    if (c.sound && !soundOk(c.sound)) bad.push(`${where}: check sound`)
    if (c.kind === 'frf' && !frfOk(c)) bad.push(`${where}: check example/view`)
    if (a && a.kind === 'frf' && !frfOk(a)) bad.push(`${where}: action example/view`)
    if (!metricOk(c.metric) || (c.kind !== 'frf' && !viewOk(c.view))) bad.push(`${where}: check metric/view`)
    if (c.kind === 'batch' && !(c.metrics.every((m) => METRICS.has(m)) && (!c.annoyance || annoyance.includes(`key: '${c.annoyance}'`)))) bad.push(`${where}: batch`)
    if (a) {
      if ((a.sound && !soundOk(a.sound)) || (a.target && !soundOk(a.target))) bad.push(`${where}: action sound`)
      if (!metricOk(a.metric === 'none' ? undefined : a.metric) || (a.kind !== 'frf' && !viewOk(a.view))) bad.push(`${where}: action metric/view`)
      if (a.kind === 'batch' && !a.metrics.every((m) => METRICS.has(m))) bad.push(`${where}: action batch`)
    } else if (!['none', 'manual'].includes(c.kind)) bad.push(`${where}: a step the site checks needs "Do it for me"`)
    for (const [i, q] of (s.quiz ?? []).entries()) {
      if (!textOk(q.q, 160) || !textOk(q.why, 260) || q.options.length < 2 || q.options.length > 4 || !q.options.every((o) => textOk(o, 140))) bad.push(`${where}: quiz ${i}`)
      if (!(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length)) bad.push(`${where}: quiz ${i} answer`)
    }
    if (c.kind === 'none' && !s.quiz) bad.push(`${where}: a step with nothing to do needs questions`)
  }
}
check('texts PT/EN, sounds, metrics, views, glossary and questions are valid', bad.length === 0, bad.join('; '))
check('every path has questions', T.TRAILS.every((tr) => tr.steps.some((s) => s.quiz)))

// the site's own Portuguese terms (CLAUDE.md): never the banned words
const allText = JSON.stringify(T.TRAILS) + read('i18n/locales/pt/trails.ts') + read('pages/Docs/TrailsDoc.tsx')
check('no banned Portuguese terms', !/aspereza|rugosidade/i.test(allText))

// the sounds: file names and calibration are the server's
check('reference file name as served', refPy.includes('"file_name": f"pysqa_ref_{s[\'id\']}.wav"') && T.soundFiles({ source: 'ref', id: 'pink' })[0].name === 'pysqa_ref_pink.wav')
check('a scale is low, mid, high', JSON.stringify(T.soundFiles({ source: 'scale', id: 'tonality' }).map((f) => f.name)) === JSON.stringify(['pysqa_ex_tonality_low.wav', 'pysqa_ex_tonality_mid.wav', 'pysqa_ex_tonality_high.wav']))
check('example file names as served', exPy.includes('"file_name": f"pysqa_ex_{s[\'id\']}_{lv}.wav"') && exPy.includes('"file_name": f"pysqa_ex_{s[\'id\']}.wav"'))
check('site calibration = 100 mV/Pa at 1 V (full scale 10 Pa)', /FULL_SCALE_PA = 10\.0/.test(refPy) && T.SITE_SENSITIVITY_MV_PA === 100 && T.SITE_FS_VOLTAGE === 1)
check('calibrator sound is 94 dB at 1 kHz', /"id": "calibrator".*tone\(1000, 20 \* np\.log10\(1 \/ P0\)/.test(refPy) && T.CALIBRATOR.levelDb === 94 && T.CALIBRATOR.freqHz === 1000)

// ── the checks, on what the store holds ───────────────────────────────────────────────────────────────────────────
const base = () => ({ files: [], selectedId: null, compareIds: [], calibrations: {}, viewMode: 'normal', metricKey: 'none', deltaMode: false, batch: null, batchAnnoyance: [] })
const PINK = { source: 'ref', id: 'pink' }, TON = { source: 'scale', id: 'tonality' }
const withFiles = (snap, sound, prefix) => {
  T.soundFiles(sound).forEach((f, i) => snap.files.push({ audio_id: `${prefix}${i}`, name: f.name }))
  return snap
}
let s = base()
check('files: absent → not done', !T.checkDone({ kind: 'files', sound: PINK }, s))
s.files.push({ audio_id: 'c', name: 'pysqa_ref_pink.wav', role: 'calibrator' })
check('files: a calibrator recording is not the file', !T.checkDone({ kind: 'files', sound: PINK }, s))
withFiles(s, PINK, 'p'); s.selectedId = 'p0'
check('files: open → done', T.checkDone({ kind: 'files', sound: PINK }, s))
check('calibrated: not yet', !T.checkDone({ kind: 'calibrated', sound: PINK }, s))
s.calibrations.p0 = 100
check('calibrated: yes', T.checkDone({ kind: 'calibrated', sound: PINK }, s))
check('view: normal ≠ octave', !T.checkDone({ kind: 'view', view: 'octave' }, s))
s.viewMode = 'octave'
check('view: octave', T.checkDone({ kind: 'view', view: 'octave' }, s))
s.metricKey = 'level_laf'
check('view: a metric on screen is not the view', !T.checkDone({ kind: 'view', view: 'octave' }, s))
check('metric chosen but the octave chart on screen does not count', !T.checkDone({ kind: 'metric', metric: 'level_laf', sound: PINK }, s))
s.viewMode = 'normal'
check('metric on the sound', T.checkDone({ kind: 'metric', metric: 'level_laf', sound: PINK }, s))
s.files.push({ audio_id: 'x', name: 'mine.wav' }); s.selectedId = 'x'
check('metric on another file does not count', !T.checkDone({ kind: 'metric', metric: 'level_laf', sound: PINK }, s))

s = withFiles(base(), TON, 't'); s.selectedId = 't0'; s.compareIds = ['t1']
check('compare: one compared < 2', !T.checkDone({ kind: 'compare', sound: TON, min: 2 }, s))
s.compareIds = ['t1', 't2']
check('compare: two compared', T.checkDone({ kind: 'compare', sound: TON, min: 2 }, s))
check('delta: off', !T.checkDone({ kind: 'delta' }, s))
s.deltaMode = true
check('delta: on', T.checkDone({ kind: 'delta' }, s))
const bc = { kind: 'batch', metrics: ['loudness_zwk', 'fluctuation_ecma'], minRows: 3, annoyance: 'zwk' }
s.batch = { keys: ['loudness_zwk', 'fluctuation_ecma'], rows: 2 }
check('batch: too few rows', !T.checkDone(bc, s))
s.batch.rows = 3
check('batch: model not ticked', !T.checkDone(bc, s))
s.batchAnnoyance = ['zwk']
check('batch: done', T.checkDone(bc, s))
check('manual never ticks by itself, none always', !T.checkDone({ kind: 'manual' }, s) && T.checkDone({ kind: 'none' }, s))

// System Analysis (#137): channels as (file name, column of the file)
check('example file name as served', frfPy.includes('def file_name(example_id: str, fmt: str = "csv")') && frfPy.includes('return f"pysqa_frf_{example_id}.{fmt}"') && T.frfExampleFileName('hammer') === 'pysqa_frf_hammer.csv')
const SH = 'pysqa_frf_shaker.csv', ch = (file, col) => ({ file, col })
const fc = { kind: 'frf', example: 'shaker', outputs: 1, view: 'bode' }
s = base()
check('frf: nothing open', !T.checkDone(fc, s))
s.frf = { inputs: [ch(SH, 0)], outputs: [ch(SH, 1)], view: 'bode', result: null, fitModes: 0 }
check('frf: chosen but no result yet', !T.checkDone(fc, s))
s.frf.result = { estimator: 'H1', averaging: 'welch' }
check('frf: force -> Acel. 1 with a result', T.checkDone(fc, s))
s.frf.inputs = [ch(SH, 1)]; s.frf.outputs = [ch(SH, 0)]
check('frf: input and response swapped does not count', !T.checkDone(fc, s))
s.frf.inputs = [ch('mine.csv', 0)]; s.frf.outputs = [ch(SH, 1)]
check('frf: another file as input does not count', !T.checkDone(fc, s))
s.frf.inputs = [ch(SH, 0)]
check('frf: another chart does not count', !T.checkDone({ ...fc, view: 'nyquist' }, s))
check('frf: estimator read from the result', !T.checkDone({ kind: 'frf', example: 'shaker', outputs: 1, estimator: 'H2' }, s))
const md = { kind: 'frf', example: 'shaker', outputs: 3, view: 'mdof', fitModes: 3 }
s.frf.outputs = [ch(SH, 1), ch(SH, 2), ch(SH, 3)]; s.frf.view = 'mdof'
check('frf: MDOF needs the fit', !T.checkDone(md, s))
s.frf.fitModes = 3
check('frf: MDOF with three modes', T.checkDone(md, s))

// "Do it for me" leaves the screen the check wants: simulate each action's effect on the store
function simulate(snap, a) {
  const ids = (sound) => { if (T.idsOf(snap, sound).length < T.soundFiles(sound).length) withFiles(snap, sound, `${sound.id}-`); return T.idsOf(snap, sound) }
  switch (a.kind) {
    case 'open': { const i = ids(a.sound); snap.selectedId = i[0]; snap.compareIds = i.slice(1); snap.deltaMode = false
      if (a.calibrate) i.forEach((x) => { snap.calibrations[x] = 100 })
      if (a.view) snap.viewMode = a.view; if (a.metric) snap.metricKey = a.metric; break }
    case 'calibrateFromCalibrator': { const [x] = ids(a.target); snap.calibrations[x] = 100; snap.selectedId = x; break }
    case 'view': snap.metricKey = 'none'; snap.viewMode = a.view; break
    case 'metric': snap.viewMode = 'normal'; snap.metricKey = a.metric; break
    case 'delta': snap.metricKey = 'none'; snap.viewMode = 'normal'; snap.deltaMode = true; break
    case 'frf': { // openFrfExample: force -> Acel. 1 (or all three), the example's averaging; the page then computes
      const name = T.frfExampleFileName(a.example)
      snap.frf = { inputs: [{ file: name, col: 0 }], outputs: (a.responses === 'all' ? [1, 2, 3] : [1]).map((col) => ({ file: name, col })),
        view: a.view, result: { estimator: a.estimator ?? 'H1', averaging: a.example === 'hammer' ? 'impact' : 'welch' },
        fitModes: a.view === 'mdof' ? 3 : 0 }
      break }
    case 'batch': { // the student then clicks Compute: the run has the ticked metrics on the ticked files
      snap.batch = { keys: a.metrics, rows: a.sound ? T.idsOf(snap, a.sound).length : snap.files.length }
      if (a.annoyance) snap.batchAnnoyance = [a.annoyance]; break }
  }
}
const unmet = []
for (const tr of T.TRAILS) {
  const snap = base()
  for (const st of tr.steps) {
    if (st.action) simulate(snap, st.action)
    if (st.check.kind !== 'manual' && !T.checkDone(st.check, snap)) unmet.push(`${tr.id}.${st.id}`)
  }
}
check('following "Do it for me" step by step ticks every step', unmet.length === 0, unmet.join(', '))

// ── progress ────────────────────────────────────────────────────────────────────────────────────────────────────
const first = T.trailById('first')
check('empty or broken memory', JSON.stringify(T.parseMemory(null)) === JSON.stringify({ active: null, step: 0, progress: {} }) && T.parseMemory('{x').active === null)
const m = T.parseMemory(JSON.stringify({ active: 'first', step: 99, progress: { first: { achieved: ['open', 'nope', 'open', 3], answers: { calibrate: [1, 7], open: [0] } }, ghost: {} } }))
check('memory: step clipped to the end', m.active === 'first' && m.step === first.steps.length)
check('memory: unknown steps and trails dropped, duplicates removed', JSON.stringify(m.progress.first.achieved) === '["open"]' && !('ghost' in m.progress))
check('memory: answers out of range become -1, steps without questions dropped', JSON.stringify(m.progress.first.answers) === '{"calibrate":[1]}')
check('memory: unknown active trail', T.parseMemory('{"active":"zzz","step":2}').active === null)

const p = T.emptyProgress()
const cal = first.steps.find((x) => x.id === 'calibrate')
check('step not complete before its task', !T.stepComplete(cal, p))
p.achieved.push('calibrate')
check('task done but question open', !T.stepComplete(cal, p) && !T.quizAnswered(cal, p))
p.answers.calibrate = [0]
check('answered (even wrong) → complete', T.stepComplete(cal, p))
check('score counts right answers', JSON.stringify(T.score(first, p)) === JSON.stringify({ right: 0, total: first.steps.reduce((n, x) => n + (x.quiz?.length ?? 0), 0) }))
check('resume at the first step not complete', T.resumeStep(first, p) === 0 && T.completed(first, p) === 1)
p.achieved.push('open')
check('resume moves on', T.resumeStep(first, p) === 2)
const senses = T.trailById('senses'), match = senses.steps.find((x) => x.check.kind === 'none')
check('a questions-only step completes once answered', !T.stepComplete(match, T.emptyProgress()) && T.stepComplete(match, { achieved: [], answers: { [match.id]: match.quiz.map(() => 0) } }))

// ── wiring and texts ─────────────────────────────────────────────────────────────────────────────────────────────
const used = new Set()
for (const f of ['components/TrailPanel.tsx', 'pages/Docs/TrailsDoc.tsx', 'pages/PostProcessing/PostProcessingPage.tsx']) {
  for (const k of read(f).matchAll(/t\('((?:trail|busy|docs)\.[A-Za-z.]+)'/g)) used.add(k[1])
}
used.add('docs.trails')
const missing = [...used].filter((k) => !(k in PT) || !(k in EN))
check('every text of the panel and page exists in PT and EN', missing.length === 0, missing.join(', '))
check('the panel is rendered once in Layout', (read('components/Layout.tsx').match(/<TrailPanel \/>/g) ?? []).length === 1)
check('Documentation has the page', read('pages/Docs/DocsPage.tsx').includes("key: 'trilhas'") && read('pages/Docs/DocsPage.tsx').includes('<TrailsDoc />'))
check('the empty Post-Processing page links it', read('pages/PostProcessing/PostProcessingPage.tsx').includes('to="/docs/trilhas"'))
check('the empty System Analysis page links the frf path and the examples', read('pages/SystemAnalysis/SystemAnalysisPage.tsx').includes('to="/docs/trilhas#trilha-frf"') && read('pages/SystemAnalysis/SystemAnalysisPage.tsx').includes('<ExamplesDialog kind="frf"'))
check('"Do it for me" opens an example with its averaging (hammer = impact)', /averaging: id === 'hammer' \? 'impact' : 'welch'/.test(read('api/exampleFrf.ts')))
check('tours stay closed while a path runs', read('components/TourHost.tsx').includes('useTrails.getState().active'))
check('the panel is not a modal dialog', !/aria-modal/.test(read('components/TrailPanel.tsx')))

done()
