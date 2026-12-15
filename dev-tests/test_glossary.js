// Glossary of the Documentation (issue #110): content checks and the Portuguese terminology. No network.
// Run from frontend/: node ../dev-tests/test_glossary.js
const { loadTs, check, done } = require('./ts_load')
const fs = require('fs'), path = require('path')
const G = loadTs('pages/Docs/glossary.ts')
const SRC = path.resolve(__dirname, '..', 'frontend', 'src')
const read = (p) => fs.readFileSync(path.join(SRC, p), 'utf8')

const ids = G.GLOSSARY.map((e) => e.id)
check('entry ids are unique', new Set(ids).size === ids.length)
const groups = G.GLOSSARY_GROUPS.map((g) => g.id)
check('group ids are unique and differ from entry ids', new Set(groups).size === groups.length && groups.every((g) => !ids.includes(g)))
check('every entry is in a known group', G.GLOSSARY.every((e) => groups.includes(e.group)))
check('every group has entries', groups.every((g) => G.GLOSSARY.some((e) => e.group === g)))
const both = (x) => x && typeof x.pt === 'string' && x.pt.trim() && typeof x.en === 'string' && x.en.trim()
check('every text has PT and EN', G.GLOSSARY.every((e) => both(e.term) && both(e.what) && (!e.reading || both(e.reading)) && (!e.aka || both(e.aka))))
check('group titles have PT and EN', G.GLOSSARY_GROUPS.every((g) => both(g.title)))

// links to the technical sections point to a section that exists on that page
const PAGES = { 'post-processing': 'pages/Docs/PostProcessingDoc.tsx', 'audio-preparation': 'pages/Docs/AuralizationDoc.tsx', 'listening-test': 'pages/Docs/JuryDoc.tsx', 'system-analysis': 'pages/Docs/SystemAnalysisDoc.tsx' }
const bad = G.GLOSSARY.filter((e) => e.doc).filter((e) => {
  const [page, id] = e.doc.split('#')
  return !PAGES[page] || !id || !read(PAGES[page]).includes(`id="${id}"`)
}).map((e) => `${e.id} -> ${e.doc}`)
check('doc links name an existing section', bad.length === 0, bad.join(', '))

// reference sounds exist in the library
const lib = fs.readFileSync(path.resolve(__dirname, '..', 'backend', 'utils', 'reference_sounds.py'), 'utf8')
const missing = G.GLOSSARY.filter((e) => e.sound && !lib.includes(`"id": "${e.sound}"`)).map((e) => e.sound)
check('reference sounds exist', missing.length === 0, missing.join(', '))

// the page is in the Documentation
const docs = read('pages/Docs/DocsPage.tsx')
check('the Documentation lists the glossary page', docs.includes("key: 'glossario'") && docs.includes('<GlossaryDoc />'))
for (const lang of ['pt', 'en']) check(`docs.glossary in ${lang}`, read(`i18n/locales/${lang}/docs.ts`).includes("'docs.glossary'"))

// Portuguese terminology: sharpness = agudeza, roughness = flutuação rápida, fluctuation strength = flutuação lenta;
// the banned words stay out of the Portuguese interface and Documentation (the glossary itself names them to explain why)
const ptFiles = [
  ...fs.readdirSync(path.join(SRC, 'i18n/locales/pt')).map((f) => `i18n/locales/pt/${f}`),
  ...fs.readdirSync(path.join(SRC, 'pages/Docs')).filter((f) => f.endsWith('.tsx') && !f.endsWith('En.tsx') && f !== 'GlossaryDoc.tsx').map((f) => `pages/Docs/${f}`),
  'pages/Roadmap/roadmap.ts', 'pages/Home/content.ts',
].filter((f) => fs.existsSync(path.join(SRC, f)))
const hits = ptFiles.flatMap((f) => G.BANNED_PT.filter((re) => re.test(read(f))).map((re) => `${f}: ${re}`))
check('no "aspereza" or "rugosidade" in the Portuguese texts', hits.length === 0, hits.join('; '))
const byId = Object.fromEntries(G.GLOSSARY.map((e) => [e.id, e]))
check('the glossary uses the decided names',
  byId['agudeza'].term.pt.startsWith('Agudeza') && byId['flutuacao-rapida'].term.pt.startsWith('Flutuação rápida') && byId['flutuacao-lenta'].term.pt.startsWith('Flutuação lenta'))

// Scales of example sounds (#116): every `scale` is a scale of backend/utils/example_sounds.py and the page is registered
{
  const ex = fs.readFileSync(path.join(__dirname, '..', 'backend', 'utils', 'example_sounds.py'), 'utf8')
  const scales = [...ex.matchAll(/"id": "([a-z]+)", "metric"/g)].map((m) => m[1])
  const used = G.GLOSSARY.filter((e) => e.scale).map((e) => e.scale)
  check('every glossary scale exists in the bank of example sounds', used.length >= 5 && used.every((k) => scales.includes(k)), used.filter((k) => !scales.includes(k)).join(', '))
  const docs = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'src', 'pages', 'Docs', 'DocsPage.tsx'), 'utf8')
  check('the example sounds page is registered', docs.includes("key: 'exemplos'") && docs.includes("page === 'exemplos'"))
}

// Sources: every entry cites refs that exist in refs.ts (dbfs has none yet)
{
  const refsSrc = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'src', 'pages', 'Docs', 'refs.ts'), 'utf8')
  const missing = G.GLOSSARY.flatMap((e) => (e.refs ?? []).filter((r) => !refsSrc.includes(`id: '${r}'`)).map((r) => `${e.id}:${r}`))
  check('every glossary source exists in refs.ts', missing.length === 0, missing.join(', '))
  const without = G.GLOSSARY.filter((e) => !(e.refs && e.refs.length)).map((e) => e.id)
  check('every entry has a source (except dBFS)', without.every((id) => id === 'dbfs'), without.join(', '))
}

// Illustrations (#120): every `art` is drawn and captioned in both languages, and the curves follow their formulas.
{
  const artSrc = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'src', 'pages', 'Docs', 'GlossaryArt.tsx'), 'utf8')
  const kinds = (artSrc.match(/export const ART_KINDS[^=]*=\s*\[([^\]]*)\]/) || [, ''])[1].match(/'([a-z]+)'/g).map((k) => k.slice(1, -1))
  const used = G.GLOSSARY.filter((e) => e.art).map((e) => e.art)
  check('every illustration used by an entry exists', used.every((k) => kinds.includes(k)), used.filter((k) => !kinds.includes(k)).join(', '))
  check('every illustration has a case and a PT/EN caption', kinds.every((k) => artSrc.includes(`case '${k}'`) && new RegExp(`\\b${k}: \\{ pt: '[^']+', en: '[^']+' \\}`).test(artSrc)),
    kinds.filter((k) => !artSrc.includes(`case '${k}'`)).join(', '))
  check('no illustration is used twice', new Set(used).size === used.length)
  const M = loadTs('pages/Docs/glossaryArtMath.ts')
  const near = (a, b, tol) => Math.abs(a - b) <= tol
  check('A weighting: 0 dB at 1 kHz, -19.1 at 100 Hz, -50.5 at 20 Hz, +1.3 at 2.5 kHz (IEC 61672-1 table, rounded to 0.1 dB)',
    near(M.weightA(1000), 0, 0.05) && near(M.weightA(100), -19.1, 0.1) && near(M.weightA(20), -50.5, 0.15) && near(M.weightA(2500), 1.3, 0.1))
  check('C weighting: 0 dB at 1 kHz, -3.0 at 31.5 Hz, -6.2 at 20 Hz', near(M.weightC(1000), 0, 0.05) && near(M.weightC(31.5), -3.0, 0.1) && near(M.weightC(20), -6.2, 0.1))
  check('Bark: 1 kHz is about 8.5 Bark, 20 kHz under 25', near(M.bark(1000), 8.5, 0.1) && M.bark(20000) < 25)
  const lc = M.loudnessCurve()
  check('loudness curve: 41 points, 1 sone step doubles every 10 dB', lc.length === 41 && near((lc[0][1] - lc[10][1]) * 2, lc[10][1] - lc[20][1], 1e-9))
  const ls = M.levelSeries()
  check('percentile lines: L5 above L90', ls.l5 > ls.l90 && ls.y5 < ls.y90)
  const paths = [M.path(lc), M.amWave(70, 1).fill, M.amWave(4, 1).env, M.impulses().fill, M.burstWave().fill, M.path(M.toneInNoise().noise),
    M.path(M.weightingCurves().A), M.path(M.barkCurve().curve), M.path(M.sampled().wave)]
  check('every drawn path is finite', paths.every((d) => !/NaN|Infinity/.test(d)))
  check('drawings are deterministic', M.path(M.toneInNoise().noise) === M.path(M.toneInNoise().noise) && M.impulses().fill === M.impulses().fill)
}
done()
