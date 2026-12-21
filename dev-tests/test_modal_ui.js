// MDOF modal analysis view (utils/modal.ts, #50): stability codes, pole picking, MAC helpers, CSV.
// Run: cd frontend && node ../dev-tests/test_modal_ui.js
const { loadTs, check, done } = require('./ts_load')
const M = loadTs('utils/modal.ts')

const orders = [
  { order: 1, fn_hz: [40.1], zeta: [0.05], lambda_re: [-12], lambda_im: [252], code: ['o'] },
  { order: 2, fn_hz: [38.9, 101.8], zeta: [0.007, 0.008], lambda_re: [-1.65, -5.1], lambda_im: [244.5, 639.8], code: ['f', 'o'] },
  { order: 3, fn_hz: [38.9, 101.8, 150], zeta: [0.0065, 0.008, 0.2], lambda_re: [-1.6, -5.1, -190], lambda_im: [244.4, 639.8, 940], code: ['s', 'd', 'x'] },
]
const g = M.byCode(orders)
check('every pole lands in one group', Object.values(g).reduce((n, a) => n + a.length, 0) === 6)
check('unknown code counts as new', g.o.length === 3 && g.o.some((p) => p.fn_hz === 150))
check('poles keep their order', g.s[0].order === 3 && g.f[0].order === 2)

const a = g.s[0]
const b = g.f[0]                                  // the same mode at another order
const c = g.d[0]
let picked = M.togglePole([], c)
picked = M.togglePole(picked, a)
check('picked poles sorted by frequency', picked.map((p) => p.fn_hz).join() === '38.9,101.8')
check('another pole of the same mode replaces the choice', M.togglePole(picked, b).length === 2 && M.togglePole(picked, b)[0] === b)
check('the same pole clicked again is removed', M.togglePole(picked, a).length === 1 && M.togglePole(picked, a)[0] === c)
// #236: two modes 0.2 % apart (evaluation 1: 44.385 and 44.473 Hz) are both chosen; the same mode at another order still swaps
const p1 = { fn_hz: 44.385, zeta: 0.00818, lambda_re: -2.28, lambda_im: 278.88, order: 40 }
const p2 = { fn_hz: 44.473, zeta: 0.00820, lambda_re: -2.29, lambda_im: 279.43, order: 40 }
const p1b = { fn_hz: 44.3862, zeta: 0.00815, lambda_re: -2.273, lambda_im: 278.887, order: 39 }
check('#236: a mode 0.2 % away from a chosen one is added, not swapped', M.togglePole([p1], p2).length === 2)
check('#236: the same mode at another order (0.003 %) still replaces the choice', (() => { const r = M.togglePole([p1, p2], p1b); return r.length === 2 && r.includes(p1b) && !r.includes(p1) })())
check('#236: Shift + click always adds', M.togglePole([p1], p1b, undefined, true).length === 2)
check('#236: a pole as close in frequency but with another damping is another mode', M.togglePole([p1], { ...p1b, zeta: 0.02, lambda_re: -5.6 }).length === 2)

check('similar pairs above 0.9', JSON.stringify(M.similarPairs([[1, 0.95, 0.1], [0.95, 1, 0.2], [0.1, 0.2, 1]])) === '[[0,1]]')
check('MAC label colour readable', M.macTextColor(1) !== M.macTextColor(0))
const csv = M.modesCsv([{ fn_hz: 38.9, zeta: 0.0065, mpc: 1, shape_mag: [0.3, 1], shape_phase_deg: [0, 180] }], ['P1', 'P2'],
  { mode: 'Mode', fn: 'f', zeta: 'z', mpc: 'MPC', mag: 'mag', phase: 'ph' })
check('CSV: header and one row per mode', csv.split('\n').length === 2 && csv.includes('"mag P2"') && csv.split('\n')[1].startsWith('1,38.9000,0.6500,1,0.3,0,1,180'))
check('every code has a style', M.CODES.every((k) => M.CODE_STYLE[k] && M.CODE_STYLE[k].color))

// texts: same keys in PT and EN
const fs = require('fs'), path = require('path')
const keys = (l) => Object.keys(loadTs(`i18n/locales/${l}/modal.ts`).default).sort().join()
check('modal texts: same keys in PT and EN', keys('pt') === keys('en'))
const src = fs.readFileSync(path.join(__dirname, '../frontend/src/pages/SystemAnalysis/ModalPanel.tsx'), 'utf8')
const used = [...src.matchAll(/t\('(md\.[\w.]+)'/g)].map((m) => m[1])
const pt = loadTs('i18n/locales/pt/modal.ts').default
check('every md.* key used by the panel exists', used.every((k) => pt[k] !== undefined), used.filter((k) => pt[k] === undefined))
done()
