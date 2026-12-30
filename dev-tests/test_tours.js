// Tutorial cards on the first visit of each tool (#112): utils/tours.ts and its texts. Run from frontend/: node ../dev-tests/test_tours.js
const fs = require('fs'), path = require('path')
const { loadTs, check, done } = require('./ts_load')
const T = loadTs('utils/tours.ts')
const SRC = path.join(__dirname, '..', 'frontend', 'src')
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8')
const dict = (lang) => {
  const keys = {}
  for (const f of fs.readdirSync(path.join(SRC, 'i18n/locales', lang))) {
    for (const m of read(`i18n/locales/${lang}/${f}`).matchAll(/^\s*'([^']+)':\s*'((?:[^'\\]|\\.)*)'/gm)) keys[m[1]] = m[2]
  }
  return keys
}
const PT = dict('pt'), EN = dict('en')

// one tour per tool page, each route a real page of pageInfo.ts and each doc link a real documentation page
const pageInfo = read('components/pageInfo.ts')
const tools = ['/post-processing', '/batch', '/system-analysis', '/data-acquisition', '/audio-preparation', '/listening-test']
check('every tool page has a tour', tools.every((p) => T.tourForPath(p)), tools.filter((p) => !T.tourForPath(p)).join(', '))
check('every tour route is a page', T.TOURS.every((t) => pageInfo.includes(`path: '${t.path}'`)))
check('tour ids are unique', new Set(T.TOUR_IDS).size === T.TOURS.length)
check('every tour links its documentation', T.TOURS.every((t) => pageInfo.includes(`doc: '${t.doc}'`)), T.TOURS.map((t) => t.doc).join(' '))
check('no tour on Home, Documentation or Roadmap', !T.tourForPath('/') && !T.tourForPath('/docs/glossario') && !T.tourForPath('/roadmap'))
check('a sub-path finds its tour', T.tourForPath('/post-processing/x')?.id === 'post' && T.tourForPath('/batchy') === null)

// a short deck: 3 to 6 cards, unique steps, texts in both languages, short enough for a card
let missing = [], long = []
for (const t of T.TOURS) {
  check(`${t.id}: 3 to 6 cards`, t.steps.length >= 3 && t.steps.length <= 6, String(t.steps.length))
  check(`${t.id}: step keys unique`, new Set(t.steps.map((s) => s.key)).size === t.steps.length)
  for (const s of t.steps) {
    for (const [k, max] of [[T.titleKey(t.id, s), 40], [T.bodyKey(t.id, s), 200]]) {
      for (const [lang, d] of [['pt', PT], ['en', EN]]) {
        if (!(k in d)) missing.push(`${lang}:${k}`)
        else if (d[k].length > max) long.push(`${lang}:${k} (${d[k].length})`)
      }
    }
  }
}
check('every card has a title and a text in PT and EN', missing.length === 0, missing.join(', '))
check('titles ≤ 40 and texts ≤ 200 characters', long.length === 0, long.join(', '))
const common = ['tour.open', 'tour.step', 'tour.skip', 'tour.close', 'tour.back', 'tour.next', 'tour.done', 'tour.docs', 'tour.again', 'set.tours', 'set.toursAuto', 'set.toursOff', 'set.toursReset', 'set.toursNone']
check('buttons and settings texts in PT and EN', common.every((k) => k in PT && k in EN), common.filter((k) => !(k in PT && k in EN)).join(', '))
check('no tour key only in one language', Object.keys(PT).filter((k) => k.startsWith('tour.')).every((k) => k in EN) && Object.keys(EN).filter((k) => k.startsWith('tour.')).every((k) => k in PT))

// every icon of a step is drawn by the component
const comp = read('components/TourCards.tsx')
const icons = [...new Set(T.TOURS.flatMap((t) => t.steps.map((s) => s.icon)))]
check('every icon is mapped in TourCards', icons.every((i) => new RegExp(`\\b${i}:`).test(comp)), icons.join(' '))

// memory: tolerant of damaged storage, unknown ids dropped, seen once
const m0 = T.parseMemory(null), mBad = T.parseMemory('{oops'), mOdd = T.parseMemory('{"seen":["post","nope","post"],"off":1}')
check('empty or damaged storage = nothing seen, cards on', m0.seen.length === 0 && !m0.off && mBad.seen.length === 0 && !mBad.off)
check('unknown and repeated ids dropped, off only when true', JSON.stringify(mOdd.seen) === '["post"]' && mOdd.off === false)
check('opens once per tool', T.shouldAutoOpen({ seen: [], off: false }, 'post') && !T.shouldAutoOpen({ seen: ['post'], off: false }, 'post'))
check('never when turned off', !T.shouldAutoOpen({ seen: [], off: true }, 'batch'))

// keys of the deck
check('→ moves on, closes after the last', T.stepAfter('ArrowRight', 0, 3) === 1 && T.stepAfter('ArrowRight', 2, 3) === null)
check('← stops at the first', T.stepAfter('ArrowLeft', 1, 3) === 0 && T.stepAfter('ArrowLeft', 0, 3) === 0)
check('Home, End, Esc; other keys ignored', T.stepAfter('Home', 2, 3) === 0 && T.stepAfter('End', 0, 3) === 2 && T.stepAfter('Escape', 1, 3) === null && T.stepAfter('a', 1, 3) === undefined)

// wired: the host in Layout, the button in both headers, the settings
const layout = read('components/Layout.tsx'), header = read('components/AppHeader.tsx')
check('TourHost rendered once in Layout', (layout.match(/<TourHost \/>/g) || []).length === 1)
// #391: the tutorial is an entry of the one menu, the same list on the header and on the phone
const menu = read('components/AppMenu.tsx'), settings = read('components/SettingsPanel.tsx')
check('the menu opens the tour of the page', menu.includes('data-testid="tour-open"') && menu.includes('.start(tour.id)'))
check('header and phone both show that menu', header.includes('<HeaderMenu ') && layout.includes('<PhoneMenu ') && (menu.match(/<Entries /g) || []).length === 2)
check('no function lost: settings, shortcuts, event log', menu.includes('<SettingsPanel') && menu.includes('<ShortcutsHelp') && menu.includes('.setOpen(true)'))
check('the unseen errors stay on both menu buttons', menu.includes('<EventBadge n={n} className="absolute') && layout.includes('<EventBadge n={unseenEvents}'))
check('Settings can turn the cards off and show them again', settings.includes("t('set.tours')") && settings.includes('resetSeen'))
done()
