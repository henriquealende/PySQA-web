/**
 * What the listening test measures of each sound when it is added (pure; dev-tests/test_jury.js): RMS and peak, the A-weighted RMS
 * and the A-weighted maximum in 125 ms (exposure: an impulsive sound is far above its RMS), and how abruptly it starts or ends.
 */

const FLOOR_DB = -200
const db = (x: number) => (x > 0 ? Math.max(FLOOR_DB, 20 * Math.log10(x)) : FLOOR_DB)

interface Biquad { b0: number; b1: number; b2: number; a1: number; a2: number }

/** A weighting of IEC 61672-1 by the bilinear transform with each corner prewarped, 0 dB at 1 kHz (the design of the recorder's worklet). */
export function designAWeighting(fs: number): { stages: Biquad[]; gain: number } {
  const c = 2 * fs
  const warp = (f: number) => c * Math.tan((Math.PI * f) / fs)
  const w1 = warp(20.598997), w2 = warp(107.65265), w3 = warp(737.86223), w4 = warp(Math.min(12194.217, 0.45 * fs))
  // (B2 s² + B1 s + B0) / (s² + A1 s + A0) with s = c (1 − z⁻¹)/(1 + z⁻¹)
  const section = (B2: number, B1: number, B0: number, A1: number, A0: number): Biquad => {
    const d = c * c + A1 * c + A0
    return { b0: (B2 * c * c + B1 * c + B0) / d, b1: (2 * B0 - 2 * B2 * c * c) / d, b2: (B2 * c * c - B1 * c + B0) / d, a1: (2 * A0 - 2 * c * c) / d, a2: (c * c - A1 * c + A0) / d }
  }
  const stages = [section(1, 0, 0, 2 * w1, w1 * w1), section(1, 0, 0, w2 + w3, w2 * w3), section(0, 0, w4 * w4, 2 * w4, w4 * w4)]
  const w = (2 * Math.PI * 1000) / fs
  const mag = (s: Biquad) => Math.hypot(s.b0 + s.b1 * Math.cos(w) + s.b2 * Math.cos(2 * w), s.b1 * Math.sin(w) + s.b2 * Math.sin(2 * w))
    / Math.hypot(1 + s.a1 * Math.cos(w) + s.a2 * Math.cos(2 * w), s.a1 * Math.sin(w) + s.a2 * Math.sin(2 * w))
  return { stages, gain: 1 / stages.reduce((g, s) => g * mag(s), 1) }
}

export interface StimulusLevels { rmsDbfs: number; peakDbfs: number; rmsDbfsA: number; maxDbfsA: number; edgeDb: number }

/** Levels of the loudest channel, dB re full scale (RMS: a full-scale sine reads −3.01). `edgeDb`: the first or last samples re the peak. */
export function measureStimulus(channels: Float32Array[], fs: number): StimulusLevels {
  const { stages, gain } = designAWeighting(fs)
  let rms = 0, peak = 0, rmsA = 0, maxA = 0, edge = 0
  const hop = Math.max(1, Math.round(fs / 32))                  // four hops make the 125 ms window
  for (const x of channels) {
    const st = stages.map(() => [0, 0])
    let sum = 0, sumA = 0, acc = 0
    const parts: number[] = []
    for (let i = 0; i < x.length; i++) {
      const v = x[i], a = Math.abs(v)
      sum += v * v
      if (a > peak) peak = a
      let y = v * gain
      for (let k = 0; k < stages.length; k++) {
        const s = stages[k], z = st[k], out = s.b0 * y + z[0]
        z[0] = s.b1 * y - s.a1 * out + z[1]
        z[1] = s.b2 * y - s.a2 * out
        y = out
      }
      sumA += y * y; acc += y * y
      if ((i + 1) % hop === 0) { parts.push(acc); acc = 0 }
    }
    const n = Math.max(1, x.length)
    rms = Math.max(rms, Math.sqrt(sum / n))
    rmsA = Math.max(rmsA, Math.sqrt(sumA / n))
    for (let i = 3; i < parts.length; i++) maxA = Math.max(maxA, Math.sqrt((parts[i] + parts[i - 1] + parts[i - 2] + parts[i - 3]) / (4 * hop)))
    for (let i = 0; i < Math.min(4, x.length); i++) edge = Math.max(edge, Math.abs(x[i]), Math.abs(x[x.length - 1 - i]))
  }
  return { rmsDbfs: db(rms), peakDbfs: db(peak), rmsDbfsA: db(rmsA), maxDbfsA: db(Math.max(maxA, rmsA)), edgeDb: peak > 0 ? db(edge / peak) : FLOOR_DB }
}

/** A sound whose first or last samples are above this (re its peak) starts or ends with a click. */
export const EDGE_WARN_DB = -30
