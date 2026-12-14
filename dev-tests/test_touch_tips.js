// Buttons and texts (#114): tips on a touch screen (utils/touchTip.ts), every icon-only control named, Portuguese names
// of the pages in the Portuguese texts. Run from frontend/: node ../dev-tests/test_touch_tips.js
const fs = require('fs'), path = require('path')
const ts = require(path.join(__dirname, '..', 'frontend', 'node_modules', 'typescript'))
const { loadTs, check, done } = require('./ts_load')
const T = loadTs('utils/touchTip.ts')
const SRC = path.join(__dirname, '..', 'frontend', 'src')

// placement
const view = { width: 390, height: 664 }, bub = { width: 120, height: 30 }
const a = T.placeTip({ left: 10, top: 300, width: 40, height: 40 }, bub, view)
check('above the finger when it fits', a.above && a.top === 300 - 8 - 30)
check('kept inside the left edge', a.left === 6)
const b = T.placeTip({ left: 360, top: 10, width: 30, height: 30 }, bub, view)
check('below when there is no room above, inside the right edge', !b.above && b.top === 48 && b.left === 390 - 120 - 6)
const c = T.placeTip({ left: 100, top: 650, width: 40, height: 10 }, { width: 100, height: 700 }, view)
check('a bubble taller than the window stays on screen', c.top >= 6)

// text
check('the title is the tip', T.tipText('Remover arquivo', 'x', '') === 'Remover arquivo')
check('an icon-only button uses its accessible name', T.tipText(null, 'Fechar', '') === 'Fechar')
check('a button with visible text and no title has no tip', T.tipText(null, 'Fechar', 'Fechar') === null)
check('empty or one-letter tips are skipped', T.tipText(' ', null, '') === null && T.tipText('x', null, '') === null)
check('timings: a rest, not a tap', T.HOLD_MS >= 350 && T.HOLD_MS <= 700 && T.MOVE_PX >= 6)
check('TouchTips rendered once in Layout', (fs.readFileSync(path.join(SRC, 'components/Layout.tsx'), 'utf8').match(/<TouchTips \/>/g) || []).length === 1)

// every icon-only button, link or label has a tip (title) and a name (aria-label)
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.tsx') ? [path.join(d, e.name)] : [])
const bad = []
for (const f of walk(SRC)) {
  const sf = ts.createSourceFile(f, fs.readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const visit = (n) => {
    if (ts.isJsxElement(n) && ['button', 'a', 'Link', 'label'].includes(n.openingElement.tagName.getText())) {
      const kids = n.children.filter((k) => !(ts.isJsxText(k) && !k.text.trim()))
      const iconOnly = kids.length > 0 && kids.every((k) => (ts.isJsxSelfClosingElement(k) && /^[A-Z]/.test(k.tagName.getText())) ||
        (ts.isJsxExpression(k) && /^\{\s*\w+\s*\?\s*<[A-Z]\w*[^>]*\/>\s*:\s*<[A-Z]\w*[^>]*\/>\s*\}$/s.test(k.getText())))
      const props = n.openingElement.attributes.properties
      if (iconOnly && !props.some((p) => ts.isJsxSpreadAttribute(p))) {
        const names = props.map((p) => p.name?.getText())
        const miss = ['title', 'aria-label'].filter((x) => !names.includes(x))
        if (miss.length) bad.push(`${path.relative(SRC, f)}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1} (${miss.join(', ')})`)
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
}
check('every icon-only button has a tip and a name', bad.length === 0, bad.join('; '))

// the Portuguese texts call the pages by their Portuguese names (the menu's)
const ptFiles = [...fs.readdirSync(path.join(SRC, 'i18n/locales/pt')).map((f) => `i18n/locales/pt/${f}`),
  'pages/Docs/PostProcessingDoc.tsx', 'pages/Docs/DataAcquisitionDoc.tsx', 'pages/Docs/SystemAnalysisDoc.tsx', 'pages/Docs/AuralizationDoc.tsx', 'pages/Docs/JuryDoc.tsx']
const english = []
for (const f of ptFiles) {
  fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').forEach((ln, i) => {
    if (/^\s*(\/\/|\/\*|\*)/.test(ln)) return                                   // comments are English by rule
    if (/\b(Post-Processing|Data Acquisition|System Analysis|Audio Preparation)\b|(?<!\()\bBatch\b(?!\))/.test(ln)) english.push(`${f}:${i + 1}`)
  })
}
check('Portuguese texts use the Portuguese page names', english.length === 0, english.join(', '))
done()
