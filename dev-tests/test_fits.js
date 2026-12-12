// What-fits decisions in the browser (utils/fits.ts) from a table in the format of GET /api/limits/table.
// The numbers of the table are the ones the server publishes for a 2 GB host (backend/utils/limits.py: time cap 75 s, cost model); the expected
// lengths are worked out by hand from them: time bound (75 - base) / per_s, memory bound (free / 1.25 - base) / per_s. Run: node dev-tests/test_fits.js
const { loadTs, check, close, done } = require('./ts_load')
const F = loadTs('utils/fits.ts')

const table = {
  enabled: true, memory_limit_mb: 2048, free_mb: 1750, max_compute_s: 75, max_audio_seconds: 240, safety: 1.25,
  metrics: {
    roughness_dw: { label: 'x', fits_s_48k: (75 - 1.0) / 2.5, bound: 'time', time: [1.0, 2.5], memory: [5, 0.8], recorded_s_per_audio_s: null },       // 29.6 s
    loudness_ecma: { label: 'x', fits_s_48k: (1750 / 1.25 - 30) / 62, bound: 'memory', time: [4.0, 2.2], memory: [30, 62], recorded_s_per_audio_s: 2.0 }, // 22.1 s
    tonality_ecma: { label: 'x', fits_s_48k: 23.2, bound: 'memory', time: [1.7, 2.3], memory: [30, 60], recorded_s_per_audio_s: null },
    tonality_ecma_fast: { label: 'x', fits_s_48k: 23.2, bound: 'memory', time: [1.4, 1.5], memory: [30, 60], recorded_s_per_audio_s: null },
    sharpness_din: { label: 'x', fits_s_48k: 1200, bound: 'memory', time: null, memory: [5, 1.2], recorded_s_per_audio_s: null },
    ipm: { label: 'x', fits_s_48k: null, bound: null, time: null, memory: null, recorded_s_per_audio_s: null },
  },
}
const off = { ...table, enabled: false, metrics: Object.fromEntries(Object.entries(table.metrics).map(([k, m]) => [k, { ...m, fits_s_48k: null, bound: null }])) }

let c = F.checkFit(table, 'roughness_dw', 20, 48000)
check('20 s fits roughness D&W (29.6 s)', c.fits && c.limited && c.bound === 'time' && close(c.fitsS, 29.6, 1e-9), c)
c = F.checkFit(table, 'roughness_dw', 40, 48000)
check('40 s does not fit roughness D&W', !c.fits && close(c.fitsS, 29.6, 1e-9), c)
c = F.checkFit(table, 'roughness_dw', 29.6, 48000)
check('exactly the limit fits (the server refuses only above it)', c.fits, c)
c = F.checkFit(table, 'roughness_dw', 20, 96000)
check('96 kHz: the length that fits is halved (14.8 s), so 20 s does not fit', !c.fits && close(c.fitsS, 14.8, 1e-9), c)
c = F.checkFit(table, 'roughness_dw', 14, 44100)
check('44.1 kHz counts as 48 kHz, as on the server (max(fs, 48000))', c.fits && close(c.fitsS, 29.6, 1e-9), c)
check('memory bound', F.checkFit(table, 'loudness_ecma', 30, 48000).bound === 'memory' && !F.checkFit(table, 'loudness_ecma', 30, 48000).fits)
check('Tonality Fast has its own entry', F.tableKey('tonality_ecma', 'fast') === 'tonality_ecma_fast' && F.tableKey('tonality_ecma', 'exact') === 'tonality_ecma' && F.tableKey('ipm', 'fast') === 'ipm')
check('a metric without a limit always fits and is not "limited"', (c = F.checkFit(table, 'ipm', 1e6, 48000), c.fits && !c.limited && c.fitsS === null))
check('limits off (local run): everything fits, nothing limited', (c = F.checkFit(off, 'loudness_ecma', 1e5, 48000), c.fits && !c.limited))
check('no table yet or an unknown metric: nothing announced', F.checkFit(null, 'loudness_ecma', 99, 48000).fits && F.checkFit(table, 'nope', 99, 48000).fits)

// Section length offered
check('offered length: 95 % of the limit, down to 0.1 s (22.1 s -> 20.9 s)', close(F.sectionLength(22.1), 20.9, 1e-9), F.sectionLength(22.1))
check('offered length is under the limit', F.sectionLength(29.6) < 29.6)
check('nothing is offered when less than 0.5 s fits', F.sectionLength(0.4) === null && F.sectionLength(0.5) === null && F.sectionLength(0.6) === 0.5, [F.sectionLength(0.4), F.sectionLength(0.5), F.sectionLength(0.6)])

// Time
let e = F.estimateSeconds(table, 'roughness_dw', 20, 48000)
check('time model: 1.0 + 2.5 * 20 = 51 s', e && !e.recorded && close(e.s, 51, 1e-9), e)
e = F.estimateSeconds(table, 'roughness_dw', 20, 96000)
check('time model at 96 kHz: 1.0 + 2.5 * 20 * 2 = 101 s', e && close(e.s, 101, 1e-9), e)
e = F.estimateSeconds(table, 'loudness_ecma', 10, 48000)
check('a recorded rate wins over the model: 2.0 s per audio s * 10 s = 20 s', e && e.recorded && close(e.s, 20, 1e-9), e)
check('a quick metric has no time estimate', F.estimateSeconds(table, 'sharpness_din', 20, 48000) === null)
check('limits off and nothing recorded: no model estimate', F.estimateSeconds(off, 'roughness_dw', 20, 48000) === null)
check('limits off but recorded: the recorded estimate still shows', (e = F.estimateSeconds(off, 'loudness_ecma', 5, 48000), e && e.recorded && close(e.s, 10, 1e-9)))

done()
