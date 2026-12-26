/** What a processing tool will do to the spectrum or to the waveform, computed in the browser for the before/after preview of the Process tab (#337).
 *  The same formulas as backend/processing (filtering.py, windowing.py); dev-tests/test_process_preview.py compares them with the server's functions. */

export type ProcTool = 'filter' | 'eq' | 'weighting' | 'window' | 'trim' | 'fade' | 'loudness' | 'orders'
export const PROC_TOOLS: ProcTool[] = ['filter', 'eq', 'weighting', 'trim', 'fade', 'window', 'loudness', 'orders']

/** 1/3-octave band centres of the equaliser (nominal, ISO 266) */
export const THIRD_OCT: number[] = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
  2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000,
]
const FLOOR_DB = -300
const KAISER_BETA = 14

/** Gain in dB at each frequency of second-order sections [b0, b1, b2, a0, a1, a2] run `passes` times (2 = forward and backward, zero phase). */
export function sosGainDb(sos: number[][], passes: number, fs: number, freqs: number[]): number[] {
  return freqs.map((f) => {
    const w = (2 * Math.PI * f) / fs, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w)
    let db = 0
    for (const [b0, b1, b2, a0, a1, a2] of sos) {
      const num = (b0 + b1 * c1 + b2 * c2) ** 2 + (b1 * s1 + b2 * s2) ** 2
      const den = (a0 + a1 * c1 + a2 * c2) ** 2 + (a1 * s1 + a2 * s2) ** 2
      db += 10 * Math.log10(Math.max(num, 1e-300) / Math.max(den, 1e-300))
    }
    return Math.max(FLOOR_DB, passes * db)
  })
}

/** Gain of the harmonic notch: a notch at every harmonic of f0 below fs/2, run forward and backward with Q·K so the pair is f/Q wide at -3 dB
 *  (scipy's iirnotch in closed form: the server sends no sections for a bank this long). */
export function notchGainDb(f0: number, q: number, fs: number, freqs: number[]): number[] {
  if (!(f0 > 0) || !(q > 0)) return freqs.map(() => 0)
  const Q = q * Math.sqrt(1 + Math.SQRT2)
  const cos = freqs.map((f) => Math.cos((2 * Math.PI * f) / fs)), sin2 = freqs.map((f) => Math.sin((2 * Math.PI * f) / fs) ** 2)
  const db = freqs.map(() => 0)
  for (let k = 1; k * f0 < fs / 2 && k <= 500; k++) {
    const w0 = (2 * Math.PI * k * f0) / fs, c0 = Math.cos(w0), b2 = Math.tan(w0 / Q / 2) ** 2
    for (let i = 0; i < db.length; i++) { const d = (cos[i] - c0) ** 2; db[i] += 20 * Math.log10(Math.max(d / (d + b2 * sin2[i] + 1e-300), 1e-15)) }
  }
  return db.map((v) => Math.max(FLOOR_DB, v))
}

/** A or C weighting of IEC 61672-1, 0 dB at 1 kHz. */
export function weightingDb(curve: 'A' | 'C', freqs: number[]): number[] {
  const F1 = 20.598997 ** 2, F2 = 107.65265 ** 2, F3 = 737.86223 ** 2, F4 = 12194.217 ** 2
  const r = (f: number) => {
    const x = f * f
    return curve === 'A' ? (F4 * x * x) / ((x + F1) * Math.sqrt((x + F2) * (x + F3)) * (x + F4)) : (F4 * x) / ((x + F1) * (x + F4))
  }
  const ref = r(1000)
  return freqs.map((f) => (f > 0 ? Math.max(FLOOR_DB, 20 * Math.log10(r(f) / ref)) : FLOOR_DB))
}

/** Gain of the 1/3-octave equaliser: every line takes the gain of its band (IEC 61260-1 edges, the first band down to 0 Hz and the last up to fs/2). */
export function eqGainDb(gains: number[], freqs: number[]): number[] {
  const G = 10 ** 0.3
  return freqs.map((f) => {
    if (f <= 0) return gains[0]
    // band k covers 1000·G^((k-17∓1/2)/3)
    const k = Math.floor((3 * Math.log(f / 1000)) / Math.log(G) + 17 + 0.5)
    return gains[Math.min(Math.max(k, 0), gains.length - 1)]
  })
}

/** Modified Bessel function of the first kind, order 0. */
function i0(x: number): number {
  let sum = 1, term = 1
  for (let k = 1; k < 200; k++) { term *= (x / (2 * k)) ** 2; sum += term; if (term < sum * 1e-16) break }
  return sum
}

export function computeWindow(type: string, n: number): number[] {
  if (n === 1) return [1]
  return Array.from({ length: Math.max(n, 0) }, (_, i) => {
    const t = i / (n - 1)
    switch (type) {
      case 'Hanning': return 0.5 * (1 - Math.cos(2 * Math.PI * t))
      case 'Hamming': return 0.54 - 0.46 * Math.cos(2 * Math.PI * t)
      case 'Blackman': return 0.42 - 0.5 * Math.cos(2 * Math.PI * t) + 0.08 * Math.cos(4 * Math.PI * t)
      case 'Bartlett': return 1 - Math.abs(2 * t - 1)
      case 'Kaiser': return i0(KAISER_BETA * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2))) / i0(KAISER_BETA)
      default: return 1
    }
  })
}

/** Gain at each instant (s) of the stretch [a, b] with raised-cosine ramps of `fadeIn` and `fadeOut` seconds at its ends. */
export function fadeGain(times: number[], [a, b]: [number, number], fadeIn: number, fadeOut: number): number[] {
  const ramp = (x: number, len: number) => (len > 0 && x < len ? 0.5 * (1 - Math.cos((Math.PI * Math.max(x, 0)) / len)) : 1)
  return times.map((t) => ramp(t - a, fadeIn) * ramp(b - t, fadeOut))
}

/** The ramps in samples, or null when they do not fit in the stretch or there is none. */
export function fadeSamples(fadeInMs: number, fadeOutMs: number, fs: number, n: number): [number, number] | null {
  if (!(fadeInMs >= 0) || !(fadeOutMs >= 0)) return null
  const i = Math.floor((fadeInMs / 1000) * fs + 0.5), o = Math.floor((fadeOutMs / 1000) * fs + 0.5)
  return i + o > 0 && i + o <= n ? [i, o] : null
}

/** A stretch in seconds as the samples sent to the server, inside the file; null when it is empty or not a number. */
export function toSamples([a, b]: [number, number], fs: number, duration: number): [number, number] | null {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  const n = Math.round(duration * fs)
  const s = Math.min(Math.max(Math.round(a * fs), 0), n), e = Math.min(Math.max(Math.round(b * fs), 0), n)
  return e > s ? [s, e] : null
}
