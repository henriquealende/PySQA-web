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
  /** A-weighted RMS, A-weighted maximum in 125 ms, and first/last samples re the peak (see stimulusLevels.ts); absent in older files. */
  rmsDbfsA?: number
  maxDbfsA?: number
  edgeDb?: number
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
  /** Before the practice, the listener hears every sound once (#329): the range is known from the first answer on. */
  familiarize: boolean
  /** A pause screen every N counted trials (0 = none). */
  pauseEvery: number
  consent: string
  askAge: boolean
  askHearing: boolean
  headphoneCheck: boolean
  /** SPL at the ear of a full-scale sine on this equipment (the Audio Preparation calibration); null: not calibrated. */
  fsDbSpl: number | null
  headphone: string
  /**
   * Researcher code: when set, leaving the listener's full-screen page (Stop, Close, Next listener, See results) asks for
   * it, so a listener does not end up in the results by mistake. It guards against slips, not attacks: it is kept in
   * the test (and its file) in plain text. '' = none.
   */
  researcherPin: string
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
  /** Correct answers of the headphone check (Woods et al. 2017), out of `of`; null when the test has no check. The last attempt. */
  headphoneScore: { correct: number; of: number } | null
  /** Every attempt of the headphone check, in order (a retry does not erase a failed one; Woods et al. screen on the first). */
  headphoneAttempts?: { correct: number; of: number }[]
  /** Left out of the analysis by the researcher (Results, Batch, exports); kept with the answers. */
  excluded?: boolean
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
  // the practice draws sounds without replacement, so that few trials already show many different sounds (#329)
  let deck: number[] = []
  const deal = (not = -1): number => {
    if (!deck.some((s) => s !== not)) deck = shuffle(Array.from({ length: n }, (_, i) => i), rand)
    return deck.splice(deck.findIndex((s) => s !== not), 1)[0]
  }
  const practice: Trial[] = []
  for (let k = 0; k < Math.max(0, t.training) && n >= (t.method === 'paired' ? 2 : 1); k++) {
    if (t.method === 'paired') {
      const a = deal(), b = deal(a)
      practice.push({ kind: 'pair', a, b, training: true })
    } else practice.push({ kind: 'single', s: deal(), training: true })
  }
  return [...practice, ...counted]
}

/** The order in which one listener hears every sound before the test: drawn with the session's seed, apart from the trials. */
export function familiarOrder(n: number, seed: number): number[] {
  return shuffle(Array.from({ length: n }, (_, i) => i), rng(seed ^ 0x3c6ef372))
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

/** At most this many stimuli (the Builder's limit) and adjective pairs in a test file. */
export const MAX_STIMULI = 24
export const MAX_ADJECTIVES = 12
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/
const OPTIONAL_DEFAULTS = {
  title: '', created: '', appVersion: null, scaleEnds: ['', ''], adjectives: [], bothOrders: false, presentations: 1, training: 0, familiarize: false,
  pauseEvery: 0, consent: '', askAge: false, askHearing: false, headphoneCheck: false, fsDbSpl: null, headphone: '', researcherPin: '',
}

const isNum = (v: unknown, lo = -Infinity, hi = Infinity): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
const isInt = (v: unknown, lo: number, hi: number): v is number => isNum(v, lo, hi) && Number.isInteger(v)
const isStr = (v: unknown, max = 20000): v is string => typeof v === 'string' && v.length <= max
const isPair = (v: unknown): v is [string, string] => Array.isArray(v) && v.length === 2 && isStr(v[0], 200) && isStr(v[1], 200)

/**
 * Checks a parsed `.pysqa-teste` file (also a test read back from this browser), field by field: types and ranges of
 * everything the page reads. Returns the test or the list of the fields that are wrong; nothing is saved before this.
 */
export function validateTest(raw: any, opts: { draft?: boolean } = {}): { test: JuryTest } | { errors: string[] } {
  const errors: string[] = []
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { errors: ['not an object'] }
  // settings a file may leave out take the value of a plain test; a field that is there must have the right type
  const x = { ...OPTIONAL_DEFAULTS, ...raw }
  const bad = (ok: boolean, field: string) => { if (!ok) errors.push(field) }
  bad(x.format === JURY_FORMAT, 'format')
  bad(isInt(x.formatVersion, 1, JURY_FORMAT_VERSION), 'formatVersion')
  bad(isStr(x.id, 80) && SAFE_ID.test(x.id), 'id')
  bad(isStr(x.title, 300), 'title')
  bad(isStr(x.created, 40), 'created')
  bad(x.appVersion == null || isStr(x.appVersion, 40), 'appVersion')
  bad(JURY_METHODS.includes(x.method), 'method')
  bad(isStr(x.question, 2000), 'question')
  bad(isPair(x.scaleEnds), 'scaleEnds')
  bad(Array.isArray(x.adjectives) && x.adjectives.length <= MAX_ADJECTIVES && x.adjectives.every(isPair)
    && (x.method !== 'semantic' || x.adjectives.length > 0), 'adjectives')
  bad(typeof x.bothOrders === 'boolean', 'bothOrders')
  bad(isInt(x.presentations, 1, 3), 'presentations')
  bad(isInt(x.training, 0, 5), 'training')
  bad(typeof x.familiarize === 'boolean', 'familiarize')
  bad(isInt(x.pauseEvery, 0, 100), 'pauseEvery')
  bad(isStr(x.consent), 'consent')
  bad(typeof x.askAge === 'boolean' && typeof x.askHearing === 'boolean' && typeof x.headphoneCheck === 'boolean', 'askAge/askHearing/headphoneCheck')
  bad(x.fsDbSpl === null || isNum(x.fsDbSpl, 0, 200), 'fsDbSpl')
  bad(isStr(x.headphone, 300), 'headphone')
  bad(isStr(x.researcherPin, 32), 'researcherPin')
  // a test being built in this browser may have no sound yet (draft); a test file must have enough to run
  const minStimuli = opts.draft ? 0 : x.method === 'paired' ? 2 : 1
  if (!Array.isArray(x.stimuli) || x.stimuli.length < minStimuli || x.stimuli.length > MAX_STIMULI) errors.push('stimuli')
  else x.stimuli.forEach((s: any, i: number) => {
    const ok = s && typeof s === 'object' && isStr(s.id, 80) && isStr(s.name, 300) && isStr(s.mime, 100) && typeof s.data === 'string'
      && isNum(s.durationS, 0, 3600) && isInt(s.sampleRate, 1, 1_000_000) && isInt(s.channels, 1, 64)
      && isNum(s.rmsDbfs, -400, 20) && isNum(s.peakDbfs, -400, 20)
      && [s.rmsDbfsA, s.maxDbfsA, s.edgeDb].every((v) => v === undefined || isNum(v, -400, 40))
    if (!ok) errors.push(`stimuli[${i + 1}]`)
  })
  if (errors.length) return { errors }
  return { test: x as JuryTest }
}

/** Every headphone-check attempt in order ("0/6 → 5/6"); empty without a check. */
export function headphoneText(s: Pick<JurySession, 'headphoneScore' | 'headphoneAttempts'>): string {
  const all = s.headphoneAttempts?.length ? s.headphoneAttempts : s.headphoneScore ? [s.headphoneScore] : []
  return all.map((h) => `${h.correct}/${h.of}`).join(' → ')
}

// ── Levels at the ear ────────────────────────────────────────────────────────
/** Above this level at the ear (dB(A), maximum in 125 ms; unweighted RMS for sounds of older files) the page warns; above LEVEL_CONFIRM_DB it asks the researcher to confirm before a session. */
export const LEVEL_WARN_DB = 85
export const LEVEL_CONFIRM_DB = 100

/**
 * The loudest stimulus at the ear, and whether it needs a warning or a confirmation (null without a calibration). The level is
 * the A-weighted maximum in 125 ms (#330): the RMS of the file hid an impulsive sound with pauses.
 */
export function levelRisk(test: Pick<JuryTest, 'fsDbSpl' | 'stimuli'>): { maxDb: number; unit: string; warn: boolean; confirm: boolean } | null {
  if (test.fsDbSpl == null || !test.stimuli.length) return null
  const maxDb = Math.max(...test.stimuli.map((s) => earLevel(test, { rmsDbfs: s.maxDbfsA ?? s.rmsDbfs }) ?? -Infinity))
  const unit = test.stimuli.every((s) => s.maxDbfsA !== undefined) ? 'dB(A)' : 'dB SPL'
  return { maxDb, unit, warn: maxDb >= LEVEL_WARN_DB, confirm: maxDb >= LEVEL_CONFIRM_DB }
}

/** The reference tone when the sounds do not say their A-weighted level (older files), and the most it is then. */
export const REF_DBFS = -20

/**
 * Peak level (dBFS) of the reference tone and of the headphone check: a 1 kHz sine as loud, in dB(A), as the loudest sound of the
 * test (#330; it was -20 dBFS whatever the sounds). What the listener hears on the volume page is then the most the test asks for.
 */
export function referenceDbfs(test: Pick<JuryTest, 'stimuli'>): number {
  if (!test.stimuli.length) return REF_DBFS
  const known = test.stimuli.every((s) => s.rmsDbfsA !== undefined)
  const rms = Math.max(...test.stimuli.map((s) => s.rmsDbfsA ?? s.rmsDbfs)) + 20 * Math.log10(Math.SQRT2)
  return Math.max(-60, Math.min(known ? -3 : REF_DBFS, rms))
}

// ── Answers file (a copy of the answers that can be opened again, also on another computer) ──
export const ANSWERS_FORMAT = 'pysqa-jury-answers'
export const ANSWERS_FORMAT_VERSION = 1
export const ANSWERS_EXT = '.pysqa-respostas'

/** What identifies the same test made on two computers: method, question and the stimuli (name, length, level). */
/**
 * What the answers mean: method, question, scale ends, adjective pairs (with their poles in order) and the sounds in their
 * order (answers keep sound indices). Two tests with the same fingerprint read answers the same way.
 */
type Fingerprinted = Pick<JuryTest, 'method' | 'question' | 'stimuli' | 'scaleEnds' | 'adjectives' | 'bothOrders' | 'presentations'>
const stimKey = (t: Pick<JuryTest, 'stimuli'>) => t.stimuli.map((s) => [s.name, Math.round(s.durationS * 1000), Math.round(s.rmsDbfs * 10)])

/** Also the design: each pair in both orders (paired) or the number of presentations (scale, semantic). */
export function testFingerprint(t: Fingerprinted): string {
  return JSON.stringify([3, t.method, t.question, t.method === 'scale' ? t.scaleEnds : null, t.method === 'semantic' ? t.adjectives : null,
    t.method === 'paired' ? !!t.bothOrders : t.presentations, stimKey(t)])
}

/** Fingerprints written by earlier files, accepted only by the test with the same id (it cannot have changed: a test with answers is locked). */
function legacyFingerprints(t: Fingerprinted): string[] {
  const v2 = JSON.stringify([2, t.method, t.question, t.method === 'scale' ? t.scaleEnds : null, t.method === 'semantic' ? t.adjectives : null, stimKey(t)])
  return t.method === 'semantic' ? [v2] : [v2, JSON.stringify([t.method, t.question, stimKey(t)])]
}

/** Short stable hash (FNV-1a, base 36) for ids derived from other ids. */
function shortHash(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h.toString(36)
}

/**
 * The id a session from another test takes here. Sessions are stored by id across every test, so keeping it would move
 * the session out of the test it came from (opening a test's answers in its copy emptied the original). The id is
 * derived, not random: opening the same file again merges instead of duplicating.
 */
export function importedSessionId(id: string, testId: string): string {
  return `${id.slice(0, 60)}-i${shortHash(`${id}|${testId}`)}`
}

export function answersFile(test: JuryTest, sessions: JurySession[]) {
  return { format: ANSWERS_FORMAT, formatVersion: ANSWERS_FORMAT_VERSION, testId: test.id, testTitle: test.title, fingerprint: testFingerprint(test), saved: new Date().toISOString(), sessions }
}

function validSession(s: any, n: number, method: JuryMethod, adjectives: number): boolean {
  if (!s || typeof s !== 'object' || !isStr(s.id, 80) || !SAFE_ID.test(s.id) || !isStr(s.participant, 40) || !isInt(s.seed, 0, 2 ** 32)) return false
  if (!isStr(s.started, 40) || !(s.finished === null || isStr(s.finished, 40)) || !Array.isArray(s.answers)) return false
  const score = (h: any) => h && isInt(h.of, 1, 100) && isInt(h.correct, 0, h.of)
  if (!(s.headphoneScore == null || score(s.headphoneScore))) return false
  if (s.headphoneAttempts != null && !(Array.isArray(s.headphoneAttempts) && s.headphoneAttempts.every(score))) return false
  return s.answers.every((a: any) => {
    if (!a || !Array.isArray(a.stimuli) || !a.stimuli.every((k: unknown) => isInt(k, 0, n - 1)) || typeof a.training !== 'boolean' || !isNum(a.rtMs, 0)) return false
    if (method === 'paired') return a.stimuli.length === 2 && a.stimuli.includes(a.value)
    if (method === 'scale') return a.stimuli.length === 1 && isNum(a.value, 0, 10)
    return a.stimuli.length === 1 && Array.isArray(a.value) && a.value.length === adjectives && a.value.every((v: unknown) => isNum(v, 1, 7))
  })
}

/**
 * Reads an answers file for `test`: refused when the file describes another test (its fingerprint differs: other sounds,
 * other order, other question, scale ends or adjectives), even with the same id, or when a session is malformed. The
 * sessions come back attached to `test.id`.
 */
export function parseAnswersFile(x: any, test: JuryTest): { sessions: JurySession[] } | { errors: string[] } {
  if (!x || typeof x !== 'object' || x.format !== ANSWERS_FORMAT || !isInt(x.formatVersion, 1, ANSWERS_FORMAT_VERSION)) return { errors: ['format'] }
  // the id alone is not enough: an edited copy keeps it while its sounds may be reordered or its poles swapped
  if (x.fingerprint !== testFingerprint(test) && (x.testId !== test.id || !legacyFingerprints(test).includes(x.fingerprint))) return { errors: ['test'] }
  if (!Array.isArray(x.sessions)) return { errors: ['sessions'] }
  const bad = x.sessions.map((s: any, i: number) => (validSession(s, test.stimuli.length, test.method, test.adjectives.length) ? null : `sessions[${i + 1}]`)).filter(Boolean)
  if (bad.length) return { errors: bad }
  const foreign = x.testId !== test.id
  return { sessions: x.sessions.map((s: JurySession) => ({ ...s, testId: test.id, ...(foreign ? { id: importedSessionId(s.id, test.id) } : {}) })) }
}

/** Whether `typed` opens the researcher's actions of `test` (always, when the test has no code). Spaces around are ignored. */
export function pinMatches(test: Pick<JuryTest, 'researcherPin'>, typed: string): boolean {
  const pin = (test.researcherPin ?? '').trim()
  return !pin || typed.trim() === pin
}

/** Joins sessions read from a file with those of this browser, by session id: the one with more answers wins (a finished one over an unfinished one). */
export function mergeSessions(mine: JurySession[], theirs: JurySession[]): { sessions: JurySession[]; added: number; updated: number; duplicateCodes: string[] } {
  const byId = new Map(mine.map((s) => [s.id, s]))
  let added = 0, updated = 0
  for (const s of theirs) {
    const cur = byId.get(s.id)
    if (!cur) { byId.set(s.id, s); added++; continue }
    const better = (!!s.finished && !cur.finished) || (!!s.finished === !!cur.finished && s.answers.length > cur.answers.length)
    if (better) { byId.set(s.id, s); updated++ }
  }
  const sessions = [...byId.values()].sort((a, b) => a.started.localeCompare(b.started))
  return { sessions, added, updated, duplicateCodes: duplicateCodes(sessions) }
}

/** Participant codes used by more than one session (two computers both started at P01): they must be told apart by session. */
export function duplicateCodes(sessions: Pick<JurySession, 'participant'>[]): string[] {
  const n = new Map<string, number>()
  for (const s of sessions) n.set(s.participant, (n.get(s.participant) ?? 0) + 1)
  return [...n].filter(([, k]) => k > 1).map(([c]) => c).sort()
}

/** Expected level at the ear of a stimulus (dB SPL, unweighted): the full-scale sine level plus the stimulus RMS re a full-scale sine. */
export function earLevel(test: Pick<JuryTest, 'fsDbSpl'>, s: Pick<Stimulus, 'rmsDbfs'>): number | null {
  return test.fsDbSpl == null ? null : test.fsDbSpl + s.rmsDbfs + 20 * Math.log10(Math.SQRT2)
}

/** Silence between two sounds of the familiarisation, s. */
export const FAMILIAR_GAP_S = 0.7

/** About how long one listener takes, in minutes: the sounds, plus a few seconds to answer each trial. */
export function estimateMinutes(t: Pick<JuryTest, 'method' | 'bothOrders' | 'presentations' | 'stimuli' | 'training' | 'adjectives'> & Partial<Pick<JuryTest, 'familiarize'>>): number {
  if (!t.stimuli.length) return 0
  const meanS = t.stimuli.reduce((s, x) => s + x.durationS, 0) / t.stimuli.length
  const perTrial = t.method === 'paired' ? 2 * meanS + 4 : meanS + (t.method === 'semantic' ? 2 + 2 * t.adjectives.length : 4)
  return ((countedTrials(t) + t.training) * perTrial + (t.familiarize ? t.stimuli.length * (meanS + FAMILIAR_GAP_S) : 0)) / 60
}
