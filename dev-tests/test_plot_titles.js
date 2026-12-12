// Plotly 3 draws only `title: { text }`: components/plotTitles.ts converts the short form used across the charts (issue #39).
const { loadTs, check, done } = require('./ts_load')
const { normalizeTitles, normalizeTraceTitles } = loadTs('components/plotTitles.ts')

const lay = { title: 'Main', xaxis: { title: 'Time (s)', type: 'log' }, yaxis2: { title: { text: 'kept' } }, xaxis3: { range: [0, 1] },
  coloraxis: { colorbar: { title: 'dB' } }, margin: { l: 1 } }
const out = normalizeTitles(lay)
check('layout title', out.title.text === 'Main')
check('axis title string -> {text}', out.xaxis.title.text === 'Time (s)' && out.xaxis.type === 'log')
check('object title kept as is', out.yaxis2 === lay.yaxis2)
check('axis without title kept as is', out.xaxis3 === lay.xaxis3)
check('coloraxis colour bar', out.coloraxis.colorbar.title.text === 'dB')
check('input not mutated', lay.xaxis.title === 'Time (s)')
const clean = { title: { text: 'x' }, xaxis: { title: { text: 't' } } }
check('nothing to change -> same object', normalizeTitles(clean) === clean)
check('undefined layout', normalizeTitles(undefined) === undefined)
const data = [{ type: 'heatmap', colorbar: { title: 'm' } }, { type: 'scatter' }]
const d2 = normalizeTraceTitles(data)
check('trace colour bar', d2[0].colorbar.title.text === 'm' && d2[1] === data[1])
const d3 = [{ type: 'scatter' }]
check('traces unchanged -> same array', normalizeTraceTitles(d3) === d3)
done()
