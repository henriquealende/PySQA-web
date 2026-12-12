// Statistics for the Batch charts: Pearson and Spearman correlation (ties get the mean rank), least-squares line and R², pairwise correlation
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

export interface CorrMatrix { r: (number | null)[][]; n: number[][] }

/** Correlation of every pair of columns, each pair on the rows where both have a value (`n` says how many). */
export function correlationMatrix(columns: Num[][], method: CorrMethod): CorrMatrix {
  const fn = method === 'spearman' ? spearman : pearson
  const m = columns.length
  const r: (number | null)[][] = Array.from({ length: m }, () => new Array(m).fill(null))
  const n: number[][] = Array.from({ length: m }, () => new Array(m).fill(0))
  for (let i = 0; i < m; i++) for (let j = i; j < m; j++) {
    const [xs, ys] = pairs(columns[i], columns[j])
    const v = i === j ? (xs.length >= 2 && pearson(xs, ys) !== null ? 1 : null) : fn(xs, ys)
    r[i][j] = r[j][i] = v
    n[i][j] = n[j][i] = xs.length
  }
  return { r, n }
}

/** Fewer files than this and a correlation says very little (with 4 points |r| > 0.8 happens by chance in about 1 case in 5). */
export const MIN_FILES_CORRELATION = 5
