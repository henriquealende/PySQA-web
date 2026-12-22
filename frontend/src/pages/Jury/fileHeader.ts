/**
 * Sampling rate and channels written in an audio file's header (WAV / RF64, FLAC, AIFF / AIFC), pure. The browser's
 * decodeAudioData resamples every file to the rate of its AudioContext, so the rate it reports is the playback rate,
 * not the file's: the test records this one (tested by dev-tests/test_jury.js).
 */
export interface HeaderInfo { sampleRate: number; channels: number }

const ascii = (b: Uint8Array, at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n))

/** IEEE 754 80-bit extended (big-endian), as AIFF writes its rate. */
function extended80(b: Uint8Array, at: number): number {
  const exp = ((b[at] & 0x7f) << 8) | b[at + 1]
  let mant = 0
  for (let k = 0; k < 8; k++) mant = mant * 256 + b[at + 2 + k]
  if (exp === 0 && mant === 0) return 0
  return (b[at] & 0x80 ? -1 : 1) * mant * 2 ** (exp - 16383 - 63)
}

export function headerInfo(bytes: Uint8Array): HeaderInfo | null {
  const b = bytes
  if (b.length < 12) return null
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const head = ascii(b, 0)
  if ((head === 'RIFF' || head === 'RF64') && ascii(b, 8) === 'WAVE') {
    for (let at = 12; at + 8 <= b.length;) {
      const size = dv.getUint32(at + 4, true)
      if (ascii(b, at) === 'fmt ' && at + 16 <= b.length) {
        const channels = dv.getUint16(at + 10, true), sampleRate = dv.getUint32(at + 12, true)
        return sampleRate > 0 && channels > 0 ? { sampleRate, channels } : null
      }
      at += 8 + size + (size & 1)
    }
    return null
  }
  if (head === 'fLaC' && b.length >= 8 + 34 && (b[4] & 0x7f) === 0) {
    const s = 8
    const sampleRate = (b[s + 10] << 12) | (b[s + 11] << 4) | (b[s + 12] >> 4)
    const channels = ((b[s + 12] >> 1) & 0x07) + 1
    return sampleRate > 0 ? { sampleRate, channels } : null
  }
  if (head === 'FORM' && (ascii(b, 8) === 'AIFF' || ascii(b, 8) === 'AIFC')) {
    for (let at = 12; at + 8 <= b.length;) {
      const size = dv.getUint32(at + 4, false)
      if (ascii(b, at) === 'COMM' && at + 26 <= b.length) {
        const channels = dv.getInt16(at + 8, false), sampleRate = Math.round(extended80(b, at + 16))
        return sampleRate > 0 && channels > 0 ? { sampleRate, channels } : null
      }
      at += 8 + size + (size & 1)
    }
  }
  return null
}
