// Annoyance models of the Batch page (pure TypeScript, no browser). Run: node dev-tests/test_annoyance.js
// The expected numbers were computed by hand from the published formulas (Python, outside the code under test).
const { loadTs, check, done } = require('./ts_load')
const { computeZWK, computeMore, computeDi, ANNOYANCE_NEEDS } = loadTs('pages/Batch/config.ts')

const near = (a, b, tol = 1e-6) => a != null && Math.abs(a - b) <= tol * Math.max(1, Math.abs(b))
// N5 = 20 sone, S = 2.2 acum (no time series), R5 = 0.3 asper, F5 = 0.5 vacil, K5 = 0.4 t.u.
const row = {
  raw: {
    loudness_zwk: { global: 18, n5: 20 }, sharpness_din: { global: 2.2 }, roughness_dw: { global: 0.25, n5: 0.3 },
    fluctuation_ecma: { global: 0.45, n5: 0.5 }, tonality_aures: { global: 0.3, n5: 0.4 },
  },
  loudness_zwk: 18, sharpness_din: 2.2, roughness_dw: 0.25, fluctuation_ecma: 0.45, tonality_aures: 0.3,
}
check('More (2010): PA = N5 (1 + sqrt(g0 + g1 wS² + g2 wFR² + g3 wT²))', near(computeMore(row), 41.825396613530785), computeMore(row))
check('Di et al. (2016): PA = N5 (1 + sqrt(wS² + wFR² + wT²)), wT = 6.41 K5 / N5^0.52', near(computeDi(row), 32.355842061954824), computeDi(row))
check('Zwicker-Fastl is unchanged (N5, global R and F)', near(computeZWK(row), 20 * (1 + Math.sqrt(((2.2 - 1.75) * 0.25 * Math.log10(30)) ** 2 + (2.18 / 20 ** 0.4 * (0.4 * 0.45 + 0.6 * 0.25)) ** 2))))

// No sharpness above 1.75, no roughness, no fluctuation, no tonality: the sum under the root of More is g0 < 0 and the model falls back to Zwicker-Fastl (= N5)
const flat = { raw: { loudness_zwk: { global: 5, n5: 5 }, sharpness_din: { global: 1 }, roughness_dw: { global: 0, n5: 0 }, fluctuation_ecma: { global: 0, n5: 0 }, tonality_aures: { global: 0, n5: 0 } } }
check('More: negative argument falls back to Zwicker-Fastl', near(computeMore(flat), 5), computeMore(flat))
check('Di: no tonality gives Zwicker-Fastl with the 5 % values', near(computeDi(flat), 5), computeDi(flat))

const missing = { raw: { ...row.raw, tonality_aures: undefined } }
check('More and Di are empty without the Aures tonality', computeMore(missing) === null && computeDi(missing) === null)
check('More and Di ask for the Aures tonality', ANNOYANCE_NEEDS.more.includes('tonality_aures') && ANNOYANCE_NEEDS.di.includes('tonality_aures'))
check('More and Di ask for what Zwicker-Fastl asks for', ANNOYANCE_NEEDS.zwk.every(k => ANNOYANCE_NEEDS.more.includes(k)))
done()
