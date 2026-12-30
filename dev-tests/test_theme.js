// Light theme guard (#56): colours stay theme tokens, so a new screen works in both themes.
// Run: node dev-tests/test_theme.js   (no browser; reads the source files)
const fs = require('fs'), path = require('path')
const { check, done } = require('./ts_load')
const root = path.resolve(__dirname, '..', 'frontend')
const src = path.join(root, 'src')

const files = []
;(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.tsx?$/.test(e.name)) files.push(p) } })(src)
const rel = (p) => path.relative(src, p).split(path.sep).join('/')
const text = Object.fromEntries(files.map((p) => [rel(p), fs.readFileSync(p, 'utf8')]))

// partner brand: the Auralize Salas card keeps its own dark look in both themes
const BRAND = new Set(['pages/Auralization/AuralizeSalasCard.tsx', 'pages/Auralization/ScenesBar.tsx'])
// files that may write hex colours: Plotly figures (drawn through components/Plot.tsx, which maps them with utils/chartTheme.ts),
// the canvases of Data Acquisition (cc() at draw time), the logo (brand colours) and the brand card. A new screen uses classes.
const HEX_OK = new Set([
  'components/Logo.tsx', 'components/account/ProviderButton.tsx' /* Google and Microsoft button branding */, 'components/ProcessPanel.tsx', 'components/plot/MetricView.tsx', 'components/plot/OrderParts.tsx',
  'components/plot/OrderView.tsx', 'components/plot/SpectrogramView.tsx', 'components/plot/TfCursorBar.tsx',
  'pages/Auralization/DecayPlot.tsx', 'pages/Auralization/HeadphonePlot.tsx', 'pages/Auralization/NoisePlot.tsx', 'pages/Auralization/ResponsePlot.tsx',
  'pages/Batch/charts/BarCard.tsx', 'pages/Batch/charts/CorrelationCard.tsx', 'pages/Batch/charts/ScatterCard.tsx', 'pages/Batch/charts/shared.tsx',
  'pages/DataAcquisition/RecordingPage.tsx', 'pages/DataAcquisition/Spectrogram.tsx', 'pages/Docs/daDemos.tsx', 'pages/Docs/demos.tsx', 'pages/Docs/saDemos.tsx',
  'pages/SystemAnalysis/FrfPlots.tsx', 'pages/SystemAnalysis/ModalPanel.tsx', ...BRAND,
])

const tsx = Object.entries(text).filter(([f]) => f.endsWith('.tsx'))
const offenders = (re, allow = new Set()) => tsx.filter(([f, s]) => !allow.has(f) && re.test(s)).map(([f]) => f)

let bad = offenders(/(?<![\w-])(?:[a-z-]+:)*text-white\b/, BRAND)
check(`no text-white (use text-fg; on a coloured fill text-dark): ${bad.join(', ')}`, bad.length === 0)
bad = offenders(/(?<![\w-])(?:[a-z-]+:)*(?:text|bg|border|ring|from|to|via|fill|stroke|decoration|outline|divide|placeholder)-(?:slate|gray|zinc|neutral|stone|emerald|green|lime|rose|pink|yellow|violet|indigo|cyan|fuchsia)-\d+/)
check(`no Tailwind palette outside the tokens (slate, gray, green...): ${bad.join(', ')}`, bad.length === 0)
bad = offenders(/-\[#[0-9a-fA-F]{3,8}\]/, BRAND)
check(`no arbitrary hex class like text-[#abc]: ${bad.join(', ')}`, bad.length === 0)
bad = offenders(/#[0-9a-fA-F]{6}\b/, HEX_OK)
check(`hex colours only in chart, canvas and brand files (a screen uses theme classes): ${bad.join(', ')}`, bad.length === 0)
bad = offenders(/(?:bg|text|border)-white\/|bg-white\b(?!.*(?:logo|rounded-full"\/>))/, new Set([...BRAND, 'components/ReportModal.tsx', 'pages/DataAcquisition/RecordingPage.tsx']))
check(`no white tints (bg-white/5 reads on dark only; use bg-fg/5): ${bad.join(', ')}`, bad.length === 0)

// shades of a tokened palette must be tokens too (Tailwind would fall back to its own, a dark-theme colour)
const tw = fs.readFileSync(path.join(root, 'tailwind.config.js'), 'utf8')
const css = fs.readFileSync(path.join(src, 'index.css'), 'utf8')
const shades = {}
for (const m of tw.matchAll(/\b(red|sky|blue|purple|amber):\s*\{([^}]*)\}/g)) shades[m[1]] = new Set([...m[2].matchAll(/(\w+):\s*tok/g)].map((x) => x[1]))
const used = new Set()
for (const [, s] of tsx) for (const m of s.matchAll(/(?<![\w-])(?:[a-z-]+:)*(?:text|bg|border|ring|from|to|via|fill|stroke|decoration|outline|divide|placeholder|accent)-(red|sky|blue|purple|amber)-(\d+)/g)) used.add(`${m[1]}-${m[2]}`)
bad = [...used].filter((u) => { const [p, n] = u.split('-'); return !shades[p]?.has(n) })
check(`every red/sky/blue/purple/amber shade used is a token: ${bad.join(', ')}`, bad.length === 0)

// every token has a value in both themes
const names = [...tw.matchAll(/tok\('([\w-]+)'\)/g)].map((m) => m[1])
const block = (sel) => { const i = css.indexOf(sel); return css.slice(i, css.indexOf('}', i)) }
const darkBlock = block(':root {'), lightBlock = block('html[data-theme=light] {')
const missing = names.filter((n) => !new RegExp(`--c-${n}:`).test(darkBlock) || !new RegExp(`--c-${n}:`).test(lightBlock))
check(`every token (${names.length}) has a dark and a light value: ${missing.join(', ')}`, names.length > 20 && missing.length === 0)
const noAlpha = (b) => [...b.matchAll(/--c-[\w-]+:\s*([^;]+);/g)].filter((m) => !/^\d{1,3} \d{1,3} \d{1,3}$/.test(m[1].trim())).length
check('token values are RGB channels (so bg-x/15 works)', noAlpha(darkBlock) === 0 && noAlpha(lightBlock) === 0)

// the theme before the first paint
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
const prefs = text['store/usePrefs.ts']
check('index.html sets data-theme from pysqa.prefs before the app loads', html.indexOf("localStorage.getItem('pysqa.prefs')") > 0 && html.indexOf('data-theme') < html.indexOf('src="/src/main.tsx"'))
check('index.html and usePrefs agree on the bar colours', /dark: '#0f1923', light: '#eef2f6'/.test(prefs) && html.includes("'#eef2f6'") && html.includes("'#0f1923'"))
check('the theme switch is in Settings and the phone menu, not elsewhere',
  Object.entries(text).filter(([, s]) => /<ThemeSwitch\b/.test(s)).map(([f]) => f).sort().join() === 'components/Layout.tsx,components/SettingsPanel.tsx')

done()
