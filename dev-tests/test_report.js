// The analysis report (issue #52): utils/report.ts writes one self-contained HTML file. Escaping, the logo filter,
// table marks, the light theme of the charts and the file name.
const { loadTs, check, done } = require('./ts_load')
const R = loadTs('utils/report.ts')

const PNG = 'data:image/png;base64,iVBORw0KGgo='
check('esc', R.esc(`<a href="x">'&'</a>`) === '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;')
check('png data URL accepted', R.isSafeImage(PNG) && R.isSafeImage('data:image/webp;base64,AAAA'))
check('svg refused', !R.isSafeImage('data:image/svg+xml;base64,PHN2Zz4='))
check('http link refused', !R.isSafeImage('https://example.com/logo.png'))
check('attribute break-out refused', !R.isSafeImage('data:image/png;base64,AAAA" onerror="alert(1)'))
check('null / number refused', !R.isSafeImage(null) && !R.isSafeImage(3))

check('cellText null', R.cellText(null, 'en-US') === '–' && R.cellText(NaN, 'en-US') === '–')
check('cellText decimals', R.cellText(12.3456, 'en-US') === '12.35' && R.cellText(0.123456, 'en-US') === '0.1235')
check('cellText pt-BR comma', R.cellText(1.5, 'pt-BR') === '1,5')
check('cellText large', R.cellText(1234.6, 'en-US') === '1,235')
check('cellText text kept', R.cellText('abc', 'en-US') === 'abc')

const doc = {
  lang: 'pt', title: 'Relatório <x>', subtitle: 'sub', author: 'A & B', organisation: '', notes: 'linha 1\nlinha 2\n\npar 2',
  logo: 'data:image/svg+xml;base64,PHN2Zz4=', generated: '13/12/2026', footer: 'PySQA Web 0.6.0',
  labels: { author: 'Autor', organisation: 'Organização', date: 'Data', notes: 'Observações', page: 'Página' },
  blocks: [
    { kind: 'heading', text: 'Resultados' },
    { kind: 'table', head: ['Arquivo', 'N'], rows: [['a.wav', 2.5], ['<b>.wav', null]], marks: [null, ['pass', 'fail']] },
    { kind: 'kv', rows: [['k', '<v>']] },
    { kind: 'image', src: PNG, alt: 'gráfico "1"', width: 800, height: 400 },
    { kind: 'image', src: 'https://evil/x.png', alt: 'x' },
  ],
}
const html = R.renderReportHtml(doc)
check('doctype and lang', html.startsWith('<!DOCTYPE html>') && html.includes('<html lang="pt-BR">'))
check('title escaped', html.includes('<title>Relatório &lt;x&gt;</title>') && !html.includes('<x>'))
check('author escaped, empty organisation left out', html.includes('A &amp; B') && !html.includes('Organização:'))
check('notes: paragraphs and line breaks', html.includes('<p>linha 1<br>linha 2</p>') && html.includes('<p>par 2</p>'))
check('svg logo dropped', !html.includes('svg+xml'))
check('table cell escaped and number formatted', html.includes('&lt;b&gt;.wav') && html.includes('>2,5<'))
check('pass / fail marks', html.includes('class="num pass"') && html.includes('class="num fail"'))
check('safe image kept with size', html.includes(`<img src="${PNG}" alt="gráfico &quot;1&quot;" width="800" height="400">`))
check('unsafe image dropped', !html.includes('evil'))
check('no external resource', !/(src|href)="https?:/.test(html) && !/@import|url\(/.test(html))
const leg = R.renderReportHtml({ ...doc, blocks: [{ kind: 'legend', items: [{ label: 'A: <a>', color: '#50b89e' }, { label: 'E', color: 'red;x:1', dashed: true }] }] })
check('legend: colour, escaped label, dashed', leg.includes('border-color:#50b89e') && leg.includes('A: &lt;a&gt;') && leg.includes('swatch dashed'))
check('legend: colour that is not hex replaced', !leg.includes('red;x') && leg.includes('border-color:#1d2733'))
check('A4 print rule', html.includes('@page{size:A4'))
check('english lang', R.renderReportHtml({ ...doc, lang: 'en' }).includes('<html lang="en">'))

check('pale colours', R.isPale('#fff') && R.isPale('white') && R.isPale('#e2e8f0') && R.isPale('rgba(255,255,255,0.5)'))
check('saturated colours not pale', !R.isPale('#50b89e') && !R.isPale('#ed693b') && !R.isPale('#ffa94d') && !R.isPale(undefined))
const fig = R.lightFigure(
  [{ type: 'scatter', line: { color: '#ffffff' }, marker: { color: '#50b89e' } }, { type: 'heatmap', colorbar: { title: { text: 'dB' } } }],
  { paper_bgcolor: '#0f172a', plot_bgcolor: '#111', font: { color: '#e2e8f0', size: 11 }, xaxis: { title: { text: 't' }, gridcolor: '#333', type: 'log' },
    yaxis2: { title: 'y' }, annotations: [{ text: 'a', font: { color: '#fff' } }], shapes: [{ type: 'line', line: { color: '#ed693b' } }],
    hoverlabel: { bgcolor: '#000' }, legend: { font: { color: '#ccc' } } })
check('white background', fig.layout.paper_bgcolor === '#ffffff' && fig.layout.plot_bgcolor === '#ffffff')
check('dark font, size kept', fig.layout.font.color === '#1d2733' && fig.layout.font.size === 11)
check('axis restyled, type kept', fig.layout.xaxis.gridcolor === '#dde3e8' && fig.layout.xaxis.type === 'log' && fig.layout.xaxis.title.font.color === '#1d2733')
check('numbered axis restyled', fig.layout.yaxis2.gridcolor === '#dde3e8')
check('white trace becomes dark', fig.data[0].line.color === '#1d2733')
check('coloured marker kept', fig.data[0].marker.color === '#50b89e')
check('colour bar title dark', fig.data[1].colorbar.title.font.color === '#1d2733')
check('white annotation dark', fig.layout.annotations[0].font.color === '#1d2733')
check('orange shape kept', fig.layout.shapes[0].line.color === '#ed693b')
check('hover label removed', fig.layout.hoverlabel === undefined)
check('legend font dark', fig.layout.legend.font.color === '#1d2733')

const g = R.groupNumberedRows([['App', 'x'], ['File 1', 'a.wav'], ['Rate 1', '48000'], ['File 2', 'b.wav'], ['Rate 2', '44100'], ['Metric', 'n']])
check('provenance: rows per file grouped', g && g.head.join() === 'File,Rate' && g.table.length === 2 && g.table[1].join() === 'b.wav,44100')
check('provenance: other rows kept in order', g.rest.map((r) => r[0]).join() === 'App,Metric')
check('provenance: one file, nothing grouped', R.groupNumberedRows([['File 1', 'a'], ['Rate 1', 'b']]) === null)
const wideHtml = R.renderReportHtml({ ...doc, blocks: [{ kind: 'table', head: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], rows: [['x', 1, 2, 3, 4, 5, 6, 'ok']], marks: [null, null, null, null, null, null, null, ['pass']] }] })
check('wide table gets the small font', wideHtml.includes('class="data wide"'))
check('text cell with a mark is not right-aligned', wideHtml.includes('<td class="pass">ok</td>'))
// #294: list [f1, f2, f3], A = f3, B = f1: the curves take the colour of their place in the list, and so does the legend
const CC = loadTs('utils/compare.ts'), TH = loadTs('utils/chartTheme.ts')
const lg = R.fileLegend(['f1', 'f2', 'f3'], [{ id: 'f3', label: 'A: f3' }, { id: 'f1', label: 'B: f1' }], 'dark')
check('legend colours follow the curves, not the letters', lg[0].color === CC.FILE_COLORS[2] && lg[1].color === CC.FILE_COLORS[0] && lg[0].label === 'A: f3', JSON.stringify(lg))
check('legend in the light theme: the colours drawn there', R.fileLegend(['f1', 'f2', 'f3'], [{ id: 'f3', label: 'A' }], 'light')[0].color === TH.FILE_COLORS_LIGHT[2])
const eight = ['1', '2', '3', '4', '5', '6', '7', '8']
const curve = (c) => R.lightFigure([{ line: { color: c } }], {}).data[0].line.color
check('legend = curve colour for all eight files, dashes too', R.fileLegend(eight, eight.map((id) => ({ id, label: id })), 'dark').every((x, i) => x.color === curve(CC.FILE_COLORS[i]) && x.dashed === (CC.FILE_DASH[i] === 'dash')))
check('file name accents removed', R.reportFileName('Relatório de análise: ruído.wav') === 'Relatorio-de-analise-ruido-wav.html')
check('file name never empty', R.reportFileName('***') === 'pysqa-report.html')
check('file name extension', R.reportFileName('x', 'pdf') === 'x.pdf')
done()
