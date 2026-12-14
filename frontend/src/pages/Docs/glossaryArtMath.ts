/**
 * Pure geometry of the Glossary illustrations (GlossaryArt.tsx, issue #120): every curve is computed from its formula
 * (loudness 2^((L-40)/10), A and C weighting of IEC 61672-1, Bark of Zwicker & Terhardt) or from a seeded generator, so the
 * drawings are the same on every load. Plot area: x 30..312, y 10..108 (y grows downwards, SVG).
 */
export type Pt = [number, number]

const X0 = 30, X1 = 312, Y0 = 10, Y1 = 108

/** Mulberry32: a small deterministic generator. */
export function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const r1 = (v: number) => Math.round(v * 10) / 10
export const path = (pts: Pt[]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${r1(x)} ${r1(y)}`).join(' ')

/** Closed shape between an upper and a lower curve. */
const band = (top: Pt[], bottom: Pt[]) => `${path(top)} ${bottom.slice().reverse().map(([x, y]) => `L${r1(x)} ${r1(y)}`).join(' ')} Z`

/** log10(f) position of f in 20 Hz..20 kHz. */
export const logX = (f: number) => X0 + ((Math.log10(f) - Math.log10(20)) / 3) * (X1 - X0)

/** Loudness of a 1 kHz tone, 40..80 dB, 41 points (every 1 dB); y log2 from 1 to 16 sone. */
export function loudnessCurve(): Pt[] {
  const pts: Pt[] = []
  for (let L = 40; L <= 80; L++) {
    const n = 2 ** ((L - 40) / 10)
    pts.push([X0 + 20 + ((L - 40) / 40) * (X1 - X0 - 40), Y1 - 8 - (n / 16) * (Y1 - Y0 - 20)])
  }
  return pts
}

/** Dull spectrum (falls 6 dB per octave above 200 Hz) and a sharp one (rises above 2 kHz); x = start of the high band. */
export function sharpnessSpectra() {
  const dull: Pt[] = [], sharp: Pt[] = []
  for (let i = 0; i <= 60; i++) {
    const f = 20 * 1000 ** (i / 60)
    const d = -6 * Math.max(0, Math.log2(f / 200))
    const s = -2 * Math.max(0, Math.log2(f / 200)) + 14 * Math.exp(-((Math.log2(f / 6000)) ** 2) / 1.5)
    const y = (db: number) => 40 - db * 1.4
    dull.push([logX(f), y(d)]); sharp.push([logX(f), y(s)])
  }
  return { dull, sharp, xHigh: logX(3000) }
}

/**
 * Amplitude-modulated tone over the plot width (0.5 s): fill between ±|carrier|·envelope drawn at a fine step,
 * envelope = 1 + m·cos(2π fm t), normalised by 1 + m. Rows: centre y and half height.
 */
export function amWave(fm: number, m: number, cy = 60, half = 42) {
  const n = 600, top: Pt[] = [], bot: Pt[] = [], env: Pt[] = []
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * 0.5
    const e = (1 + m * Math.cos(2 * Math.PI * fm * t)) / (1 + m)
    const c = Math.abs(Math.sin(2 * Math.PI * 600 * t)) * 0.3 + 0.7 // visible carrier texture
    const x = X0 + (i / n) * (X1 - X0)
    top.push([x, cy - half * e * c]); bot.push([x, cy + half * e * c]); env.push([x, cy - half * e])
  }
  return { fill: band(top, bot), env: path(env) }
}

/** Noise spectrum (seeded) with one tone at 1 kHz; extra peaks for a plain spectrum. */
export function toneInNoise(peaks = 1) {
  const g = rng(7), noise: Pt[] = []
  const floorDb = 0, peakDb = 28
  const y = (db: number) => 88 - db * 2.3
  const tones = [1000, 250, 4000].slice(0, peaks)
  for (let i = 0; i <= 180; i++) {
    const f = 20 * 1000 ** (i / 180)
    let db = floorDb - 4 * Math.max(0, Math.log2(f / 2000)) + (g() - 0.5) * 3
    for (const ft of tones) db += (ft === 1000 ? peakDb : 16) * Math.exp(-((Math.log2(f / ft)) ** 2) / 0.0015)
    noise.push([logX(f), Math.min(Y1, y(db))])
  }
  return { noise, peakX: logX(1000), peakY: y(peakDb), floorY: y(floorDb) }
}

/** Steady noise with a few knocks. */
export function impulses() {
  const g = rng(11), n = 700, top: Pt[] = [], bot: Pt[] = []
  const knocks = [0.18, 0.47, 0.81]
  for (let i = 0; i <= n; i++) {
    const u = i / n
    let a = 6 + g() * 5
    for (const k of knocks) { const d = u - k; if (d >= 0) a += 40 * Math.exp(-d / 0.012) * (0.6 + 0.4 * g()) }
    const x = X0 + u * (X1 - X0)
    top.push([x, 60 - a]); bot.push([x, 60 + a])
  }
  return { fill: band(top, bot) }
}

/** IEC 61672-1 A and C weightings (dB, normalised at 1 kHz). */
export function weightA(f: number) {
  const f2 = f * f
  const ra = (12194 ** 2 * f2 * f2) / ((f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2))
  return 20 * Math.log10(ra) + 2.0
}
export function weightC(f: number) {
  const f2 = f * f
  const rc = (12194 ** 2 * f2) / ((f2 + 20.6 ** 2) * (f2 + 12194 ** 2))
  return 20 * Math.log10(rc) + 0.06
}
/** y of a weighting value: +10 dB at the top, -55 dB at the bottom. */
export const wy = (db: number) => Y0 + ((10 - db) / 65) * (Y1 - Y0)
export function weightingCurves() {
  const A: Pt[] = [], C: Pt[] = []
  for (let i = 0; i <= 120; i++) { const f = 20 * 1000 ** (i / 120); A.push([logX(f), wy(weightA(f))]); C.push([logX(f), wy(weightC(f))]) }
  const ticks: [number, string][] = [[logX(100), '100'], [logX(1000), '1k'], [logX(10000), '10k']]
  return { A, C, ticks }
}

/** A level varying in time (seeded) and the positions of its L5 and L90. */
export function levelSeries() {
  const g = rng(3), n = 200, vals: number[] = []
  let v = 0
  for (let i = 0; i < n; i++) { v = 0.85 * v + (g() - 0.5) * 6; vals.push(55 + v + (g() < 0.03 ? 12 * g() : 0)) }
  const sorted = vals.slice().sort((a, b) => b - a)
  const l5 = sorted[Math.floor(0.05 * n)], l90 = sorted[Math.floor(0.9 * n)]
  const lo = Math.min(...vals) - 2, hi = Math.max(...vals) + 2
  const y = (d: number) => Y1 - ((d - lo) / (hi - lo)) * (Y1 - Y0 - 8)
  return { curve: vals.map((d, i) => [X0 + (i / (n - 1)) * (226 - X0), y(d)] as Pt), y5: y(l5), y90: y(l90), l5, l90 }
}

/** One-third octave bars of a falling spectrum with a tone at 1 kHz. */
export function octaveBars(): [number, number, number][] {
  const out: [number, number, number][] = []
  for (let k = 0; k < 30; k++) {
    const fc = 25 * 2 ** (k / 3)
    const db = 30 - 3 * Math.max(0, Math.log2(fc / 300)) + (Math.abs(fc - 1000) < 60 ? 14 : 0)
    const xa = logX(fc / 2 ** (1 / 6)), xb = logX(fc * 2 ** (1 / 6))
    out.push([xa + 0.6, 98 - db * 2.2, Math.max(1, xb - xa - 1.2)])
  }
  return out
}

/** Spectrogram cells of a tone rising from 300 Hz to 3 kHz over a faint noise floor. */
export function spectrogramCells(): [number, number, number, number, number][] {
  const g = rng(5), cols = 40, rows = 24, out: [number, number, number, number, number][] = []
  const cw = (X1 - X0) / cols, ch = (Y1 - Y0) / rows
  for (let c = 0; c < cols; c++) {
    const ridge = rows * (0.2 + 0.6 * (c / (cols - 1)))
    for (let r = 0; r < rows; r++) {
      const v = Math.min(1, 0.06 + 0.08 * g() + 0.9 * Math.exp(-((r - ridge) ** 2) / 0.8))
      out.push([X0 + c * cw, Y1 - (r + 1) * ch, cw + 0.3, ch + 0.3, Math.round(v * 100) / 100])
    }
  }
  return out
}

/** Zwicker & Terhardt (1980): z = 13·atan(0.00076 f) + 3.5·atan((f/7500)²). */
export const bark = (f: number) => 13 * Math.atan(0.00076 * f) + 3.5 * Math.atan((f / 7500) ** 2)
export const by = (z: number) => Y1 - (z / 25) * (Y1 - Y0)
export function barkCurve() {
  const curve: Pt[] = []
  for (let i = 0; i <= 100; i++) { const f = 20 * 1000 ** (i / 100); curve.push([logX(f), by(bark(f))]) }
  const ticks: [number, string][] = [[logX(100), '100'], [logX(1000), '1k'], [logX(10000), '10k']]
  return { curve, ticks }
}

/** A sine with 24 samples over 1.5 periods. */
export function sampled() {
  const wave: Pt[] = [], dots: Pt[] = []
  const y = (u: number) => 60 - 38 * Math.sin(2 * Math.PI * 1.5 * u)
  for (let i = 0; i <= 200; i++) { const u = i / 200; wave.push([X0 + u * (X1 - X0), y(u)]) }
  for (let k = 0; k < 24; k++) { const u = (k + 0.5) / 24; dots.push([X0 + u * (X1 - X0), y(u)]) }
  return { wave, dots }
}

/** A burst: fast attack, slow decay, with its envelope. */
export function burstWave() {
  const n = 600, top: Pt[] = [], bot: Pt[] = [], env: Pt[] = []
  for (let i = 0; i <= n; i++) {
    const u = i / n
    const e = u < 0.1 ? u / 0.1 : Math.exp(-(u - 0.1) / 0.25)
    const s = Math.sin(2 * Math.PI * 40 * u)
    const x = X0 + u * (X1 - X0)
    top.push([x, 60 - 44 * e * Math.max(0, s)]); bot.push([x, 60 - 44 * e * Math.min(0, s)]); env.push([x, 60 - 44 * e])
  }
  return { fill: band(top, bot), env: path(env) }
}

export const lineArt = { path, loudnessCurve, sharpnessSpectra, amWave, toneInNoise, impulses, weightingCurves, wy, levelSeries, octaveBars, spectrogramCells, barkCurve, by, sampled, burstWave }
