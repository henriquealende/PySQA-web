// Comparison of several files: palette, delta curves, listening keys, migration of the saved comparison. Pure utils, no browser.
// Run: node dev-tests/test_compare.js
const { loadTs, check, close, done } = require('./ts_load')
const C = loadTs('utils/compare.ts')

// ── Palette ──
const P = C.FILE_COLORS
check('palette: 8 colours, 8 dash styles', P.length === 8 && C.FILE_DASH.length === 8 && C.MAX_COMPARED_FILES === 8)
check('palette: all different', new Set(P).size === P.length)
const minContrast = Math.min(...P.map(c => C.contrast(c, C.CHART_BACKGROUND)))
check(`palette: contrast against the chart background >= 4.5 (min ${minContrast.toFixed(2)})`, minContrast >= 4.5)
for (const kind of ['none', ...C.CVD_KINDS]) {
  let worst = Infinity, pair = ''
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
    // slots that are also told apart by a dashed line need less colour distance
    const lineDiffers = C.FILE_DASH[i] !== C.FILE_DASH[j]
    const d = C.colourDistance(P[i], P[j], kind) * (lineDiffers ? 1.6 : 1)
    if (d < worst) { worst = d; pair = `${i}/${j}` }
  }
  check(`palette: every pair apart under ${kind} (min effective dE ${worst.toFixed(1)} at ${pair})`, worst >= 18)
}

// ── Colour assignment ──
const list = ['f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'f10']
let a = C.assignColors(list, ['f3', 'f1'])
check('colours: a file keeps the slot of its list position whatever the selection', a.f3 === 3 && a.f1 === 1)
a = C.assignColors(list, ['f1', 'f3'])
check('colours: same result when the order of the selection changes', a.f3 === 3 && a.f1 === 1)
a = C.assignColors(list, ['f0', 'f8', 'f9'])   // f8 would repeat f0's slot
check('colours: two shown files never share a slot', new Set(Object.values(a)).size === 3, JSON.stringify(a))
a = C.assignColors(list, list.slice(0, 8))
check('colours: 8 files use the 8 slots', new Set(Object.values(a)).size === 8)
check('letters: A B C', C.letterOf(0) === 'A' && C.letterOf(1) === 'B' && C.letterOf(7) === 'H')

// ── Resampling and delta ──
let r = C.resampleLinear([0, 1, 2], [0, 10, 20], [0, 0.5, 1.5, 2, 2.5, -1])
check('resample: linear inside, null outside', r[0] === 0 && r[1] === 5 && r[2] === 15 && r[3] === 20 && r[4] === null && r[5] === null, JSON.stringify(r))
r = C.resampleLinear([0, 1], [1, null], [0.5])
check('resample: a gap stays a gap', r[0] === null)
// B is a time curve on a different grid and shorter than A: delta on A's time axis
const tA = [0, 0.5, 1, 1.5, 2], yA = [1, 2, 3, 4, 5]
const tB = [0, 0.8, 1.6], yB = [2, 4, 6]       // y = 2 + 2.5*t
let d = C.deltaOnAxis(tA, yA, tB, yB)
check('delta: values on the reference axis (B resampled)', close(d[0], 1) && close(d[1], (2 + 2.5 * 0.5) - 2) && close(d[2], (2 + 2.5) - 3), JSON.stringify(d))
check('delta: nothing outside the range of B', d[4] === null && d[3] === null ? true : d[3] !== null && d[4] === null, JSON.stringify(d))
d = C.deltaOnAxis(tA, yA, tA, yA)
check('delta: a file against itself is zero', d.every(v => v === 0))
// specific curve on the Bark axis of two grids
const bA = Array.from({ length: 5 }, (_, i) => i * 6), sA = bA.map(b => 0.1 * b)
const bB = Array.from({ length: 49 }, (_, i) => i * 0.5), sB = bB.map(b => 0.1 * b + 1)
d = C.deltaOnAxis(bA, sA, bB, sB)
check('delta: specific curves on the common Bark axis', d.every(v => close(v, 1)), JSON.stringify(d))
// spectrum in dB: B 3 dB higher everywhere
const f = [100, 200, 400, 800], mA = [50, 60, 55, 40]
d = C.deltaOnAxis(f, mA, f, mA.map(v => v + 3))
check('delta: dB difference of two spectra', d.every(v => close(v, 3)))
// 1/3 octave by centre: B misses the top band and has an extra one
d = C.deltaByCentre([100, 125, 160], [10, 20, 30], [125, 160, 200], [22, null, 40])
check('delta: octave bands matched by centre', d[0] === null && d[1] === 2 && d[2] === null, JSON.stringify(d))
// One convention for the result card with one compared file or several: X − A, percentage relative to A (A = the selected reference)
const dv = C.deltaFromReference(10, 15)
check('delta from reference: X − A, relative to A', dv.delta === 5 && close(dv.percent, 50), JSON.stringify(dv))
const dvs = C.deltaFromReference(15, 10)
check('delta from reference: a smaller X is negative, percentage relative to A (not to X)', dvs.delta === -5 && close(dvs.percent, -100 / 3), JSON.stringify(dvs))
check('delta from reference: undefined when it cannot be defined', C.deltaFromReference(0, 4).delta === 4 && C.deltaFromReference(0, 4).percent === undefined
  && C.deltaFromReference(undefined, 4).delta === undefined && C.deltaFromReference(4, undefined).percent === undefined)
check('delta percent', close(C.deltaPercent(15, 10), 50) && close(C.deltaPercent(5, -10), 150) && C.deltaPercent(1, 0) === undefined && C.deltaPercent(undefined, 1) === undefined)

// ── Listening keys ──
check('keys: a, b, 1-8', C.listenIndexForKey('a', 4) === 0 && C.listenIndexForKey('B', 4) === 1 && C.listenIndexForKey('3', 4) === 2 && C.listenIndexForKey('1', 4) === 0)
check('keys: out of range or other keys do nothing', C.listenIndexForKey('5', 4) === null && C.listenIndexForKey('b', 1) === null && C.listenIndexForKey('x', 4) === null && C.listenIndexForKey('9', 8) === null && C.listenIndexForKey('0', 8) === null)
check('keys: 8 files, key 8', C.listenIndexForKey('8', 8) === 7)

// ── Saved comparison (configuration) ──
const { buildConfig, parseConfig } = loadTs('utils/analysisConfig.ts')
const cur = { spectrogram: { nfft: 2048 }, spectrum: { scaling: 'spectrum', nperseg: null, overlap: 50, window: 'hann' }, envelope: { smoothing_ms: 0, lpf_hz: null } }
const st = {
  viewMode: 'normal', metricKey: 'none', fieldType: 'free', precision: 'exact', octaveWeighting: 'Z', spectrogramParams: cur.spectrogram, spectrumParams: cur.spectrum,
  envelopeParams: cur.envelope, batchMetrics: [], batchAnnoyance: [], batchLimits: {}, batchModels: [], loudnessMethod: 'timevarying', batchStats: {},
  files: [{ audio_id: 'a', name: 'a.wav' }, { audio_id: 'b', name: 'b.wav' }, { audio_id: 'c', name: 'c.wav' }], calibrations: {}, fsVoltages: {}, sections: {},
  selectedId: 'a', compareIds: ['c', 'b'], deltaMode: true,
}
const cfg = buildConfig(st)
check('config: the comparison is saved by file name', cfg.compare.reference === 'a.wav' && cfg.compare.others.join() === 'c.wav,b.wav' && cfg.compare.delta === true, JSON.stringify(cfg.compare))
const back = parseConfig(JSON.stringify(cfg), cur)
check('config: the comparison is read back', back.compare.reference === 'a.wav' && back.compare.others.join() === 'c.wav,b.wav' && back.compare.delta === true)
const old = JSON.parse(JSON.stringify(cfg)); delete old.compare
check('config: an old file without a comparison reads as none', parseConfig(JSON.stringify(old), cur).compare.others.length === 0)
const legacy = JSON.parse(JSON.stringify(cfg)); delete legacy.compare; legacy.view.compareName = 'b.wav'
check('config: a legacy single "compare with" becomes a list of one', parseConfig(JSON.stringify(legacy), cur).compare.others.join() === 'b.wav')
const many = JSON.parse(JSON.stringify(cfg)); many.compare.others = Array.from({ length: 20 }, (_, i) => `f${i}.wav`).concat(['a.wav'])
const pm = parseConfig(JSON.stringify(many), cur).compare.others
check('config: at most 7 others, the reference is not one of them, no duplicates', pm.length === 7 && !pm.includes('a.wav'), JSON.stringify(pm))

// ── Export of several files: one column per file ──
const { mergeSheets } = loadTs('utils/mergeSheets.ts')
const fA = { letter: 'A', name: 'a.wav' }, fB = { letter: 'B', name: 'b.wav' }, fC = { letter: 'C', name: 'c.wav' }
const spec = (ys, fr = [100, 200, 400]) => [{ id: 'spectrum', name: 'Spectrum', columns: { 'Frequency (Hz)': fr, 'Magnitude (dBFS)': ys } }]
let m = mergeSheets('File', [{ file: fA, sheets: spec([1, 2, 3]) }, { file: fB, sheets: spec([4, 5, 6]) }, { file: fC, sheets: spec([7, 8], [100, 300]) }])[0].columns
check('export: one shared axis and one column per file', Object.keys(m).join('|') === 'Frequency (Hz)|Magnitude (dBFS) [A a]|Magnitude (dBFS) [B b]|Frequency (Hz) [C c]|Magnitude (dBFS) [C c]', Object.keys(m).join('|'))
check('export: a file on another axis brings its own axis', JSON.stringify(m['Frequency (Hz) [C c]']) === '[100,300]')
const sum = (g) => [{ id: 'summary', name: 'Summary', columns: { Metric: ['Loudness'], Global: [g] } }]
m = mergeSheets('File', [{ file: fA, sheets: sum(10) }, { file: fB, sheets: sum(12) }])[0].columns
check('export: the summary has a row per file', JSON.stringify(m.File) === '["A · a.wav","B · b.wav"]' && JSON.stringify(m.Global) === '[10,12]', JSON.stringify(m))
m = mergeSheets('File', [{ file: fA, sheets: spec([1, 2, 3]) }])[0].columns
check('export: a single file keeps its column names', Object.keys(m).join('|') === 'Frequency (Hz)|Magnitude (dBFS)')
done()
