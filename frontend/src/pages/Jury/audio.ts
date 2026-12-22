/**
 * Audio of the listening test, all in the browser: reading the stimuli (bytes → base64 for the test file), measuring their
 * level, playing them at unity gain (no normalisation: the level of each file is what the listener hears, so the
 * researcher's calibration holds) and the headphone screening of Woods et al. (2017).
 */
import type { Stimulus } from './model'
import { headerInfo } from './fileHeader'

export function bytesToBase64(bytes: Uint8Array): string {
  let s = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) s += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  return btoa(s)
}

export function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

let ctx: AudioContext | null = null
/** One context for the page; created on a user gesture (the browser refuses to play before one). */
export function audioContext(): AudioContext {
  if (!ctx || ctx.state === 'closed') ctx = new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -Infinity)

/**
 * Decodes a file and measures it: RMS and peak of the loudest channel, dB re full scale. The rate and channels are the
 * file's (its header); the decoded buffer has the rate of the AudioContext, which resamples.
 */
export async function describeAudio(bytes: Uint8Array): Promise<Pick<Stimulus, 'durationS' | 'sampleRate' | 'channels' | 'rmsDbfs' | 'peakDbfs'>> {
  const header = headerInfo(bytes)
  const buf = await audioContext().decodeAudioData(bytes.slice().buffer)
  let rms = 0, peak = 0
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const x = buf.getChannelData(c)
    let sum = 0
    for (let i = 0; i < x.length; i++) { sum += x[i] * x[i]; const a = Math.abs(x[i]); if (a > peak) peak = a }
    rms = Math.max(rms, Math.sqrt(sum / Math.max(1, x.length)))
  }
  return { durationS: buf.duration, sampleRate: header?.sampleRate ?? buf.sampleRate, channels: header?.channels ?? buf.numberOfChannels, rmsDbfs: db(rms), peakDbfs: db(peak) }
}

/** Every stimulus decoded once, before the first trial. */
export async function decodeStimuli(stimuli: Stimulus[]): Promise<AudioBuffer[]> {
  const c = audioContext()
  return Promise.all(stimuli.map((s) => c.decodeAudioData(base64ToBytes(s.data).buffer as ArrayBuffer)))
}

/** Plays one buffer at a time; starting another stops the one playing. `onEnd` runs only when a sound plays to its end. */
export class Player {
  private src: AudioBufferSourceNode | null = null
  play(buf: AudioBuffer, onEnd?: () => void): void {
    this.stop()
    const c = audioContext()
    const src = c.createBufferSource()
    src.buffer = buf
    src.connect(c.destination)
    src.onended = () => { if (this.src === src) { this.src = null; onEnd?.() } }
    this.src = src
    src.start()
  }
  stop(): void {
    const s = this.src
    this.src = null
    if (s) { try { s.stop() } catch { /* already stopped */ } }
  }
}

/** A sine of `seconds` at `dbfs` (peak re full scale), 20 ms ramps, mono or stereo with the right channel inverted. */
export function tone(freq: number, seconds: number, dbfs: number, antiphase = false): AudioBuffer {
  const c = audioContext()
  const n = Math.round(seconds * c.sampleRate)
  const buf = c.createBuffer(2, n, c.sampleRate)
  const L = buf.getChannelData(0), R = buf.getChannelData(1)
  const amp = 10 ** (dbfs / 20), ramp = Math.round(0.02 * c.sampleRate)
  for (let i = 0; i < n; i++) {
    const g = Math.min(1, i / ramp, (n - 1 - i) / ramp)
    const v = amp * g * Math.sin((2 * Math.PI * freq * i) / c.sampleRate)
    L[i] = v; R[i] = antiphase ? -v : v
  }
  return buf
}

/**
 * Headphone screening (Woods et al. 2017, Attention, Perception & Psychophysics 79): three 200 Hz tones, one 6 dB softer,
 * one with the channels in antiphase. Over headphones the soft one is the softest; over loudspeakers the antiphase one
 * cancels in the air and sounds softest. Six trials; five right pass.
 */
export const HEADPHONE_TRIALS = 6
export const HEADPHONE_PASS = 5
export interface HeadphoneTrial { order: ('normal' | 'soft' | 'antiphase')[]; answer: number }

export function headphoneTrials(rand: () => number): HeadphoneTrial[] {
  return Array.from({ length: HEADPHONE_TRIALS }, () => {
    const order: HeadphoneTrial['order'] = ['normal', 'soft', 'antiphase']
    for (let i = 2; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]] }
    return { order, answer: order.indexOf('soft') }
  })
}

/** The three tones of one screening trial in sequence (1 s each, 0.5 s apart), as one buffer. */
export function headphoneSequence(trial: HeadphoneTrial, dbfs: number): AudioBuffer {
  const c = audioContext()
  const parts = trial.order.map((k) => tone(200, 1, k === 'soft' ? dbfs - 6 : dbfs, k === 'antiphase'))
  const gap = Math.round(0.5 * c.sampleRate)
  const n = parts.reduce((s, p) => s + p.length, 0) + gap * (parts.length - 1)
  const out = c.createBuffer(2, n, c.sampleRate)
  let pos = 0
  parts.forEach((p) => {
    for (let ch = 0; ch < 2; ch++) out.getChannelData(ch).set(p.getChannelData(ch), pos)
    pos += p.length + gap
  })
  return out
}
