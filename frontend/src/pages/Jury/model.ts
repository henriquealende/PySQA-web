/**
 * Listening test (jury test): the test file, the trial schedule and the answers. Pure: no React, no store, no browser API,
 * so dev-tests/test_jury.js can load it under Node.
 *
 * Everything stays in the browser of the lab computer: the test (with its stimuli) is saved as a `.pysqa-teste` file and
 * in IndexedDB, the answers only in IndexedDB until the researcher exports them. Nothing is sent to the server.
 */

export const JURY_FORMAT = 'pysqa-jury'
export const JURY_FORMAT_VERSION = 1
export const JURY_EXT = '.pysqa-teste'

export type JuryMethod = 'paired' | 'scale' | 'semantic'
export const JURY_METHODS: JuryMethod[] = ['paired', 'scale', 'semantic']

/** Ready-made questions (keys of the texts `jury.q.<id>` in both languages); the researcher can edit the text. */
export const QUESTION_PRESETS: Record<JuryMethod, string[]> = {
  paired: ['annoying', 'preferred', 'pleasant'],
  scale: ['annoyance'],
  semantic: ['describe'],
}

export interface Stimulus {
  id: string
  /** The file name, shown to the researcher only (the listener sees "Som 1", "Sound 1"...). */
  name: string
  mime: string
  /** The file bytes, base64. */
  data: string
  durationS: number
  sampleRate: number
  channels: number
  /** RMS of the loudest channel, dB re full scale (a full-scale sine reads −3.01 dB). */
  rmsDbfs: number
  peakDbfs: number
}

export interface JuryTest {
  format: typeof JURY_FORMAT
  formatVersion: number
  id: string
  title: string
  created: string
  appVersion: string | null
  method: JuryMethod
  question: string
  /** Scale method: the words at both ends of the 0–10 scale. */
  scaleEnds: [string, string]
  /** Semantic differential: the adjective pairs, rated on 7 points. */
  adjectives: [string, string][]
  /** Paired comparison: every pair in both orders (consistency), not only once. */
  bothOrders: boolean
  /** Scale and semantic: how many times each sound is presented (1–3). */
  presentations: number
  /** Practice trials at the start that do not count. */
  training: number
  /** A pause screen every N counted trials (0 = none). */
  pauseEvery: number
  consent: string
  askAge: boolean
  askHearing: boolean
  headphoneCheck: boolean
  /** SPL at the ear of a full-scale sine on this equipment (the Audio Preparation calibration); null: not calibrated. */
  fsDbSpl: number | null
  headphone: string
  stimuli: Stimulus[]
}

export type Trial =
  | { kind: 'pair'; a: number; b: number; training: boolean }
  | { kind: 'single'; s: number; training: boolean }

export interface JuryAnswer {
  trial: number
  /** Indices of the stimuli presented, in the order shown (A, B for a pair). */
  stimuli: number[]
  training: boolean
  /** Paired: the index of the stimulus chosen. Scale: 0–10. Semantic: one value 1–7 per adjective pair. */
  value: number | number[]
  rtMs: number
  at: string
}

export interface JurySession {
  id: string
  testId: string
  participant: string
  ageBand: string | null
  hearingIssue: 'yes' | 'no' | null
  /** Correct answers of the headphone check (Woods et al. 2017), out of `of`; null when the test has no check. */
  headphoneScore: { correct: number; of: number } | null
  seed: number
  started: string
  finished: string | null
  answers: JuryAnswer[]
}

export const AGE_BANDS = ['18-29', '30-39', '40-49', '50-59', '60+']

export const DEFAULT_ADJECTIVES_PT: [string, string][] = [
  ['silencioso', 'ruidoso'], ['suave', 'áspero'], ['grave', 'agudo'], ['constante', 'flutuante'], ['agradável', 'desagradável'],
]
export const DEFAULT_ADJECTIVES_EN: [string, string][] = [
  ['quiet', 'loud'], ['smooth', 'rough'], ['dull', 'sharp'], ['steady', 'fluctuating'], ['pleasant', 'unpleasant'],
]

/** Seeded generator (mulberry32): the same seed gives the same order, so the export can say how it was drawn. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffle<T>(items: T[], rand: () => number): T[] {
  const a = items.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Number of counted trials of a test (no practice). */
export function countedTrials(t: Pick<JuryTest, 'method' | 'bothOrders' | 'presentations' | 'stimuli'>): number {
  const n = t.stimuli.length
  return t.method === 'paired' ? (n * (n - 1) / 2) * (t.bothOrders ? 2 : 1) : n * Math.max(1, t.presentations)
}

/**
 * The trials of one listener, drawn with `seed`: the practice trials first, then the counted ones in random order.
 * Paired: every pair once, each in a random order (A/B side), or in both orders; no pair twice in a row where avoidable.
 * Scale / semantic: each sound `presentations` times; the same sound never twice in a row where avoidable.
 */
export function buildTrials(t: Pick<JuryTest, 'method' | 'bothOrders' | 'presentations' | 'stimuli' | 'training'>, seed: number): Trial[] {
  const rand = rng(seed)
  const n = t.stimuli.length
  let counted: Trial[] = []
  if (t.method === 'paired') {
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      if (t.bothOrders) counted.push({ kind: 'pair', a: i, b: j, training: false }, { kind: 'pair', a: j, b: i, training: false })
      else counted.push(rand() < 0.5 ? { kind: 'pair', a: i, b: j, training: false } : { kind: 'pair', a: j, b: i, training: false })
    }
  } else {
    for (let r = 0; r < Math.max(1, t.presentations); r++) for (let s = 0; s < n; s++) counted.push({ kind: 'single', s, training: false })
  }
  counted = spreadRepeats(shuffle(counted, rand), rand)
  const practice: Trial[] = []
  for (let k = 0; k < Math.max(0, t.training) && n >= (t.method === 'paired' ? 2 : 1); k++) {
    if (t.method === 'paired') {
      const a = Math.floor(rand() * n)
      let b = Math.floor(rand() * (n - 1)); if (b >= a) b++
      practice.push({ kind: 'pair', a, b, training: true })
    } else practice.push({ kind: 'single', s: Math.floor(rand() * n), training: true })
  }
  return [...practice, ...counted]
}

const sameItem = (x: Trial, y: Trial) => x.kind === 'pair' && y.kind === 'pair'
  ? Math.min(x.a, x.b) === Math.min(y.a, y.b) && Math.max(x.a, x.b) === Math.max(y.a, y.b)
  : x.kind === 'single' && y.kind === 'single' && x.s === y.s

/** Moves a trial that repeats the one before it to a place where it does not (a few passes; leaves it when there is none). */
function spreadRepeats(trials: Trial[], rand: () => number): Trial[] {
  const a = trials.slice()
  for (let pass = 0; pass < 3; pass++) {
    let moved = false
    for (let i = 1; i < a.length; i++) {
      if (!sameItem(a[i], a[i - 1])) continue
      const start = Math.floor(rand() * a.length)
      for (let k = 0; k < a.length; k++) {
        const j = (start + k) % a.length
        if (j === i || j === i - 1) continue
        const ok = (p: number, x: Trial) => (p - 1 < 0 || p - 1 === i || !sameItem(a[p - 1], x)) && (p + 1 >= a.length || p + 1 === i || !sameItem(a[p + 1], x))
        if (ok(j, a[i]) && ok(i, a[j])) { [a[i], a[j]] = [a[j], a[i]]; moved = true; break }
      }
    }
    if (!moved) break
  }
  return a
}

/** Listener label of a stimulus: the number in the order of the test (never the file name). */
export const soundNumber = (i: number) => i + 1

export function newId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8)
  return `${prefix}-${Date.now().toString(36)}-${rand}`
}

/** Next free participant code: P01, P02... */
export function nextParticipant(used: string[]): string {
  for (let k = 1; ; k++) {
    const code = `P${String(k).padStart(2, '0')}`
    if (!used.includes(code)) return code
  }
}

/** Checks a parsed `.pysqa-teste` file; returns the test or a list of what is wrong. */
export function validateTest(x: any): { test: JuryTest } | { errors: string[] } {
  const errors: string[] = []
  if (!x || typeof x !== 'object') return { errors: ['not an object'] }
  if (x.format !== JURY_FORMAT) errors.push('format')
  if (typeof x.formatVersion !== 'number' || x.formatVersion > JURY_FORMAT_VERSION) errors.push('formatVersion')
  if (!JURY_METHODS.includes(x.method)) errors.push('method')
  if (!Array.isArray(x.stimuli) || x.stimuli.length < (x.method === 'paired' ? 2 : 1)) errors.push('stimuli')
  else if (x.stimuli.some((s: any) => typeof s?.data !== 'string' || typeof s?.mime !== 'string')) errors.push('stimuli.data')
  if (typeof x.question !== 'string') errors.push('question')
  if (x.method === 'semantic' && (!Array.isArray(x.adjectives) || !x.adjectives.length)) errors.push('adjectives')
  if (errors.length) return { errors }
  return { test: x as JuryTest }
}

/** Expected level at the ear of a stimulus (dB SPL, unweighted): the full-scale sine level plus the stimulus RMS re a full-scale sine. */
export function earLevel(test: Pick<JuryTest, 'fsDbSpl'>, s: Pick<Stimulus, 'rmsDbfs'>): number | null {
  return test.fsDbSpl == null ? null : test.fsDbSpl + s.rmsDbfs + 20 * Math.log10(Math.SQRT2)
}

/** About how long one listener takes, in minutes: the sounds, plus a few seconds to answer each trial. */
export function estimateMinutes(t: Pick<JuryTest, 'method' | 'bothOrders' | 'presentations' | 'stimuli' | 'training' | 'adjectives'>): number {
  if (!t.stimuli.length) return 0
  const meanS = t.stimuli.reduce((s, x) => s + x.durationS, 0) / t.stimuli.length
  const perTrial = t.method === 'paired' ? 2 * meanS + 4 : meanS + (t.method === 'semantic' ? 2 + 2 * t.adjectives.length : 4)
  return ((countedTrials(t) + t.training) * perTrial) / 60
}
