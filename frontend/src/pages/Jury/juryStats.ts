/**
 * Analysis of a listening test (pure; tested by dev-tests/test_jury.js against numbers computed with scipy).
 *
 *  - Paired comparison: Bradley–Terry scale (maximum likelihood by the MM algorithm of Hunter 2004, normalised to sum 1),
 *    95 % interval by bootstrap over listeners; Kendall's coefficient of consistence ζ per listener (circular triads)
 *    and coefficient of agreement u of the group (Kendall & Babington Smith 1940), both on the first presentation of each pair.
 *  - Scale and semantic differential: per stimulus, the mean over listeners of each listener's mean, SD and Student 95 %
 *    interval; Kendall's W (concordance, with the tie correction); per listener, the mean absolute difference between
 *    repeated presentations of the same sound.
 *  - Significance (#331): u against choices at random (Kendall & Babington Smith), W by Friedman's chi-square, and the tendency to
 *    choose the first sound by an exact binomial test.
 */
import { binomialHalfP, chi2Sf, ranks, tQuantile } from '../../utils/stats'
import { rng, type JurySession } from './model'

/** Listeners whose ζ is below this are flagged (decision 6 of issue #25): shown, not excluded. */
export const ZETA_FLAG = 0.5
/**
 * Listeners whose circular triads are as few as a listener choosing at random would make with probability above this
 * (one-sided test of Kendall & Babington Smith) are flagged too: with few sounds ζ alone lets random choosers through.
 */
export const RANDOM_P_FLAG = 0.1
/** Below this number of sounds the consistency test cannot tell a random chooser from a consistent one (P(no triad) > 10 %). */
export const CONSISTENCY_MIN_SOUNDS = 6
/** The percentile bootstrap over listeners covers clearly less than 95 % below about this many listeners (shown as indicative). */
export const BOOT_MIN_LISTENERS = 20

export { tQuantile }   // moved to utils/stats.ts (the Batch regression uses it too)

// ── Paired comparison ─────────────────────────────────────────────────────────

/** One choice: stimulus `win` preferred to `lose`; `first` says if it was the first presentation of that pair for that listener. */
interface Choice { win: number; lose: number; first: boolean; chosenSide: 0 | 1 }

function choicesOf(s: JurySession): Choice[] {
  const seen = new Set<string>()
  const out: Choice[] = []
  for (const a of s.answers) {
    if (a.training || a.stimuli.length !== 2 || typeof a.value !== 'number') continue
    const [x, y] = a.stimuli
    const win = a.value, lose = win === x ? y : x
    const key = `${Math.min(x, y)}-${Math.max(x, y)}`
    out.push({ win, lose, first: !seen.has(key), chosenSide: win === x ? 0 : 1 })
    seen.add(key)
  }
  return out
}

/** wins[i][j]: times i was preferred to j. */
export function winMatrix(n: number, sessions: JurySession[], firstOnly = false): number[][] {
  const w = Array.from({ length: n }, () => new Array(n).fill(0))
  for (const s of sessions) for (const c of choicesOf(s)) if (!firstOnly || c.first) w[c.win][c.lose]++
  return w
}

/**
 * True when every stimulus beat, directly or through others, every other one: the directed graph "i beat j" is strongly
 * connected. Only then does the maximum-likelihood Bradley–Terry scale exist (Zermelo 1929; Ford 1957; Hunter 2004,
 * assumption 1). A sound that wins (or loses) every comparison breaks it: its π drifts to 1 (or 0) as the iterations go on.
 */
export function btIdentifiable(wins: number[][]): boolean {
  const n = wins.length
  if (n < 2) return true
  const reach = (edge: (i: number, j: number) => boolean) => {
    const seen = new Array(n).fill(false); seen[0] = true
    const stack = [0]
    while (stack.length) {
      const i = stack.pop()!
      for (let j = 0; j < n; j++) if (!seen[j] && edge(i, j)) { seen[j] = true; stack.push(j) }
    }
    return seen.every(Boolean)
  }
  return reach((i, j) => wins[i][j] > 0) && reach((i, j) => wins[j][i] > 0)
}

/** True when the pairs compared link every stimulus to every other (an undirected path): otherwise groups cannot be compared at all. */
export function comparisonConnected(wins: number[][]): boolean {
  return btIdentifiable(wins.map((row, i) => row.map((v, j) => v + wins[j][i])))
}

/** Pseudo-count added to each direction of every pair that was compared when the scale does not exist (half a win each way). */
export const BT_PSEUDO = 0.5
const BT_ITERATIONS = 10000
const BT_TOL = 1e-10

export function withPseudoCounts(wins: number[][], c = BT_PSEUDO): number[][] {
  return wins.map((row, i) => row.map((v, j) => (i !== j && v + wins[j][i] > 0 ? v + c : v)))
}

export interface BtFit {
  scale: number[]
  /** The plain scale does not exist (a sound won or lost every comparison): estimated with BT_PSEUDO added to each compared pair. */
  regularized: boolean
  /** The compared pairs do not link all the sounds: the scale compares groups that were never compared with each other. */
  disconnected: boolean
}

/**
 * The Bradley–Terry scale of a win matrix, always with the same convergence: the plain maximum-likelihood scale when it
 * exists, else (or when `regularize` is set) the scale of the matrix with the pseudo-counts.
 */
export function btFit(wins: number[][], regularize = false): BtFit {
  const disconnected = !comparisonConnected(wins)
  const reg = regularize || !btIdentifiable(wins)
  return { scale: bradleyTerry(reg ? withPseudoCounts(wins) : wins, BT_ITERATIONS, BT_TOL), regularized: reg, disconnected }
}

/** Bradley–Terry strengths (sum 1) by the MM algorithm. A stimulus never preferred gets 0: use btFit, which regularizes then. */
export function bradleyTerry(wins: number[][], iterations = 10000, tol = 1e-12): number[] {
  const n = wins.length
  let p = new Array(n).fill(1 / n)
  const W = wins.map((row) => row.reduce((s, v) => s + v, 0))
  for (let it = 0; it < iterations; it++) {
    const next = p.map((pi, i) => {
      let den = 0
      for (let j = 0; j < n; j++) {
        if (j === i) continue
        const nij = wins[i][j] + wins[j][i]
        if (nij && pi + p[j] > 0) den += nij / (pi + p[j])
      }
      return den > 0 ? W[i] / den : 0
    })
    const sum = next.reduce((s, v) => s + v, 0)
    if (!(sum > 0)) return p
    const norm = next.map((v) => v / sum)
    const change = Math.max(...norm.map((v, i) => Math.abs(v - p[i])))
    p = norm
    if (change < tol) break
  }
  return p
}

/** Kendall's ζ of one complete set of choices (a tournament): 1 − c / c_max, c = circular triads. Null when a pair is missing. */
export function kendallZeta(n: number, wins: number[][]): { zeta: number; triads: number } | null {
  if (n < 3) return null
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (wins[i][j] + wins[j][i] !== 1) return null
  const a = wins.map((row) => row.reduce((s, v) => s + v, 0))
  const c = (n * (n - 1) * (2 * n - 1)) / 12 - a.reduce((s, v) => s + v * v, 0) / 2
  const cMax = n % 2 ? (n ** 3 - n) / 24 : (n ** 3 - 4 * n) / 24
  return { zeta: 1 - c / cMax, triads: Math.round(c) }
}

const RANDOM_DRAWS = 20000
const randomCdf = new Map<number, number[]>()
/**
 * P(circular triads <= d) for a listener choosing every pair at random among n sounds (seeded Monte Carlo of 20 000
 * tournaments, cached per n; the exact table for n <= 7 is in the test).
 */
export function randomTriadsP(n: number, d: number): number | null {
  if (n < 3) return null
  let cdf = randomCdf.get(n)
  if (!cdf) {
    const rand = rng(911 + n)
    const cMax = n % 2 ? (n ** 3 - n) / 24 : (n ** 3 - 4 * n) / 24
    const count = new Array(Math.round(cMax) + 1).fill(0)
    const base = (n * (n - 1) * (2 * n - 1)) / 12
    const a = new Array(n).fill(0)
    for (let k = 0; k < RANDOM_DRAWS; k++) {
      a.fill(0)
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) a[rand() < 0.5 ? i : j]++
      let sq = 0
      for (let i = 0; i < n; i++) sq += a[i] * a[i]
      count[Math.round(base - sq / 2)]++
    }
    cdf = []
    let cum = 0
    for (const c of count) { cum += c; cdf.push(cum / RANDOM_DRAWS) }
    randomCdf.set(n, cdf)
  }
  return cdf[Math.min(Math.max(0, Math.round(d)), cdf.length - 1)]
}

/** Kendall's u: agreement of m listeners who each judged every pair once. Null below 2 listeners. */
export function kendallU(n: number, perListener: number[][][]): number | null {
  const m = perListener.length
  if (m < 2 || n < 2) return null
  const a = Array.from({ length: n }, () => new Array(n).fill(0))
  perListener.forEach((w) => { for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) a[i][j] += w[i][j] })
  let sum = 0
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) sum += (a[i][j] * (a[i][j] - 1)) / 2
  return (2 * sum) / (((m * (m - 1)) / 2) * ((n * (n - 1)) / 2)) - 1
}

const U_EXACT_COST = 3e7
/**
 * P(as much agreement or more) when m listeners choose every pair of n sounds at random: the test of Kendall & Babington Smith for u.
 * Exact, by convolving the distribution of one pair over the n(n−1)/2 pairs; with many listeners and sounds the chi-square
 * approximation. `u` is the coefficient of `kendallU`.
 */
export function agreementP(n: number, m: number, u: number, method: 'auto' | 'exact' | 'chi2' = 'auto'): { p: number; exact: boolean } | null {
  if (m < 2 || n < 2) return null
  const pairs = (n * (n - 1)) / 2, c2 = (m * (m - 1)) / 2
  const sigma = Math.round(((u + 1) / 2) * c2 * pairs)          // Σ C(a_ij, 2)
  const least = Math.floor(m / 2), low = (least * (least - 1)) / 2 + ((m - least) * (m - least - 1)) / 2     // the evenest split of a pair
  const span = c2 - low
  const exact = method === 'exact' || (method === 'auto' && (pairs * pairs * span * m) / 4 <= U_EXACT_COST) || m === 2
  if (!exact) {
    const chi2 = (4 / (m - 2)) * (sigma - (0.5 * pairs * c2 * (m - 3)) / (m - 2))
    return { p: chi2Sf(chi2, (pairs * m * (m - 1)) / (m - 2) ** 2), exact: false }
  }
  const one = new Map<number, number>()                          // agreeing listener pairs above the least -> probability
  let bin = 2 ** -m
  for (let a = 0; a <= m; a++) {
    const v = (a * (a - 1)) / 2 + ((m - a) * (m - a - 1)) / 2 - low
    one.set(v, (one.get(v) ?? 0) + bin)
    bin *= (m - a) / (a + 1)
  }
  let dist = new Float64Array([1])
  for (let k = 0; k < pairs; k++) {
    const next = new Float64Array(dist.length + span)
    one.forEach((pr, v) => { for (let i = 0; i < dist.length; i++) next[i + v] += dist[i] * pr })
    dist = next
  }
  let p = 0
  for (let i = dist.length - 1; i >= Math.max(0, sigma - pairs * low); i--) p += dist[i]
  return { p: Math.min(1, p), exact: true }
}

export interface PairedListener {
  id: string
  participant: string
  zeta: number | null
  triads: number | null
  /** Probability that a listener choosing at random has this few circular triads or fewer (null without a complete set). */
  pRandom: number | null
  /** Both orders: share of pairs answered the same way both times. */
  repeatAgreement: number | null
  /** Share of the choices that went to the sound played first (A): 0.5 is no bias. */
  firstSide: number | null
  /** Exact binomial test of that share against 0.5 (two-sided). */
  firstSideP: number | null
  flagged: boolean
}

export interface PairedResult {
  listeners: number
  wins: number[][]
  scale: number[]
  /** See BtFit: the scale was estimated with pseudo-counts because the plain one does not exist. */
  regularized: boolean
  disconnected: boolean
  ci: ([number, number] | null)[]
  /** The bootstrap interval was computed with fewer than BOOT_MIN_LISTENERS listeners: it covers less than 95 %. */
  ciFew: boolean
  /** Every resample gave the same value for some sound (unanimous listeners): no interval can be given from the bootstrap. */
  ciDegenerate: boolean
  /** Fewer than CONSISTENCY_MIN_SOUNDS sounds: ζ cannot tell a random chooser from a consistent listener. */
  consistencyWeak: boolean
  u: number | null
  /** Probability of this much agreement when everyone chooses at random, and whether it is exact or by chi-square (null without u). */
  uTest: { p: number; exact: boolean } | null
  /** The choices of all the listeners in the analysis: how many went to the sound played first, and the exact binomial test. */
  side: { first: number; n: number; p: number } | null
  perListener: PairedListener[]
}

export function analyzePaired(n: number, all: JurySession[], include: (s: JurySession) => boolean = () => true, bootstrap = 1000): PairedResult {
  const perListener: PairedListener[] = all.map((s) => {
    const ch = choicesOf(s)
    const z = kendallZeta(n, winMatrix(n, [s], true))
    const byPair = new Map<string, number[]>()
    ch.forEach((c) => { const k = `${Math.min(c.win, c.lose)}-${Math.max(c.win, c.lose)}`; byPair.set(k, [...(byPair.get(k) ?? []), c.win]) })
    const twice = [...byPair.values()].filter((v) => v.length >= 2)
    const pRandom = z ? randomTriadsP(n, z.triads) : null
    return {
      id: s.id, participant: s.participant,
      zeta: z?.zeta ?? null, triads: z?.triads ?? null, pRandom,
      repeatAgreement: twice.length ? twice.filter((v) => v[0] === v[1]).length / twice.length : null,
      firstSide: ch.length ? ch.filter((c) => c.chosenSide === 0).length / ch.length : null,
      firstSideP: ch.length ? binomialHalfP(ch.filter((c) => c.chosenSide === 0).length, ch.length) : null,
      // ζ below 0.5, or (with enough sounds for the test to mean something) not distinguishable from random choice
      flagged: z != null && (z.zeta < ZETA_FLAG || (n >= CONSISTENCY_MIN_SOUNDS && pRandom != null && pRandom > RANDOM_P_FLAG)),
    }
  })
  const used = all.filter(include)
  const wins = winMatrix(n, used)
  const fit = btFit(wins)
  const scale = fit.scale
  const complete = used.map((s) => winMatrix(n, [s], true)).filter((w) => kendallZeta(n, w) != null || n < 3)
  const u = complete.length === used.length ? kendallU(n, complete) : null
  const sides = used.flatMap((s) => choicesOf(s).map((c) => c.chosenSide))
  const first = sides.filter((k) => k === 0).length
  let ci: ([number, number] | null)[] = scale.map(() => null)
  let degenerate = false
  if (used.length >= 3 && bootstrap > 0) {
    const rand = rng(20260212)
    const perSession = used.map((s) => winMatrix(n, [s]))
    const draws: number[][] = []
    for (let b = 0; b < bootstrap; b++) {
      const w = Array.from({ length: n }, () => new Array(n).fill(0))
      for (let k = 0; k < used.length; k++) {
        const pick = perSession[Math.floor(rand() * used.length)]
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) w[i][j] += pick[i][j]
      }
      // the same estimator as the point estimate: regularized when it was, or when this draw has no plain scale
      draws.push(btFit(w, fit.regularized).scale)
    }
    ci = scale.map((_, i) => {
      const v = draws.map((d) => d[i]).sort((x, y) => x - y)
      const lo = v[Math.floor(0.025 * (v.length - 1))], hi = v[Math.ceil(0.975 * (v.length - 1))]
      // a zero-width interval is not "95 %": every listener chose the same way, the resamples cannot vary
      return hi - lo > 1e-9 * Math.max(1, Math.abs(hi)) ? [lo, hi] as [number, number] : null
    })
    degenerate = ci.some((c) => c == null)
  }
  return {
    listeners: used.length, wins, scale, regularized: fit.regularized, disconnected: fit.disconnected, ci,
    ciFew: ci.some((c) => c != null) && used.length < BOOT_MIN_LISTENERS, ciDegenerate: degenerate, consistencyWeak: n < CONSISTENCY_MIN_SOUNDS, u,
    uTest: u == null ? null : agreementP(n, complete.length, u), side: sides.length ? { first, n: sides.length, p: binomialHalfP(first, sides.length) } : null, perListener }
}

// ── Scale and semantic differential ──────────────────────────────────────────

export interface RatingStimulus { mean: number | null; sd: number | null; ci: [number, number] | null; n: number
  /** The Student interval went past the end of the scale and was cut there (#331). */
  ciCut?: boolean }
export interface RatingResult {
  listeners: number
  perStimulus: RatingStimulus[]
  /** Kendall's W over the listeners who rated every sound. */
  w: number | null
  /** Friedman's test of W: chi-square = m (n − 1) W with n − 1 degrees of freedom, m complete listeners (null without W). */
  wTest: { chi2: number; df: number; p: number; m: number } | null
  /** Per session (same order as given): mean absolute difference between presentations of the same sound; null without repeats. */
  repeatDiff: (number | null)[]
}

/** Each listener's mean rating of each sound (null when that listener did not rate it). `pick` reads the value of an answer. */
export function listenerMeans(n: number, s: JurySession, pick: (v: number | number[]) => number | null): (number | null)[] {
  const sums = new Array(n).fill(0), counts = new Array(n).fill(0)
  for (const a of s.answers) {
    if (a.training || a.stimuli.length !== 1) continue
    const v = pick(a.value)
    if (v == null || !Number.isFinite(v)) continue
    sums[a.stimuli[0]] += v; counts[a.stimuli[0]]++
  }
  return sums.map((x, i) => (counts[i] ? x / counts[i] : null))
}

/** Kendall's W with the correction for ties: 12 S / (m²(n³ − n) − m Σ T), T = Σ (t³ − t) per listener. */
export function kendallW(table: number[][]): number | null {
  const m = table.length
  const n = m ? table[0].length : 0
  if (m < 2 || n < 2) return null
  const R = new Array(n).fill(0)
  let ties = 0
  for (const row of table) {
    const r = ranks(row)
    r.forEach((v, i) => { R[i] += v })
    const counts = new Map<number, number>()
    row.forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1))
    counts.forEach((t) => { ties += t ** 3 - t })
  }
  const meanR = R.reduce((s, v) => s + v, 0) / n
  const S = R.reduce((s, v) => s + (v - meanR) ** 2, 0)
  const den = m * m * (n ** 3 - n) - m * ties
  return den > 0 ? (12 * S) / den : null
}

export function analyzeRatings(
  n: number, all: JurySession[], pick: (v: number | number[]) => number | null, include: (s: JurySession) => boolean = () => true,
  range: [number, number] = [-Infinity, Infinity],
): RatingResult {
  const repeatDiff = all.map((s) => {
    const byStim = new Map<number, number[]>()
    s.answers.forEach((a) => {
      if (a.training || a.stimuli.length !== 1) return
      const v = pick(a.value); if (v == null) return
      byStim.set(a.stimuli[0], [...(byStim.get(a.stimuli[0]) ?? []), v])
    })
    const diffs: number[] = []
    byStim.forEach((v) => { for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) diffs.push(Math.abs(v[i] - v[j])) })
    return diffs.length ? diffs.reduce((s, d) => s + d, 0) / diffs.length : null
  })
  const used = all.filter(include)
  const means = used.map((s) => listenerMeans(n, s, pick))
  const perStimulus: RatingStimulus[] = Array.from({ length: n }, (_, i) => {
    const v = means.map((m) => m[i]).filter((x): x is number => x != null)
    if (!v.length) return { mean: null, sd: null, ci: null, n: 0 }
    const mean = v.reduce((s, x) => s + x, 0) / v.length
    if (v.length < 2) return { mean, sd: null, ci: null, n: v.length }
    const sd = Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / (v.length - 1))
    const half = (tQuantile(0.95, v.length - 1) * sd) / Math.sqrt(v.length)
    const lo = Math.max(range[0], mean - half), hi = Math.min(range[1], mean + half)
    return { mean, sd, ci: [lo, hi], n: v.length, ciCut: lo > mean - half || hi < mean + half }
  })
  const complete = means.filter((m) => m.every((x) => x != null)) as number[][]
  const w = kendallW(complete), m = complete.length
  const wTest = w == null ? null : { chi2: m * (n - 1) * w, df: n - 1, p: chi2Sf(m * (n - 1) * w, n - 1), m }
  return { listeners: used.length, perStimulus, w, wTest, repeatDiff }
}

/** Ends of the two rating scales: 0-10 and the seven points between two adjectives. */
export const SCALE_RANGE: [number, number] = [0, 10]
export const SEMANTIC_RANGE: [number, number] = [1, 7]

export const scalePick = (v: number | number[]) => (typeof v === 'number' ? v : null)
export const adjectivePick = (k: number) => (v: number | number[]) => (Array.isArray(v) && v[k] != null ? v[k] : null)
