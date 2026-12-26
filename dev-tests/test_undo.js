// Undo / redo of processing steps (utils/undoStack.ts, #57). Run: cd frontend && node ../dev-tests/test_undo.js
const fs = require('fs'), path = require('path')
const { loadTs, check, done } = require('./ts_load')
const U = loadTs('utils/undoStack.ts')

const file = (id, parent) => ({ audioId: id, name: id + '.wav', path: '/api/processing/filter', body: { audio_id: parent }, parents: [parent] })
const entry = (seq, id, parent) => ({ seq, kind: 'filter', detail: '', sourceId: parent, sourceName: parent, files: [file(id, parent)], selectedBefore: parent, selectedAfter: id })

let s = U.EMPTY
s = U.push(s, entry(1, 'b', 'a'))
s = U.push(s, entry(2, 'c', 'b'))
check('steps pile up', s.done.length === 2 && U.canUndo(s) && !U.canRedo(s))

let r = U.afterUndo(s, { c: { cal: 100, fsv: 1, channels: null } })
check('undo takes the last step and keeps its snapshot for redo', r.entry.seq === 2 && r.state.done.length === 1 && r.state.undone[0].snapshot.c.cal === 100)
s = r.state
r = U.afterRedo(s)
check('redo puts it back on top, without the snapshot', r.entry.seq === 2 && r.state.done[1].seq === 2 && r.state.undone.length === 0 && r.state.done[1].snapshot === undefined)
check('undo / redo with nothing to do change nothing', U.afterUndo(U.EMPTY, {}).entry === null && U.afterRedo(U.EMPTY).entry === null)

s = U.afterUndo(r.state, {}).state
s = U.push(s, entry(3, 'd', 'b'))
check('a new step clears what could be redone', s.undone.length === 0 && s.done.map((e) => e.seq).join() === '1,3')

let big = U.EMPTY
for (let i = 0; i < U.MAX_STEPS + 5; i++) big = U.push(big, entry(i, 'x' + i, 'a'))
check('the history keeps the last MAX_STEPS steps', big.done.length === U.MAX_STEPS && big.done[0].seq === 5)

// prune: files removed by hand
let p = U.push(U.push(U.EMPTY, entry(1, 'b', 'a')), entry(2, 'c', 'a'))
check('a done step whose file was removed leaves the history', U.prune(p, new Set(['a', 'c'])).done.map((e) => e.seq).join() === '2')
check('prune returns the same state when nothing changes', U.prune(p, new Set(['a', 'b', 'c'])) === p)
let q = U.afterUndo(U.afterUndo(U.push(U.push(U.EMPTY, entry(1, 'b', 'a')), entry(2, 'c', 'b')), {}).state, {}).state
check('an undone step stays while its source can be remade by redo', U.prune(q, new Set(['a'])).undone.length === 2)
check('an undone step whose source was removed leaves the history', U.prune(q, new Set([])).undone.length === 1 && U.prune(q, new Set([])).undone[0].seq === 2)

// describe
const d = (p, b, n) => U.describe('/api/processing/' + p, b, n)
check('filter with a band', JSON.stringify(d('filter', { filter_type: 'Band-pass', cutoff: [500, 2000] })) === JSON.stringify({ kind: 'filter', detail: 'Band-pass 500–2000 Hz' }))
check('filter with one cut-off and a harmonic notch', d('filter', { filter_type: 'Low-pass', cutoff: 1000 }).detail === 'Low-pass 1000 Hz' && d('filter', { filter_type: 'Harmonic Notch', cutoff: null, fundamental: 50 }).detail === 'Harmonic Notch f0 50 Hz')
check('window, weighting, loudness', d('window', { window_type: 'Hann' }).detail === 'Hann' && d('weighting', { curve: 'A' }).kind === 'weighting' && d('loudness_adj', {}).kind === 'loudness')
check('ramps', d('fade', { fade_in_ms: 10, fade_out_ms: 20 }).kind === 'fade' && d('fade', { fade_in_ms: 10, fade_out_ms: 20 }).detail === '10 / 20 ms')
check('orders', d('order-filter', { vk_orders: '2,4' }, 1).kind === 'orderFilter' && d('order-split', { vk_orders: '2,4' }, 3).detail === '2,4' && d('order-split', {}, 3).kind === 'orderSplit')

// Wiring: every processing request is recorded, the toolbar has the bar, the shortcuts reach it, PT/EN keys match
const src = (p) => fs.readFileSync(path.join(__dirname, '../frontend/src', p), 'utf8')
const api = src('api/processingApi.ts')
check('post() and splitOrders() put the step in the history', (api.match(/remember\(/g) || []).length === 3)
check('Post-Processing shows the undo bar', src('pages/PostProcessing/PostProcessingPage.tsx').includes('<UndoBar'))
check('Ctrl+Z reaches undo / redo', /case 'undo':[\s\S]*undo\(s\.sessionId\)/.test(src('hooks/useShortcuts.ts')))
const keys = (l) => [...src(`i18n/locales/${l}/undo.ts`).matchAll(/'((?:undo|busy)\.[^']+)'/g)].map((m) => m[1]).sort().join()
check('PT and EN keys match', keys('pt') === keys('en') && keys('pt').includes('undo.kind.orderSplit'))
const kinds = ['filter', 'window', 'fade', 'weighting', 'loudness', 'orderFilter', 'orderSplit', 'other']
check('every kind of step has a name', kinds.every((k) => keys('pt').includes('undo.kind.' + k)))
done()
