/**
 * Multiple linear regression by ordinary least squares (pure; checked against statsmodels in dev-tests/test_stats.js).
 *
 *   y = b0 + b1·x1 + … + bk·xk + e
 *
 * Gives the coefficients with standard error, t, two-sided p and 95 % interval (Student, n − k − 1 degrees of freedom),
 * R², adjusted R², the F test of the whole model, the residual standard error s, leave-one-out cross-validation
 * (PRESS from the hat matrix: e_i / (1 − h_ii), so Q² = 1 − PRESS / SST and the cross-validated RMSE), the standardised
 * coefficients b_j·sd(x_j)/sd(y) and the variance inflation factor of each predictor (1 / (1 − R²_j)).
 * Rows with a missing value in y or in any predictor are left out.
 */
import { incompleteBeta, tQuantile, tTwoSidedP } from './stats'

export interface Term {
  name: string
  coef: number
  se: number
  t: number
  p: number
  ci: [number, number]
  beta: number | null   // standardised coefficient (null for the intercept)
  vif: number | null    // null for the intercept or a model with one predictor
}

export interface Regression {
  n: number
  k: number             // predictors, without the intercept
  df: number            // residual degrees of freedom n − k − 1
  terms: Term[]         // intercept first
  r2: number
  r2adj: number
  F: number | null
  pF: number | null
  s: number
  press: number
  q2: number
  rmseCv: number
  fitted: number[]
  observed: number[]
  loo: number[]          // leave-one-out prediction of each observation
  used: number[]         // indices of the input rows that were used
}

export type RegressionError = 'few' | 'collinear' | 'constant'

/** Inverse of a symmetric positive definite matrix by Gauss–Jordan with partial pivoting; null when (nearly) singular. */
export function invert(a: number[][]): number[][] | null {
  const n = a.length
  const m = a.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))])
  const scale = Math.max(...a.map((r, i) => Math.abs(r[i])), 1e-300)
  for (let c = 0; c < n; c++) {
    let piv = c
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[piv][c])) piv = r
    if (Math.abs(m[piv][c]) < 1e-12 * scale) return null
    ;[m[c], m[piv]] = [m[piv], m[c]]
    const d = m[c][c]
    for (let j = 0; j < 2 * n; j++) m[c][j] /= d
    for (let r = 0; r < n; r++) {
      if (r === c || m[r][c] === 0) continue
      const f = m[r][c]
      for (let j = 0; j < 2 * n; j++) m[r][j] -= f * m[c][j]
    }
  }
  return m.map((row) => row.slice(n))
}

/** Upper tail of the F distribution, P(F ≥ f) with (d1, d2) degrees of freedom. */
export function fUpperP(f: number, d1: number, d2: number): number {
  if (!(f >= 0) || !(d1 > 0) || !(d2 > 0)) return NaN
  return incompleteBeta(d2 / (d2 + d1 * f), d2 / 2, d1 / 2)
}

const sd = (v: number[]) => { const m = v.reduce((s, x) => s + x, 0) / v.length; return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1)) }

/** Least squares core: coefficients, residuals, hat diagonal and (X'X)^-1, or null when X'X is singular. */
function core(X: number[][], y: number[]) {
  const p = X[0].length
  const xtx = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => X.reduce((s, r) => s + r[i] * r[j], 0)))
  const inv = invert(xtx)
  if (!inv) return null
  const xty = Array.from({ length: p }, (_, i) => X.reduce((s, r, k) => s + r[i] * y[k], 0))
  const b = inv.map((row) => row.reduce((s, v, j) => s + v * xty[j], 0))
  const fitted = X.map((r) => r.reduce((s, v, j) => s + v * b[j], 0))
  const h = X.map((r) => r.reduce((s, v, i) => s + v * r.reduce((t, w, j) => t + inv[i][j] * w, 0), 0))
  return { b, inv, fitted, h }
}

/**
 * Fits y on the columns `x` (one array per predictor, same length as y). `names` labels the predictors.
 * Returns an error code instead when there are fewer than k + 2 complete rows, a predictor is constant or the predictors are collinear.
 */
export function ols(y: (number | null)[], x: (number | null)[][], names: string[], level = 0.95): Regression | { error: RegressionError } {
  const k = x.length
  const ok = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)
  const used = y.map((_, i) => i).filter((i) => ok(y[i]) && x.every((c) => ok(c[i])))
  const n = used.length
  if (k < 1 || n < k + 2) return { error: 'few' }
  const Y = used.map((i) => y[i] as number)
  const cols = x.map((c) => used.map((i) => c[i] as number))
  if (cols.some((c) => sd(c) === 0) || sd(Y) === 0) return { error: 'constant' }
  const X = used.map((_, r) => [1, ...cols.map((c) => c[r])])
  const fit = core(X, Y)
  if (!fit) return { error: 'collinear' }
  const { b, inv, fitted, h } = fit
  if (h.some((v) => v > 1 - 1e-10)) return { error: 'collinear' }
  const df = n - k - 1
  const resid = Y.map((v, i) => v - fitted[i])
  const sse = resid.reduce((s, e) => s + e * e, 0)
  const meanY = Y.reduce((s, v) => s + v, 0) / n
  const sst = Y.reduce((s, v) => s + (v - meanY) ** 2, 0)
  const s2 = sse / df
  const r2 = 1 - sse / sst
  const r2adj = 1 - (1 - r2) * (n - 1) / df
  const F = k > 0 && sse > 0 ? ((sst - sse) / k) / s2 : null
  const tq = tQuantile(level, df)
  const sdY = sd(Y)
  // VIF: R² of each predictor on the others (only with two or more predictors)
  const vifs = cols.map((c, j) => {
    if (k < 2) return null
    const others = cols.filter((_, m) => m !== j)
    const f = core(c.map((_, r) => [1, ...others.map((o) => o[r])]), c)
    if (!f) return Infinity
    const mc = c.reduce((s, v) => s + v, 0) / n
    const r2j = 1 - c.reduce((s, v, r) => s + (v - f.fitted[r]) ** 2, 0) / c.reduce((s, v) => s + (v - mc) ** 2, 0)
    return r2j >= 1 ? Infinity : 1 / (1 - r2j)
  })
  const terms: Term[] = b.map((coef, j) => {
    const se = Math.sqrt(s2 * inv[j][j])
    const t = se > 0 ? coef / se : (coef === 0 ? 0 : Infinity)
    return {
      name: j === 0 ? '' : names[j - 1], coef, se, t, p: se > 0 ? tTwoSidedP(t, df) : 0, ci: [coef - tq * se, coef + tq * se],
      beta: j === 0 ? null : coef * sd(cols[j - 1]) / sdY, vif: j === 0 ? null : vifs[j - 1],
    }
  })
  const loo = Y.map((v, i) => v - resid[i] / (1 - h[i]))
  const press = resid.reduce((s, e, i) => s + (e / (1 - h[i])) ** 2, 0)
  return {
    n, k, df, terms, r2, r2adj, F, pF: F == null ? null : fUpperP(F, k, df), s: Math.sqrt(s2),
    press, q2: 1 - press / sst, rmseCv: Math.sqrt(press / n), fitted, observed: Y, loo, used,
  }
}

export const isRegression = (r: Regression | { error: RegressionError } | null | undefined): r is Regression => !!r && !('error' in r)

/** Fewer than this many sounds per predictor and the panel warns that the model may not hold for new sounds. */
export const MIN_PER_PREDICTOR = 5
