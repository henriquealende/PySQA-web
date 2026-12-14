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
const PAGES = { 'post-processing': 'pages/Docs/PostProcessingDoc.tsx', 'audio-preparation': 'pages/Docs/AuralizationDoc.tsx', 'listening-test': 'pages/Docs/JuryDoc.tsx' }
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
done()
