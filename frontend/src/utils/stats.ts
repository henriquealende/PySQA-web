// Statistics for the Batch charts: Pearson and Spearman correlation (ties get the mean rank) with p-value and Fisher confidence interval, least-squares line and R², pairwise correlation
// matrix. Pure functions, no React: dev-tests/test_stats.js runs them under Node against values computed with scipy.

export type Num = number | null | undefined
export type CorrMethod = 'pearson' | 'spearman'

const finite = (v: Num): v is number => typeof v === 'number' && Number.isFinite(v)

/** The pairs where both values are numbers (a missing value of one variable drops the file from that pair only). */
export function pairs(x: Num[], y: Num[]): [number[], number[]] {
  const xs: number[] = [], ys: number[] = []
  const n = Math.min(x.length, y.length)
  for (let i = 0; i < n; i++) if (finite(x[i]) && finite(y[i])) { xs.push(x[i] as number); ys.push(y[i] as number) }
  return [xs, ys]
}

export function mean(a: number[]): number { return a.reduce((s, v) => s + v, 0) / a.length }

/** Ranks from 1; equal values share the mean of the ranks they span (the convention of Spearman's coefficient with ties). */
export function ranks(a: number[]): number[] {
  const order = a.map((v, i) => [v, i] as const).sort((p, q) => p[0] - q[0])
  const out = new Array<number>(a.length)
  let i = 0
  while (i < order.length) {
    let j = i
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++
    const r = (i + j) / 2 + 1
    for (let k = i; k <= j; k++) out[order[k][1]] = r
    i = j + 1
  }
  return out
}

/** Competition ranking for a table column ("1224"): 1 is the highest value when `descending`; missing values have no rank. */
export function rankColumn(values: Num[], descending = true): (number | null)[] {
  const idx = values.map((v, i) => [v, i] as const).filter((p): p is readonly [number, number] => finite(p[0]))
  idx.sort((p, q) => (descending ? q[0] - p[0] : p[0] - q[0]))
  const out: (number | null)[] = values.map(() => null)
  idx.forEach(([v, i], pos) => { out[i] = pos > 0 && idx[pos - 1][0] === v ? (out[idx[pos - 1][1]] as number) : pos + 1 })
  return out
}

/** Pearson's r of two equally long arrays; null when fewer than 2 points or a variable is constant. */
export function pearson(x: number[], y: number[]): number | null {
  const n = Math.min(x.length, y.length)
  if (n < 2) return null
  const mx = mean(x.slice(0, n)), my = mean(y.slice(0, n))
  let sxy = 0, sxx = 0, syy = 0
  for (let i = 0; i < n; i++) { const dx = x[i] - mx, dy = y[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy }
  if (sxx === 0 || syy === 0) return null
  return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)))
}

/** Spearman's rho: Pearson's r of the ranks (ties share the mean rank). */
export function spearman(x: number[], y: number[]): number | null {
  const n = Math.min(x.length, y.length)
  return pearson(ranks(x.slice(0, n)), ranks(y.slice(0, n)))
}

export interface LinearFit { slope: number; intercept: number; r2: number; n: number }

/** Ordinary least squares y = slope·x + intercept; null with fewer than 2 points or a constant x. R² is 1 − SSres/SStot (1 when y is constant and fitted exactly). */
export function linearFit(x: number[], y: number[]): LinearFit | null {
  const n = Math.min(x.length, y.length)
  if (n < 2) return null
  const mx = mean(x.slice(0, n)), my = mean(y.slice(0, n))
  let sxy = 0, sxx = 0, syy = 0
  for (let i = 0; i < n; i++) { const dx = x[i] - mx, dy = y[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy }
  if (sxx === 0) return null
  const slope = sxy / sxx, intercept = my - slope * mx
  let ssRes = 0
  for (let i = 0; i < n; i++) { const e = y[i] - (slope * x[i] + intercept); ssRes += e * e }
  return { slope, intercept, r2: syy === 0 ? 1 : Math.max(0, 1 - ssRes / syy), n }
}

/** ln Γ(x) for x > 0 (Lanczos, g = 7). */
function lnGamma(x: number): number {
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7]
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x)
  x -= 1
  let a = c[0]
  const t = x + 7.5
  for (let i = 1; i < 9; i++) a += c[i] / (x + i)
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a)
}

/** Continued fraction of the incomplete beta function, evaluated with the modified Lentz algorithm. */
function betaContinuedFraction(a: number, b: number, x: number): number {
  const TINY = 1e-300
  let c = 1, d = 1 - (a + b) * x / (a + 1)
  if (Math.abs(d) < TINY) d = TINY
  d = 1 / d
  let h = d
  for (let m = 1; m <= 500; m++) {
    const m2 = 2 * m
    let aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2))
    d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY
    c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY
    d = 1 / d; h *= d * c
    aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1))
    d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY
    c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY
    d = 1 / d
    const del = d * c
    h *= del
    if (Math.abs(del - 1) < 1e-15) break
  }
  return h
}

/** Regularized incomplete beta function I_x(a, b), 0 ≤ x ≤ 1. */
export function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0
  if (x >= 1) return 1
  const front = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x))
  return x < (a + 1) / (a + b + 2) ? front * betaContinuedFraction(a, b, x) / a : 1 - front * betaContinuedFraction(b, a, 1 - x) / b
}

/** Upper tail P(X ≥ x) of the chi-square distribution with `df` degrees of freedom (regularized upper incomplete gamma function). */
export function chi2Sf(x: number, df: number): number {
  if (!Number.isFinite(x) || !(df > 0)) return NaN
  if (x <= 0) return 1
  const a = df / 2, z = x / 2
  const front = Math.exp(a * Math.log(z) - z - lnGamma(a))
  if (z < a + 1) {
    let term = 1 / a, sum = term
    for (let k = 1; k < 10000 && term > sum * 1e-16; k++) { term *= z / (a + k); sum += term }
    return Math.max(0, 1 - front * sum)
  }
  let b = z + 1 - a, c = 1e300, d = 1 / b, h = d
  for (let i = 1; i < 10000; i++) {
    const an = -i * (i - a)
    b += 2
    d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300
    c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300
    d = 1 / d
    h *= d * c
    if (Math.abs(d * c - 1) < 1e-15) break
  }
  return Math.min(1, front * h)
}

/** Exact two-sided binomial test of k successes in n against 1/2: twice the smaller tail, at most 1. */
export function binomialHalfP(k: number, n: number): number {
  if (!(n > 0)) return NaN
  const m = Math.min(k, n - k)
  let sum = 0
  for (let i = 0; i <= m; i++) sum += Math.exp(lnGamma(n + 1) - lnGamma(i + 1) - lnGamma(n - i + 1) - n * Math.LN2)
  return Math.min(1, 2 * sum)
}

/** Two-sided tail probability P(|T| ≥ |t|) of Student's t with `df` degrees of freedom: I_{df/(df+t²)}(df/2, 1/2). */
export function tTwoSidedP(t: number, df: number): number {
  if (!Number.isFinite(t) || !(df > 0)) return NaN
  return incompleteBeta(df / (df + t * t), df / 2, 0.5)
}

/** Inverse of the standard normal CDF (Acklam's rational approximation, relative error below 1.2e-9), 0 < p < 1. */
function normalQuantile(p: number): number {
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.383577518672690e2, -3.066479806614716e1, 2.506628277459239]
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1]
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783]
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416]
  const lo = 0.02425
  if (p < lo) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1) }
  if (p > 1 - lo) return -normalQuantile(1 - p)
  const q = p - 0.5, r = q * q
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
}

/** Two-sided Student quantile: the t with P(|T| ≥ t) = 1 − level (bisection on the exact tail probability). */
export function tQuantile(level: number, df: number): number {
  const p = 1 - level
  let lo = 0, hi = 1
  while (tTwoSidedP(hi, df) > p) hi *= 2
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2
    if (tTwoSidedP(mid, df) > p) lo = mid; else hi = mid
  }
  return (lo + hi) / 2
}

export interface CorrTest {
  r: number
  n: number
  /** Two-sided p-value of H0: no correlation (t = r·√((n−2)/(1−r²)), n−2 degrees of freedom). */
  p: number
  /** 95 % confidence interval of Pearson's r by the Fisher z transform (z = atanh r, SE = 1/√(n−3)); null for Spearman and for n < 4. */
  ci: [number, number] | null
}

/**
 * Significance of a correlation coefficient. The p-value is exact for Pearson with normal data and the usual approximation
 * for Spearman (what scipy.stats.spearmanr reports; rough for n below about 10). Spearman gets no interval: the Fisher
 * transform is only exact for Pearson, and the rank version needs an extra variance correction that is itself approximate.
 */
export function correlationTest(r: number | null, n: number, method: CorrMethod = 'pearson', level = 0.95): CorrTest | null {
  if (r == null || !Number.isFinite(r) || n < 3) return null
  const rc = Math.max(-1, Math.min(1, r))
  const p = Math.abs(rc) >= 1 ? 0 : tTwoSidedP(rc * Math.sqrt((n - 2) / (1 - rc * rc)), n - 2)
  let ci: [number, number] | null = null
  if (method === 'pearson' && n >= 4) {
    const z = Math.abs(rc) >= 1 ? Math.sign(rc) * Infinity : Math.atanh(rc)
    const half = normalQuantile(1 - (1 - level) / 2) / Math.sqrt(n - 3)
    ci = [Math.tanh(z - half), Math.tanh(z + half)]
  }
  return { r: rc, n, p, ci }
}

/** Bonferroni: the p-value needed for the whole family of `m` tests to keep the level `alpha`. */
export function bonferroniAlpha(m: number, alpha = 0.05): number { return m > 0 ? alpha / m : alpha }

/** How a p-value is written: "< 0.001" below that, three decimals otherwise. */
export function formatP(p: number): string { return p < 0.001 ? '< 0.001' : p.toFixed(3) }

export interface CorrMatrix { r: (number | null)[][]; n: number[][]; p: (number | null)[][] }

/** Correlation of every pair of columns, each pair on the rows where both have a value (`n` says how many). */
export function correlationMatrix(columns: Num[][], method: CorrMethod): CorrMatrix {
  const fn = method === 'spearman' ? spearman : pearson
  const m = columns.length
  const r: (number | null)[][] = Array.from({ length: m }, () => new Array(m).fill(null))
  const n: number[][] = Array.from({ length: m }, () => new Array(m).fill(0))
  const p: (number | null)[][] = Array.from({ length: m }, () => new Array(m).fill(null))
  for (let i = 0; i < m; i++) for (let j = i; j < m; j++) {
    const [xs, ys] = pairs(columns[i], columns[j])
    const v = i === j ? (xs.length >= 2 && pearson(xs, ys) !== null ? 1 : null) : fn(xs, ys)
    r[i][j] = r[j][i] = v
    n[i][j] = n[j][i] = xs.length
    const tst = i === j ? null : correlationTest(v, xs.length, method)
    p[i][j] = p[j][i] = tst ? tst.p : null
  }
  return { r, n, p }
}

/** Fewer files than this and a correlation says very little (with 4 points |r| > 0.8 happens by chance in about 1 case in 5). */
export const MIN_FILES_CORRELATION = 5
