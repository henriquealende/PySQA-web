// Roadmap page (frontend/src/pages/Roadmap): content checks and the live-status rules. No network. Run from frontend/: node ../dev-tests/test_roadmap.js
const { loadTs, check, done } = require('./ts_load')
const R = loadTs('pages/Roadmap/roadmap.ts')
const L = loadTs('pages/Roadmap/live.ts')
const fs = require('fs'), path = require('path')

const ids = R.PHASES.flatMap((p) => [p.id, ...p.items.map((i) => i.id)])
check('ids of phases and items are unique', new Set(ids).size === ids.length)
const texts = [...R.PHASES.flatMap((p) => [p.title, p.summary, ...p.items.map((i) => i.title)]), ...R.MODULES.flatMap((m) => m.features)]
check('every text has PT and EN', texts.every((x) => x && x.pt && x.pt.trim() && x.en && x.en.trim()))
const issues = R.PHASES.flatMap((p) => p.items.map((i) => i.issue).filter((n) => n != null))
check('an issue is named by one item only', new Set(issues).size === issues.length)
check('open phases have a milestone; finished ones a version and a PR',
  R.PHASES.every((p) => (p.status === 'done' ? p.version && p.pr : p.milestone)))
check('items of open phases name their issue', R.PHASES.filter((p) => p.status !== 'done').every((p) => p.items.every((i) => Number.isInteger(i.issue))))
const AREAS = ['pp', 'batch', 'sa', 'daq', 'ap', 'jury', 'docs', 'infra']
check('areas are known', R.PHASES.every((p) => p.items.every((i) => AREAS.includes(i.area))))

// i18n: every key the page builds exists in both languages
const keys = (lang) => Object.keys(loadTs(`i18n/locales/${lang}/roadmap.ts`).default)
const pt = keys('pt'), en = keys('en')
check('PT and EN have the same keys', pt.length === en.length && pt.every((k) => en.includes(k)))
const needed = [...['done', 'next', 'planned', 'continuous', 'later'].map((s) => `rm.phase.${s}`),
  ...['done', 'progress', 'decision', 'blocked', 'open'].map((s) => `rm.item.${s}`), ...AREAS.map((a) => `rm.area.${a}`), 'nav.roadmap']
check('status, area and nav keys exist', needed.every((k) => pt.includes(k)), needed.filter((k) => !pt.includes(k)))
const version = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'frontend', 'package.json'), 'utf8')).version
check('the newest finished phase is the current version (move phases when releasing)',
  R.PHASES.filter((p) => p.status === 'done').some((p) => p.version === version), version)

// live rules
const raw = [
  { number: 20, title: 'a', state: 'open', labels: [{ name: 'status: in-progress' }], html_url: 'u', updated_at: '2026-12-12T10:00:00Z' },
  { number: 21, title: 'b', state: 'closed', labels: [], html_url: 'u', updated_at: '2026-12-11T10:00:00Z' },
  { number: 25, title: 'c', state: 'open', labels: [{ name: 'status: needs-decision' }], html_url: 'u', updated_at: '2026-12-10T10:00:00Z' },
  { number: 26, title: 'd', state: 'open', labels: ['status: blocked'], html_url: 'u', updated_at: '2026-12-10T10:00:00Z' },
  { number: 99, title: 'pr', state: 'open', labels: [], pull_request: {}, html_url: 'u', updated_at: '2026-12-13T10:00:00Z' },
  { number: 98, title: 'old pr', state: 'closed', labels: [], pull_request: {}, html_url: 'u', updated_at: '2026-12-13T10:00:00Z' },
  'junk', { title: 'no number' },
]
const parsed = L.parseIssues(raw)
check('parseIssues keeps only well-formed entries and reads labels as objects or strings', parsed.length === 6 && parsed[3].labels[0] === 'status: blocked')
check('parseIssues of a non-array (an API error body) is empty', L.parseIssues({ message: 'rate limit' }).length === 0)
const live = new Map(parsed.map((i) => [i.number, i]))
const st = (issue, phase = 'next') => L.itemStatus({ id: 'x', area: 'pp', title: { pt: 'x', en: 'x' }, issue }, phase, live)
check('in-progress label', st(20) === 'progress')
check('closed issue = done, whatever the phase', st(21) === 'done')
check('needs-decision', st(25) === 'decision')
check('blocked', st(26) === 'blocked')
check('unknown issue in an open phase = open', st(1234) === 'open')
check('no live data: a finished phase is done, an open one open', L.itemStatus({ id: 'x', area: 'pp', title: {} }, 'done', null) === 'done' && st(20, 'next') !== undefined && L.itemStatus({ id: 'x', area: 'pp', title: {}, issue: 20 }, 'next', null) === 'open')
const now = L.workingNow(parsed)
check('working now = open PRs and in-progress issues, newest first', now.map((i) => i.number).join() === '99,20')
const p = L.progress([{ issue: 20 }, { issue: 21 }, { issue: 25 }], 'next', live)
check('progress counts closed issues', p.done === 1 && p.total === 3)
done()
