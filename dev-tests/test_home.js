// Home page and page header (issue #65): every card, step and header entry points to a route that exists, every
// documentation link to a page and section that exist, every reference sound to one the server makes, and the
// PT/EN texts have the same keys. Run from frontend/: node ../dev-tests/test_home.js
const fs = require('fs'), path = require('path')
const { loadTs, check, done } = require('./ts_load')
const C = loadTs('pages/Home/content.ts')
const P = loadTs('components/pageInfo.ts')
const src = path.resolve(__dirname, '..', 'frontend', 'src')
const read = (rel) => fs.readFileSync(path.join(src, rel), 'utf8')

// Routes of App.tsx (children of "/")
const app = read('App.tsx')
const routes = new Set(['/', ...[...app.matchAll(/<Route path="([a-z-]+)"/g)].map((m) => '/' + m[1])])
const routeOk = (to) => routes.has(to) || (to.startsWith('/docs/') && routes.has('/docs'))
check('App.tsx has the home route', /<Route index element={<Start \/>} \/>/.test(app))

// Documentation pages and section ids
const docsPage = read('pages/Docs/DocsPage.tsx')
const docPages = new Set([...docsPage.matchAll(/\{ key: '([a-z-]+)',/g)].map((m) => m[1]))
const docFiles = fs.readdirSync(path.join(src, 'pages/Docs')).filter((f) => f.endsWith('.tsx'))
const ids = new Set()
for (const f of docFiles) for (const m of read('pages/Docs/' + f).matchAll(/id="([a-z0-9-]+)"/g)) ids.add(m[1])
const docOk = (link) => {
  const m = /^\/docs\/([a-z-]+)(?:#([a-z0-9-]+))?$/.exec(link)
  return !!m && docPages.has(m[1]) && (!m[2] || ids.has(m[2]))
}

for (const m of C.MODULES) {
  check(`card ${m.id}: route ${m.to} exists`, routeOk(m.to) && (!m.to.startsWith('/docs') || docOk(m.to)))
  if (m.doc) check(`card ${m.id}: documentation page ${m.doc} exists`, docPages.has(m.doc))
}
for (const s of C.STEPS) {
  check(`step ${s.id}: route ${s.to} exists`, routeOk(s.to))
  check(`step ${s.id}: documentation ${s.doc} exists`, docOk(s.doc))
}
for (const q of C.QUANTITIES) check(`quantity ${q.id}: documentation ${q.doc} exists`, docOk(q.doc))
for (const p of P.PAGES) {
  check(`header page ${p.path}: route exists`, routes.has(p.path))
  if (p.doc) check(`header page ${p.path}: documentation ${p.doc} exists`, docOk(p.doc))
}
const home = read('pages/Home/HomePage.tsx')
for (const m of home.matchAll(/to="(\/docs\/[^"]+)"/g)) check(`home link ${m[1]} exists`, docOk(m[1]))

// Every page of the side menu has a header entry
const layout = read('components/Layout.tsx')
for (const m of layout.matchAll(/\{ to: '([^']+)',/g)) check(`side menu ${m[1]} has a header entry`, P.PAGES.some((p) => p.path === m[1]))

// Privacy policy (#379): linked from the footer, a documentation page, a draft while the controller or contact is empty
const V = loadTs('utils/privacy.ts')
check('privacy: the policy path is a documentation page', docOk(V.PRIVACY_PATH))
check('privacy: the footer links to the policy', /to=\{PRIVACY_PATH\}/.test(read('components/SiteFooter.tsx')))
check('privacy: version is a date, numbered from 2 when there is a second one that day', /^\d{4}-\d{2}-\d{2}(\.([2-9]|[1-9]\d+))?$/.test(V.PRIVACY_VERSION))
check('privacy: draft while controller or contact is empty', V.PRIVACY_IS_DRAFT === (!V.PRIVACY_CONTROLLER || !V.PRIVACY_EMAIL))
const sectionIds = (f) => [...read('pages/Docs/' + f).matchAll(/<Section id="([a-z0-9-]+)"/g)].map((m) => m[1]).join()
check('privacy: PT and EN have the same sections', sectionIds('PrivacyDoc.tsx') === sectionIds('PrivacyDocEn.tsx'))

// The font is served by the site: nothing asks Google Fonts, and every file fonts.css names exists
const fontsCss = read('fonts.css')
check('font: no Google Fonts request', !/fonts\.(googleapis|gstatic)/.test(fontsCss + fs.readFileSync(path.join(src, '..', 'index.html'), 'utf8') + read('index.css')))
const woff = [...fontsCss.matchAll(/url\('\.\/([^']+)'\)/g)].map((m) => m[1])
check('font: the files of fonts.css exist', woff.length > 0 && woff.every((f) => fs.existsSync(path.join(src, f))))

// pageFor
check('pageFor: / is the home page', P.pageFor('/').path === '/')
check('pageFor: a docs sub-page is Documentation', P.pageFor('/docs/validacao').path === '/docs')
check('pageFor: /batch is not Post-Processing', P.pageFor('/batch').label === 'nav.batch')
check('pageFor: unknown path', P.pageFor('/nowhere') === null)

// Reference sounds made by the server
const backend = fs.readFileSync(path.resolve(__dirname, '..', 'backend', 'utils', 'reference_sounds.py'), 'utf8')
const sounds = new Set([...backend.matchAll(/"id": "([a-z0-9_]+)"/g)].map((m) => m[1]))
for (const q of C.QUANTITIES) if (q.sound) check(`quantity ${q.id}: reference sound "${q.sound}" exists`, sounds.has(q.sound))

// Texts: same keys in PT and EN, and every key the home page and the header use exists
const dict = (lang) => {
  const all = {}
  for (const f of fs.readdirSync(path.join(src, 'i18n/locales', lang))) Object.assign(all, loadTs(`i18n/locales/${lang}/${f}`).default)
  return all
}
const pt = loadTs('i18n/locales/pt/home.ts').default, en = loadTs('i18n/locales/en/home.ts').default
const missing = Object.keys(pt).filter((k) => !(k in en)).concat(Object.keys(en).filter((k) => !(k in pt)))
check('home.ts: PT and EN have the same keys', missing.length === 0, missing.join(', '))
const PT = dict('pt'), EN = dict('en')
const used = new Set()
for (const f of ['pages/Home/HomePage.tsx', 'components/AppHeader.tsx']) for (const m of read(f).matchAll(/t\('([a-zA-Z0-9_.]+)'/g)) used.add(m[1])
for (const m of C.MODULES) { used.add(m.title); used.add(`home.m.${m.id}.what`); used.add(`home.m.${m.id}.for`) }
for (const s of C.STEPS) { used.add(`home.flow.${s.id}`); used.add(`home.flow.${s.id}.d`) }
for (const q of C.QUANTITIES) { used.add(`home.q.${q.id}`); used.add(`home.q.${q.id}.d`); used.add(`home.q.${q.id}.ref`) }
for (const p of P.PAGES) { used.add(p.label); used.add(p.desc) }
const absent = [...used].filter((k) => !(k in PT) || !(k in EN))
check(`every key used by the home page and the header exists in PT and EN (${used.size} keys)`, absent.length === 0, absent.join(', '))

done()
