// The result of a metric in words (#113): utils/metricExplain.ts. Run from frontend/: node ../dev-tests/test_metric_explain.js
const fs = require('fs'), path = require('path')
const { loadTs, check, done } = require('./ts_load')
const M = loadTs('utils/metricExplain.ts')
const G = loadTs('pages/Docs/glossary.ts')

const types = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'src', 'types', 'index.ts'), 'utf8')
const keys = [...types.matchAll(/\| '([a-z_]+)'/g)].map((m) => m[1]).filter((k) => k !== 'none')
const metricKeys = keys.filter((k) => /_|ipm/.test(k) && !['free', 'diffuse', 'exact', 'fast'].includes(k))
const ids = new Set(G.GLOSSARY.map((e) => e.id))
const ex = fs.readFileSync(path.join(__dirname, '..', 'backend', 'utils', 'example_sounds.py'), 'utf8')
const missing = metricKeys.filter((k) => !M.METRIC_GLOSSARY[k])
check('every metric has a glossary entry', missing.length === 0, missing.join(', '))
check('every glossary link exists', Object.values(M.METRIC_GLOSSARY).every((m) => ids.has(m.glossary)))
check('every scale link exists in the example sounds', Object.values(M.METRIC_GLOSSARY).every((m) => !m.scale || ex.includes(`"id": "${m.scale}", "metric"`)))

// phon: 1 sone = 40 phon, doubling every 10 phon; below 1 sone Zwicker's power law, continuous at 1 sone
const near = (a, b, t) => Math.abs(a - b) <= t
check('phon of 1, 2, 4, 16 sone = 40, 50, 60, 80', [[1, 40], [2, 50], [4, 60], [16, 80]].every(([s, p]) => near(M.phonOf(s), p, 1e-9)))
check('phon below 1 sone is continuous and increasing', near(M.phonOf(0.9999), 40, 0.05) && M.phonOf(0.1) < M.phonOf(0.5) && M.phonOf(0.5) < 40)

// #279: no band nor anchor for an uncalibrated file (the value is on an assumed scale); TNR/PR and tonal audibility are relative
const unc = M.explainMetric('level_laf', { global: 47.6, calibrated: false }, 'pt')
check('uncalibrated level: neutral note, no anchor', unc.band.tone === 'neutral' && !unc.anchor && !/escritório/.test(unc.band.text), JSON.stringify(unc))
check('uncalibrated loudness: no phon anchor', !M.explainMetric('loudness_zwk', { global: 4, calibrated: false }, 'en').anchor)
check('uncalibrated TNR keeps the ECMA-74 verdict', M.explainMetric('tnr_ecma', { global: 9, prominent: [true], calibrated: false }, 'pt').band.tone === 'high')
check('calibrated level keeps its band', M.explainMetric('level_laf', { global: 47.6, calibrated: true }, 'pt').band.tone !== 'neutral')

// bands: increasing tones, edges
const tone = (k, v) => M.explainMetric(k, { global: v }, 'pt').band.tone
check('loudness bands', tone('loudness_zwk', 0.5) === 'low' && tone('loudness_zwk', 8) === 'mid' && tone('loudness_zwk', 30) === 'high' && tone('loudness_zwk', 100) === 'unusual')
check('roughness bands', tone('roughness_dw', 0.05) === 'low' && tone('roughness_dw', 0.45) === 'mid' && tone('roughness_dw', 1.02) === 'high' && tone('roughness_dw', 2) === 'unusual')
check('level: 85 dB(A) and above is unusual', tone('level_laf', 84.9) === 'high' && tone('level_laf', 85) === 'unusual')
for (const g of M.BAND_GROUPS) {
  const edges = []
  for (let v = 0; v < 200; v += 0.01) { const b = M.bandOf(g, v); if (!edges.length || edges[edges.length - 1] !== b[2]) edges.push(b[2]) }
  check(`${g}: every band is reached in order`, edges.length >= 3, edges.join(' / '))
}

// anchors
const a = (k, v, l = 'pt') => M.explainMetric(k, { global: v }, l).anchor
check('loudness anchor: 8 sone ~ 70 phon', /70 phon/.test(a('loudness_zwk', 8)) && /70 phon/.test(a('loudness_zwk', 8, 'en')))
// #293: ECMA-418-2 has its own sone; a 1 kHz tone at 60 dB is 2.793 sone_HMS and 60 phon (Zwicker's formula said 55, "low")
check('ECMA loudness: 2.793 sone_HMS = 60 phon, moderate', /60 phon/.test(a('loudness_ecma', 2.793)) && tone('loudness_ecma', 2.793) === 'mid' && a('loudness_zwk', 2.793) !== a('loudness_ecma', 2.793), a('loudness_ecma', 2.793))
check('ECMA loudness: every point of the table, and between them', M.ECMA_1KHZ_SONE.every((s, i) => near(M.phonOfEcma(s), 10 + 5 * i, 1e-6)) && near(M.phonOfEcma(Math.sqrt(1 * 1.326)), 42.5, 1e-6))
check('ECMA loudness: no phon outside the table', M.phonOfEcma(0.01) === null && M.phonOfEcma(100) === null && a('loudness_ecma', 100) === undefined)
check('both loudness scales change band at the same phon', [40, 60, 80, 100].every((p) => { const e = M.ECMA_1KHZ_SONE[(p - 10) / 5], z = 2 ** ((p - 40) / 10); return tone('loudness_ecma', e * 1.001) === tone('loudness_zwk', z * 1.001) && tone('loudness_ecma', e * 0.999) === tone('loudness_zwk', z * 0.999) }))
check('roughness anchor: 1.02 asper is close to the reference', /Próximo/.test(a('roughness_dw', 1.02)))
check('roughness anchor: 0.45 asper is 45 % of the reference', /45 %/.test(a('roughness_dw', 0.45)))
check('sharpness anchor: 2.8 acum is 2.8 times the reference', /2,8 vezes/.test(a('sharpness_din', 2.8)) && /2.8 times/.test(a('sharpness_din', 2.8, 'en')))
check('level anchor: 90 dB(A) is 5 dB above 85', /5 dB acima/.test(a('level_laf', 90)))

// TNR / PR and tonal audibility
const b = (k, r) => M.explainMetric(k, r, 'pt').band
check('TNR: counts prominent tones', /2 tons proeminentes/.test(b('tnr_ecma', { global: 9, prominent: [true, false, true] }).text) && b('pr_ecma', { global: 3, prominent: [false] }).tone === 'low')
check('tonal audibility: sign of ΔL', b('tonal_audibility', { global: 3.2 }).tone === 'high' && b('tonal_audibility', { global: -1 }).tone === 'low' && /nenhum tom/.test(b('tonal_audibility', { global: null }).text))
check('IPM: no band (the author decides)', !M.explainMetric('ipm', { global: 12 }, 'pt').band)
check('an error gives only the glossary link', !M.explainMetric('loudness_zwk', { error: 'x' }, 'pt').band)
check('unknown metric: null', M.explainMetric('none', { global: 1 }, 'pt') === null)

// Portuguese terminology
const src = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'src', 'utils', 'metricExplain.ts'), 'utf8')
check('no "aspereza" or "rugosidade"', !/aspereza|rugosidade/i.test(src))
done()
