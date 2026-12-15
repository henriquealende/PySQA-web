// Time-frequency cursors of the spectrogram (utils/tfCursor.ts, #55). Expected values worked out by hand.
// Run: cd frontend && node ../dev-tests/test_tf_cursor.js
const fs = require('fs'), path = require('path')
const { loadTs, check, close, done } = require('./ts_load')
const C = loadTs('utils/tfCursor.ts')

// Grid: t = 0.5, 1.0, 1.5 s (absolute, a section from 0.25 s); f = 100, 200, 400, 800 Hz; z[fi][ti] = 10·fi + ti
const g = { t: [0.5, 1.0, 1.5], f: [100, 200, 400, 800], z: [[0, 1, 2], [10, 11, 12], [20, 21, null], [30, 31, 32]] }

check('nearest time', C.nearestIndex(g.t, 0.74) === 0 && C.nearestIndex(g.t, 0.76) === 1 && C.nearestIndex(g.t, 1.74) === 2)
check('half a step outside the axis is still in, more is out', C.nearestIndex(g.t, 0.25) === 0 && C.nearestIndex(g.t, 0.24) === -1 && C.nearestIndex(g.t, 1.76) === -1)
// 290 Hz: nearer 200 linearly (90 < 110) but nearer 400 in log (log 290/200 = 0.372 > log 400/290 = 0.322)
check('linear frequency snapping', C.nearestIndex(g.f, 290) === 1)
check('log frequency snapping', C.nearestIndex(g.f, 290, true) === 2)
check('empty axis and NaN', C.nearestIndex([], 1) === -1 && C.nearestIndex(g.t, NaN) === -1)

const r1 = C.readAt(g, { t: 0.9, f: 210 })
check('reads the cell centre and its level', r1 && r1.t === 1.0 && r1.f === 200 && r1.level === 11, JSON.stringify(r1))
check('a missing level reads null', C.readAt(g, { t: 1.5, f: 400 }).level === null)
check('a point outside the file (another section) reads null', C.readAt(g, { t: 3, f: 200 }) === null && C.readAt(null, { t: 1, f: 100 }) === null)

const r2 = C.readAt(g, { t: 1.5, f: 800 })
const d = C.delta(r1, r2)
check('delta 2 − 1: time, frequency, octaves, level', close(d.dt, 0.5) && d.df === 600 && close(d.octaves, 2) && d.dL === 21, JSON.stringify(d))
check('delta without a level has dL null', C.delta(r1, C.readAt(g, { t: 1.5, f: 400 })).dL === null)
check('delta needs both cursors', C.delta(r1, null) === null)

let s = C.place([null, null], 0, { t: 1, f: 100 })
check('first click places cursor 1, then cursor 2 is next', s.cursors[0].t === 1 && s.cursors[1] === null && s.active === 1)
s = C.place(s.cursors, s.active, { t: 2, f: 200 })
s = C.place(s.cursors, s.active, { t: 3, f: 300 })
check('clicks alternate between the cursors', s.cursors[0].t === 3 && s.cursors[1].t === 2 && s.active === 1)

// Wiring: the view uses the bar, both languages have the same keys
const view = fs.readFileSync(path.join(__dirname, '../frontend/src/components/plot/SpectrogramView.tsx'), 'utf8')
check('SpectrogramView draws the cursor bar and handles clicks', view.includes('<TfCursorBar') && view.includes('onClick={onClick}'))
const keys = (l) => [...fs.readFileSync(path.join(__dirname, `../frontend/src/i18n/locales/${l}/tfcursor.ts`), 'utf8').matchAll(/'(tfc\.[^']+)'/g)].map((m) => m[1]).sort().join()
check('PT and EN keys match', keys('pt') === keys('en') && keys('pt').length > 0)
done()
