/**
 * Multichannel recording (#148), the pure parts: joining the worklet's blocks, the WAV file, the average of takes and
 * the calibration of each channel.
 *
 * A file in PySQA has one calibration (the pressure that full scale stands for). A recording whose channels have
 * different microphones gets one by scaling each calibrated channel to the largest full scale among them:
 * channel k is multiplied by c_k / C, with C = max c_k, and the file says C. Nothing clips (every gain is <= 1),
 * and every calibrated channel reads in pascals. A channel without calibration (a tachometer, say) is kept as it is.
 */

export const MAX_REC_CHANNELS = 8

/** How the input is taken: the first channel, the stereo pair mixed to one, or every channel apart. */
export type ChannelMode = 'mono' | 'mix' | 'multi'

/** Channels the worklet keeps for a mode (`n`: channels asked for in 'multi'). */
export const workletChannels = (mode: ChannelMode, n: number) =>
  mode === 'multi' ? Math.max(2, Math.min(MAX_REC_CHANNELS, Math.floor(n) || 2)) : 1

/** Join the blocks of each channel: chunks[i][k] is block i of channel k. */
export function joinChunks(chunks: Float32Array[][]): Float32Array[] {
  if (!chunks.length) return []
  const nch = chunks[0].length
  const out: Float32Array[] = []
  for (let k = 0; k < nch; k++) {
    const len = chunks.reduce((s, c) => s + (c[k]?.length ?? 0), 0)
    const a = new Float32Array(len)
    let o = 0
    for (const c of chunks) if (c[k]) { a.set(c[k], o); o += c[k].length }
    out.push(a)
  }
  return out
}

/** A WAV file of the channels (interleaved): 16-bit integer or 32-bit float. Channels are cut to the shortest. */
export function encodeWav(chans: Float32Array[], sr: number, bits: 16 | 32): ArrayBuffer {
  const nch = chans.length
  const len = nch ? Math.min(...chans.map((c) => c.length)) : 0
  const bps = bits / 8
  const dataLen = len * nch * bps
  const buf = new ArrayBuffer(44 + dataLen)
  const v = new DataView(buf)
  const str = (off: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); v.setUint32(4, 36 + dataLen, true); str(8, 'WAVE'); str(12, 'fmt ')
  v.setUint32(16, 16, true); v.setUint16(20, bits === 32 ? 3 : 1, true); v.setUint16(22, nch, true)
  v.setUint32(24, sr, true); v.setUint32(28, sr * nch * bps, true); v.setUint16(32, nch * bps, true); v.setUint16(34, bits, true)
  str(36, 'data'); v.setUint32(40, dataLen, true)
  let off = 44
  for (let i = 0; i < len; i++) {
    for (let k = 0; k < nch; k++) {
      const x = chans[k][i]
      if (bits === 32) v.setFloat32(off, x, true)
      else { const s = Math.max(-1, Math.min(1, x)); v.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true) }
      off += bps
    }
  }
  return buf
}

/** The sample-by-sample mean of several takes, channel by channel, over the shortest take. */
export function averageTakes(takes: Float32Array[][]): Float32Array[] {
  if (!takes.length) return []
  const nch = Math.min(...takes.map((t) => t.length))
  const len = Math.min(...takes.flatMap((t) => t.slice(0, nch).map((c) => c.length)))
  const out: Float32Array[] = []
  for (let k = 0; k < nch; k++) {
    const a = new Float32Array(len)
    for (const t of takes) for (let i = 0; i < len; i++) a[i] += t[k][i] / takes.length
    out.push(a)
  }
  return out
}

/**
 * One calibration for the file. `cals[k]` is the pressure (Pa) full scale stands for on channel k, or null.
 * Returns the scaled channels, the file's calibration (null when no channel is calibrated) and each gain.
 */
export function bakeCalibration(chans: Float32Array[], cals: (number | null | undefined)[]):
  { chans: Float32Array[]; calibrationPa: number | null; gains: number[] } {
  const known = chans.map((_, k) => cals[k]).filter((c): c is number => typeof c === 'number' && c > 0 && Number.isFinite(c))
  if (!known.length) return { chans, calibrationPa: null, gains: chans.map(() => 1) }
  const C = Math.max(...known)
  const gains = chans.map((_, k) => { const c = cals[k]; return typeof c === 'number' && c > 0 && Number.isFinite(c) ? c / C : 1 })
  const out = chans.map((ch, k) => {
    if (gains[k] === 1) return ch
    const a = new Float32Array(ch.length)
    for (let i = 0; i < ch.length; i++) a[i] = ch[i] * gains[k]
    return a
  })
  return { chans: out, calibrationPa: C, gains }
}

/** Channels of the recording that have no calibration while others have one (they keep the digital scale). */
export function uncalibratedChannels(n: number, cals: (number | null | undefined)[]): number[] {
  const has = (k: number) => typeof cals[k] === 'number' && (cals[k] as number) > 0
  if (![...Array(n).keys()].some(has)) return []
  return [...Array(n).keys()].filter((k) => !has(k))
}

/** The key a channel's calibration is kept under: channel 1 uses the microphone's own keys (as before #148). */
export const channelKeys = (keys: string[], ch: number) => (ch === 0 ? keys : keys.map((k) => `${k}#ch${ch + 1}`))
