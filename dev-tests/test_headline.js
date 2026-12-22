// The headline value the result card shows is the one exports and the report write (#280): utils/headline.ts.
// Run from frontend/: node ../dev-tests/test_headline.js
const { loadTs, check, done } = require('./ts_load')
const H = loadTs('utils/headline.ts')
const zwk = { global: 21.6, stats: { exceeded: { 5: 21.96, 10: 21.9, 50: 21.5, 90: 21.0, 95: 20.9 } } }
const a = H.headlineOf('loudness_zwk', zwk, 'timevarying')
check('ISO 532-1, time-varying (the default): N5', a.kind === 'n5' && a.value === 21.96, JSON.stringify(a))
check('ISO 532-1 with no method given: N5, as the card', H.headlineOf('loudness_zwk', zwk, undefined).kind === 'n5')
const b = H.headlineOf('loudness_zwk', zwk, 'stationary')
check('ISO 532-1, stationary: the stationary N', b.kind === 'nst' && b.value === 21.6, JSON.stringify(b))
check('ISO 532-1 with no curve: the stationary N', H.headlineOf('loudness_zwk', { global: 3 }, 'timevarying').kind === 'nst')
check('another metric: its global value', H.headlineOf('sharpness_din', { global: 1.9, stats: zwk.stats }, 'timevarying').value === 1.9)
check('no result: no value', H.headlineOf('loudness_zwk', null, 'timevarying').value === null)
done()
