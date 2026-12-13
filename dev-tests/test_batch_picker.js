// The Batch column picker (issue #80): pages/Batch/columnGroups.ts. Every metric in exactly one group, presets made of known keys and
// added (not replaced), the accent-free search, the metrics an annoyance model adds, and the PT/EN texts the picker reads.
const fs = require('fs')
const path = require('path')
const { loadTs, check, done } = require('./ts_load')
const G = loadTs('pages/Batch/columnGroups.ts')
const C = loadTs('pages/Batch/config.ts')

const all = C.BATCH_METRICS.map((m) => m.key)
const grouped = G.BATCH_GROUPS.flatMap((g) => g.keys)
check('every Batch metric is in a group', all.every((k) => grouped.includes(k)), all.filter((k) => !grouped.includes(k)))
check('no metric in two groups', new Set(grouped).size === grouped.length)
check('groups name only Batch metrics', grouped.every((k) => all.includes(k)))

const ann = C.ANNOYANCE_MODELS.map((a) => a.key)
check('presets name known metrics and models', G.BATCH_PRESETS.every((p) => p.metrics.every((k) => all.includes(k)) && p.annoyance.every((k) => ann.includes(k))))
const r = G.applyPreset(['ipm', 'loudness_zwk'], [], 'classic')
check('a preset is added after what was chosen', r.metrics.join() === 'ipm,loudness_zwk,sharpness_din,roughness_dw,fluctuation_ecma', r.metrics)
check('preset active once added', G.presetActive(r.metrics, r.annoyance, 'classic') && !G.presetActive(r.metrics, r.annoyance, 'level'))
check('annoyance preset', G.applyPreset([], ['sil'], 'zwk').annoyance.join() === 'sil,zwk')
check('unknown preset changes nothing', G.applyPreset(['ipm'], [], 'nope').metrics.join() === 'ipm')

check('search ignores accents and case', G.matches('flutuacao RAPIDA', ['Roughness D&W', 'flutuação rápida · Daniel & Weber']))
check('search needs every word', !G.matches('ecma tonal', ['Loudness ECMA']) && G.matches('ecma tonal', ['Tonality ECMA']))
check('empty search shows everything', G.matches('  ', ['x']))

check('Zwicker–Fastl adds what is missing', G.extraFor('zwk', ['loudness_zwk', 'sharpness_din']).join() === 'roughness_dw,fluctuation_ecma')
check('nothing added when all chosen', G.extraFor('sil', C.SIL_NEEDS).length === 0)

// Texts: every key the picker builds exists in both languages
const keysOf = (lang) => {
  const dir = path.join(__dirname, '../frontend/src/i18n/locales', lang)
  return new Set(fs.readdirSync(dir).flatMap((f) => [...fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/^\s*'([^']+)':/gm)].map((m) => m[1])))
}
const needed = [
  ...G.BATCH_GROUPS.map((g) => g.titleKey), ...G.BATCH_PRESETS.map((p) => p.titleKey), ...all.map((k) => `bp.hint.${k}`), ...ann.map((k) => `bp.ann.${k}`),
  'bp.g.annoyance', 'bp.g.models', 'bp.columns', 'bp.add', 'bp.empty', 'bp.remove', 'bp.search', 'bp.uses', 'bp.alsoComputed', 'bp.count', 'bp.clear', 'bp.done',
]
for (const lang of ['pt', 'en']) {
  const have = keysOf(lang)
  const missing = needed.filter((k) => !have.has(k))
  check(`${lang}: picker texts exist`, missing.length === 0, missing)
}
check('PT says flutuação rápida, never rugosidade', !/rugosidade/i.test(fs.readFileSync(path.join(__dirname, '../frontend/src/i18n/locales/pt/batchpicker.ts'), 'utf8')))
done()
