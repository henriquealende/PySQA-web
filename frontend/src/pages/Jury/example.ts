/**
 * The ready example of the listening test (#404): a paired comparison of four of the site's synthetic sounds
 * (`backend/utils/example_sounds.py`), about equally loud to the ear's first guess and different in kind, so there is
 * something to judge. Pure: the page fetches the files, raises them (below) and measures them like any other sound
 * (dev-tests/test_jury.js).
 */
import { newId, type JuryTest, type Stimulus } from './model'

/** Pink noise, noise around 4 kHz, a tone modulated at 70 Hz and a whistle in noise. */
export const EXAMPLE_SOUNDS = ['loudness_mid', 'sharpness_high', 'roughness_high', 'tonality_high']
  .map((id) => ({ id, fileName: `pysqa_ex_${id}.wav` }))

/**
 * The site serves these sounds with 10 Pa as full scale (about -54 dBFS for 60 dB SPL), far too quiet to play on a computer
 * as it is. The test claims no calibration, so the four are raised by the same amount, which keeps their levels to each other.
 */
export const EXAMPLE_GAIN_DB = 26

/** A 32-bit float WAV with every sample multiplied by the gain; anything else is returned unchanged. */
export function amplifyFloatWav(bytes: Uint8Array, gainDb: number): Uint8Array {
  const out = bytes.slice()
  const view = new DataView(out.buffer)
  const tag = (at: number) => String.fromCharCode(...out.subarray(at, at + 4))
  if (out.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return out
  const gain = 10 ** (gainDb / 20)
  let float32 = false
  for (let at = 12; at + 8 <= out.length;) {
    const size = view.getUint32(at + 4, true), body = at + 8
    if (tag(at) === 'fmt ') float32 = view.getUint16(body, true) === 3 && view.getUint16(body + 14, true) === 32
    if (tag(at) === 'data' && float32) {
      for (let i = body; i + 4 <= Math.min(out.length, body + size); i += 4) view.setFloat32(i, view.getFloat32(i, true) * gain, true)
    }
    at = body + size + (size % 2)
  }
  return out
}

export interface ExampleTexts { title: string; question: string; consent: string }

/** `base`: a blank test in the interface language. No calibration is claimed: nobody measured this computer. */
export function exampleTest(base: JuryTest, texts: ExampleTexts, stimuli: Stimulus[]): JuryTest {
  return {
    ...base, ...texts, id: newId('example'), method: 'paired', bothOrders: false, presentations: 1, training: 1, familiarize: true,
    pauseEvery: 0, askAge: false, askHearing: false, headphoneCheck: false, fsDbSpl: null, headphone: '', researcherPin: '', stimuli,
  }
}

/** Whether a saved test is still the example as made (an edited one is left alone and a new one is built). */
export function isExample(test: JuryTest, texts: ExampleTexts): boolean {
  return test.method === 'paired' && test.title === texts.title && test.question === texts.question && test.consent === texts.consent
    && Array.isArray(test.stimuli) && test.stimuli.length === EXAMPLE_SOUNDS.length
    && test.stimuli.every((s, i) => s?.name === EXAMPLE_SOUNDS[i].fileName)
}
