// Light theme of the charts (#56): the colour table, the light file palette and the figure walk. Pure, no browser.
// Run: node dev-tests/test_chart_theme.js
const { loadTs, check, done } = require('./ts_load')
const T = loadTs('utils/chartTheme.ts')
const C = loadTs('utils/compare.ts')
const P = loadTs('components/plot/common.ts')

// ── the light palette of the compared files: the dark palette's rules, on white ──
const L = T.FILE_COLORS_LIGHT
check('light palette: 8 colours, all different', L.length === 8 && new Set(L).size === 8)
const minC = Math.min(...L.map((c) => C.contrast(c, T.CHART_BACKGROUND_LIGHT)))
check(`light palette: contrast on white >= 4.5 (min ${minC.toFixed(2)})`, minC >= 4.5)
for (const kind of ['none', ...C.CVD_KINDS]) {
  let worst = Infinity, pair = ''
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
    const d = C.colourDistance(L[i], L[j], kind) * (C.FILE_DASH[i] !== C.FILE_DASH[j] ? 1.6 : 1)
    if (d < worst) { worst = d; pair = `${i}/${j}` }
  }
  check(`light palette: every pair apart under ${kind} (min effective dE ${worst.toFixed(1)} at ${pair})`, worst >= 18)
}
check('light palette: each dark file colour maps to its slot', C.FILE_COLORS.every((c, i) => T.themeColor(c, 'light') === L[i]))
check('light palette: teal and orange are the app colours of the light theme', L[0] === '#267461' && L[1] === '#c4511f')

// ── every curve colour of the single-file views reads on white ──
for (const k of ['C_TEAL', 'C_ORANGE', 'C_AMBER', 'C_RIGHT', 'C_VIOLET', 'C_PINK', 'C_BLUE', 'C_YELLOW']) {
  const c = T.themeColor(P[k], 'light')
  check(`${k} ${P[k]} -> ${c}: >= 4.5:1 on white (${C.contrast(c, '#ffffff').toFixed(2)})`, C.contrast(c, '#ffffff') >= 4.5)
}
let bad = Object.entries(T.LIGHT).filter(([, v]) => !/^#[0-9a-f]{6}$/.test(v) || C.contrast(v, '#ffffff') < 1)
check('table: every value is #rrggbb', bad.length === 0)

// ── themeColor ──
check('dark theme: unchanged', T.themeColor('#50b89e', 'dark') === '#50b89e' && T.themeColor('rgba(17,28,40,0.75)', 'dark') === 'rgba(17,28,40,0.75)')
check('rgba keeps its alpha', T.themeColor('rgba(17,28,40,0.75)', 'light') === 'rgba(255,255,255,0.75)')
check('hex with alpha keeps its alpha', T.themeColor('#50b89e60', 'light') === '#26746160')
check('upper case hex', T.themeColor('#50B89E', 'light') === '#267461')
check('white text -> dark text; #ffffff (cursor over a colour map) stays', T.themeColor('white', 'light') === '#14212d' && T.themeColor('#ffffff', 'light') === '#ffffff')
const pale = T.themeColor('#ffe0a0', 'light')
check(`an unknown pale colour is deepened to 4.5:1 (${pale})`, C.contrast(pale, '#ffffff') >= 4.5)
check('an unknown dark colour is kept', T.themeColor('#123456', 'light') === '#123456')
check('names and keywords are kept', T.themeColor('transparent', 'light') === 'transparent' && T.themeColor('Magma', 'light') === 'Magma')
check('mapping twice changes nothing', Object.values(T.LIGHT).every((v) => T.themeColor(v, 'light') === v) && L.every((v) => T.themeColor(v, 'light') === v))

// ── themeFigure ──
const z = [[1, 2], [3, 4]], x = [0, 1, 2]
const data = [
  { x, y: x, line: { color: '#ed693b' }, marker: { color: [0.1, 0.2, 0.3], colorscale: 'Viridis' } },
  { z, type: 'heatmap', colorscale: [[0, '#ed693b'], [0.5, '#1c2a38'], [1, '#50b89e']], colorbar: { tickfont: { color: '#8ab4c9' } } },
  { x, y: x, marker: { color: ['#50b89e', '#ffa94d', '#ed693b'] } },
]
const layout = {
  plot_bgcolor: '#111c28', paper_bgcolor: 'transparent', font: { color: '#e2e8f0' }, xaxis: { gridcolor: '#1e2d3d', color: '#8ab4c9', title: { text: 'f' } },
  hoverlabel: { bgcolor: '#1c2a38', font: { color: 'white' } }, annotations: [{ text: 'a', bgcolor: 'rgba(17,28,40,0.9)', font: { color: '#e2e8f0' } }],
  shapes: [{ line: { color: '#ffa94d' } }], legend: { bgcolor: 'rgba(17,28,40,0.75)' },
}
const dark = T.themeFigure(data, layout, 'dark')
check('dark figure: the same objects', dark.data === data && dark.layout === layout)
const f = T.themeFigure(data, layout, 'light')
check('light figure: background, grid, axis, font', f.layout.plot_bgcolor === '#ffffff' && f.layout.xaxis.gridcolor === '#e3e9ef' && f.layout.xaxis.color === '#546f84' && f.layout.font.color === '#14212d')
check('light figure: hover box, annotation, shape, legend', f.layout.hoverlabel.bgcolor === '#ffffff' && f.layout.hoverlabel.font.color === '#14212d'
  && f.layout.annotations[0].bgcolor === 'rgba(255,255,255,0.9)' && f.layout.shapes[0].line.color === '#a8650f' && f.layout.legend.bgcolor === 'rgba(255,255,255,0.75)')
check('light figure: trace colours, colour-scale stops, colour bar', f.data[0].line.color === '#c4511f' && JSON.stringify(f.data[1].colorscale) === JSON.stringify([[0, '#c4511f'], [0.5, '#ffffff'], [1, '#267461']])
  && f.data[1].colorbar.tickfont.color === '#546f84')
check('light figure: a list of marker colours is mapped, a numeric one and a named scale are kept', JSON.stringify(f.data[2].marker.color) === JSON.stringify(['#267461', '#a8650f', '#c4511f'])
  && f.data[0].marker.color === data[0].marker.color && f.data[0].marker.colorscale === 'Viridis')
check('light figure: data arrays are not copied, titles kept', f.data[0].x === x && f.data[1].z === z && f.layout.xaxis.title.text === 'f')
check('light figure: the input is not changed', data[0].line.color === '#ed693b' && layout.plot_bgcolor === '#111c28')

// ── colour maps Plotly does not ship (#153): magma, inferno and plasma are stop lists, drawn the same in both themes ──
const mg = T.colorscaleOf('magma')
check('magma is a stop list from black to pale yellow', Array.isArray(mg) && mg[0][1] === '#000004' && mg[mg.length - 1][0] === 1
  && mg[mg.length - 1][1].toLowerCase() === '#fcfdbf')
check('inferno and plasma are stop lists; viridis, hot, jet, greys stay Plotly names',
  Array.isArray(T.colorscaleOf('inferno')) && Array.isArray(T.colorscaleOf('plasma')) && T.colorscaleOf('viridis') === 'Viridis'
  && T.colorscaleOf('hot') === 'Hot' && T.colorscaleOf('jet') === 'Jet' && T.colorscaleOf('greys') === 'Greys')
check('an unknown or missing name falls back to magma', T.colorscaleOf('nope') === mg && T.colorscaleOf(undefined) === mg)
const hm = T.themeFigure([{ type: 'heatmap', z: [[1]], colorscale: mg }], {}, 'light')
check('light theme keeps the magma stops untouched', hm.data[0].colorscale === mg)

done()
