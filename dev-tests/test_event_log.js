// The event log and the notices that can be closed (issue #82): utils/eventLog.ts (how the list grows, repeats, the cap, filters, the text
// written for copy/download/bug report and its cut, what is read back from localStorage, notice keys), plus the PT/EN texts and the
// rule that every amber notice box of the Batch goes through components/Notice.tsx.
const fs = require('fs')
const path = require('path')
const { loadTs, check, done } = require('./ts_load')
const L = loadTs('utils/eventLog.ts')

let list = []
list = L.addEvent(list, { level: 'info', text: '  a   b ', t: 1000 })
check('text is cleaned', list[0].text === 'a b' && list[0].id === 1)
check('empty text is ignored', L.addEvent(list, { level: 'info', text: '   ', t: 1100 }) === list)
list = L.addEvent(list, { level: 'info', text: 'a b', t: 2000 })
check('a repeat within 5 s is counted', list.length === 1 && list[0].n === 2, list)
list = L.addEvent(list, { level: 'info', text: 'a b', t: 2000 + L.REPEAT_MS + 1 })
check('a repeat after 5 s is a new line', list.length === 2 && list[1].id === 2)
list = L.addEvent(list, { level: 'error', text: 'HTTP 400 /api/x: too short', t: 9000 })
list = L.addEvent(list, { level: 'error', text: 'too short', t: 9500 })
check('the error toast of a logged server error is merged', list.length === 3 && !list[2].n, list)
list = L.addEvent(list, { level: 'warn', text: 'too short', t: 9600 })
check('another level is another line', list.length === 4)

let big = []
for (let i = 0; i < 520; i++) big = L.addEvent(big, { level: 'calc', text: `c${i}`, t: i * 10000 })
check('capped at LOG_CAP, newest kept', big.length === L.LOG_CAP && big[0].text === 'c20' && big[big.length - 1].text === 'c519')
check('ids keep growing after the cap', big[big.length - 1].id === 520)

check('filter', L.filterEvents(list, 'error').length === 1 && L.filterEvents(list, 'all').length === 4)
check('unseen counts only errors and warnings after seenAt', L.unseen(list, 0) === 2 && L.unseen(list, 9550) === 1 && L.unseen(list, 1e9) === 0)
check('stamp format', /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(L.stamp(Date.now())))

const labels = { error: 'Erro', warn: 'Aviso', calc: 'Cálculo', info: 'Info' }
const text = L.formatLog(list, labels)
check('formatLog: one line per event, level and count', text.split('\n').length === 4 && /Info\s+a b \(×2\)$/.test(text.split('\n')[0]), text)

const long = Array.from({ length: 100 }, (_, i) => `line ${i} ` + 'x'.repeat(40)).join('\n')
const cut = L.tailForReport(long, 1000, '[cut]')
check('tailForReport: under the limit, newest lines, cut said first', cut.length <= 1000 && cut.startsWith('[cut]\n') && cut.endsWith(long.split('\n')[99]), cut.length)
check('tailForReport: short text untouched', L.tailForReport('abc', 1000, '[cut]') === 'abc')

check('parseStored: garbage', L.parseStored('{') .length === 0 && L.parseStored(null).length === 0 && L.parseStored('{"a":1}').length === 0)
const stored = L.parseStored(JSON.stringify([{ id: 1, t: 5, level: 'error', text: 'ok', n: 3 }, { id: 2, t: 6, level: 'evil', text: 'x' }, { id: 'x', t: 1, level: 'info', text: 'y' }]))
check('parseStored keeps only well-formed events', stored.length === 1 && stored[0].n === 3, stored)

check('noticeKey without signature is the id', L.noticeKey('batch.domain') === 'batch.domain')
check('noticeKey changes with the content', L.noticeKey('a', 'x|1') !== L.noticeKey('a', 'x|2') && L.noticeKey('a', 'x|1') === L.noticeKey('a', 'x|1'))

// Texts
const keysOf = (lang) => {
  const dir = path.join(__dirname, '../frontend/src/i18n/locales', lang)
  return new Set(fs.readdirSync(dir).flatMap((f) => [...fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/^\s*'([^']+)':/gm)].map((m) => m[1])))
}
const src = (f) => fs.readFileSync(path.join(__dirname, '../frontend/src', f), 'utf8')
const used = new Set(['components/Notice.tsx', 'components/EventLog.tsx', 'components/BugReportButton.tsx', 'components/AppHeader.tsx', 'pages/Batch/BatchPage.tsx',
  'api/http.ts', 'pages/Batch/useBatchRun.ts'].flatMap((f) => [...src(f).matchAll(/t\('((?:notice|log|set\.notices|bug\.(?:attachLog|logShow|logHide|logCut))[^']*)'/g)].map((m) => m[1])))
const dynamic = ['all', 'error', 'warn', 'calc', 'info'].map((f) => `log.f.${f}`).concat(['error', 'warn', 'calc', 'info'].map((l) => `log.lv.${l}`))
const needed = [...used].filter((k) => !k.endsWith('.')).concat(dynamic)
for (const lang of ['pt', 'en']) {
  const have = keysOf(lang)
  const missing = needed.filter((k) => !have.has(k))
  check(`${lang}: event log and notice texts exist`, missing.length === 0, missing)
}

// The Batch page has no amber box of its own any more: every notice can be closed
// (5 since #84: the "uncalibrated" notice became a chip of the summary row, with its text in an "i")
const batch = src('pages/Batch/BatchPage.tsx')
check('Batch notices go through <Notice>', !/bg-amber-400\/(10|5) border/.test(batch) && (batch.match(/<Notice /g) || []).length >= 5)
check('Batch: uncalibrated files are a chip with its explanation', /testId="sum-uncal"/.test(batch) && /pp\.batch\.uncalibratedLegend/.test(batch))
done()
