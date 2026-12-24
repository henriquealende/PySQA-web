// Tabs of Post-Processing (#336): the metric catalogue, its texts and how the store moves between the tabs. Run from frontend/: node ../dev-tests/test_metric_tabs.js
const fs = require('fs'), path = require('path')
const { loadTs, check, done } = require('./ts_load')
const C = loadTs('utils/metricCatalog.ts')
const { MODEL_METRICS } = loadTs('utils/batchModels.ts')
const src = (f) => fs.readFileSync(path.join(__dirname, '../frontend/src', f), 'utf8')

const keys = C.METRIC_GROUPS.flatMap((g) => g.items)
const every = [...MODEL_METRICS]
check('every metric is in one group, once', keys.length === new Set(keys).size && every.length === keys.length && every.every((k) => keys.includes(k)), every.filter((k) => !keys.includes(k)))
const drop = src('components/MetricSelector.tsx')
check('the drop-down of the Orders view offers the same metrics', keys.every((k) => drop.includes(`key: '${k}'`)))
for (const lang of ['pt', 'en']) {
  const T = loadTs(`i18n/locales/${lang}/metrics.ts`).default
  const need = [...keys.flatMap((k) => ['n', 'full', 'd'].map((s) => `mc.${k}.${s}`)), ...['all', 'recent', ...C.METRIC_GROUPS.map((g) => g.id)].map((g) => `mc.g.${g}`)]
  check(`${lang}: names, descriptions and groups`, need.every((k) => T[k] && T[k].trim()), need.filter((k) => !T[k]))
  check(`${lang}: a description fits a card (≤ 90 characters)`, keys.every((k) => T[`mc.${k}.d`].length <= 90), keys.filter((k) => T[`mc.${k}.d`].length > 90))
}

check('group of a metric', C.groupOf('sharpness_din') === 'sharpness' && C.groupOf('none') === null)
const r = keys.slice(0, 6).reduce((a, k) => C.pushRecent(a, k), [])
check('recent: newest first, at most 5', r.length === C.MAX_RECENT && r[0] === keys[5] && !r.includes(keys[0]))
check('recent: one already there keeps its place, none is not kept', C.pushRecent(r, r[3]) === r && C.pushRecent(r, 'none') === r)
check('recent read back: unknown keys, repeats and junk dropped', C.parseRecent('["ipm","fluctuation_strength","ipm",3]').join() === 'ipm' && C.parseRecent('{"a":1}').length === 0 && C.parseRecent('x').length === 0 && C.parseRecent(null).length === 0)

// how the store moves between the tabs
const T = loadTs('utils/ppTabs.ts')
let s = { ...T.TAB_START }
const go = (patch) => { s = { ...s, ...patch } }
const PV = loadTs('utils/processPreview.ts')
const act = { openProcess: () => go(T.openProcess()), setViewMode: (v) => go(T.showView(v)), setMetricKey: (k) => go(T.showMetric(s, k)), openViews: () => go(T.openViews(s)), openMetrics: () => go(T.openMetrics(s)) }
const onMetrics = () => T.onMetricsTab(s)
act.setViewMode('octave'); act.setMetricKey('none')
act.openMetrics()
check('Metrics with nothing chosen: the catalogue', onMetrics() && s.metricKey === 'none')
act.setMetricKey('sharpness_din')
act.openViews()
check('View comes back to the 1/3 octave', !onMetrics() && s.viewMode === 'octave' && s.metricKey === 'none')
act.openMetrics()
check('Metrics comes back to the sharpness', onMetrics() && s.metricKey === 'sharpness_din')
act.openMetrics()
check('pressing the open tab changes nothing', s.metricKey === 'sharpness_din' && s.lastView === 'octave')
act.setMetricKey('none')
check('All metrics (or cancelling) stays in the tab, choosing', onMetrics() && s.metricKey === 'none')
act.openViews(); act.openMetrics()
check('a metric given up is not calculated again by the tab', s.metricKey === 'none')
act.setMetricKey('ipm'); act.setViewMode('normal'); act.setMetricKey('none')
check('Time & frequency from a metric shows the view (it kept the metric before)', !onMetrics())
act.setMetricKey('none'); act.setViewMode('orders')
check('a learning path or example that opens a view leaves the tab', !onMetrics() && s.viewMode === 'orders')
act.setViewMode('normal'); act.setMetricKey('loudness_zwk')
check('one that opens a metric shows the Metrics tab', onMetrics())

// Process (#337) covers the tab under it and gives it back
act.openMetrics(); act.setMetricKey('ipm'); act.openProcess()
check('Process is the tab on screen, over the metric', T.currentTab(s) === 'process' && s.metricKey === 'ipm')
act.openMetrics()
check('Metrics after Process: the same metric', T.currentTab(s) === 'metrics' && s.metricKey === 'ipm')
act.setViewMode('envelope'); act.setMetricKey('none'); act.openProcess(); act.openViews()
check('View after Process: the same view', T.currentTab(s) === 'views' && s.viewMode === 'envelope')
act.openProcess(); act.setViewMode('normal'); act.setMetricKey('sii_ansi')
check('a metric opened from elsewhere leaves Process', T.currentTab(s) === 'metrics')
for (const lang of ['pt', 'en']) {
  const X = loadTs(`i18n/locales/${lang}/process.ts`).default
  check(`${lang}: every tool has a name and what it does`, PV.PROC_TOOLS.every((k) => X[`pr.tool.${k}`] && (k === 'orders' ? X['pr.orders'] : X[`pr.desc.${k}`])))
}

// Findings of the usability evaluation (#338)
check('a new language draws a new chart (Plotly kept a placeholder axis range)', /key: lang/.test(src('components/Plot.tsx')))
const panel = src('components/ProcessPanel.tsx')
check('Compare with the original: the original is A', /selectFile\(source!\.audio_id\); setCompareIds\(\[file\.audio_id\]\)/.test(panel))
check('a step already applied is not offered again on its result', /const ready = applied \? false/.test(panel))
check('the folded result says the file is not calibrated', src('components/plot/ResultCard.tsx').includes('data-testid="folded-uncal"'))

// A chart on a phone (#341): the page scrolls under the finger
const plot = src('components/Plot.tsx')
check('touches stay away from Plotly until the button turns them on', /if \(!el \|\| on\) return/.test(plot) && /addEventListener\('touchstart', keep, \{ capture: true/.test(plot))
check('no view is a scroll area of its own on a phone (it held the swipe)', ['Envelope', 'Normal', 'Octave', 'Metric'].every((v) => !src(`components/plot/${v}View.tsx`).includes('overflow-y-auto sm:overflow-visible')))
const { spacedTicks } = loadTs('utils/ticks.ts')
const st = spacedTicks({ tickvals: [0.2, 0.3, 0.7, 1.4, 2.5, 5, 8.5, 13, 17, 21, 23, 24], ticktext: [...'abcdefghijkl'], range: [0, 24] })
check('top axis: labels at least a tenth of the axis apart, with their texts', st.tickvals.every((v, i, a) => !i || v - a[i - 1] >= 2.4) && st.ticktext.length === st.tickvals.length && st.ticktext.at(-1) === 'l' && st.tickvals.length >= 6, JSON.stringify(st))

const page = src('pages/PostProcessing/PostProcessingPage.tsx')
check('the three tabs are outside the side panel', ['tab-views', 'tab-metrics', 'tab-process'].every((id) => page.indexOf(`data-testid="${id}"`) > page.indexOf('</aside>')))
check('the processing button of a row is not hidden until hover', !src('components/AudioList.tsx').split('onEdit(f.audio_id)')[0].includes('opacity-0'))
done()
