/**
 * Opening the microphone on every browser, the iPhone's included (issue #104). Pure decisions, tested by
 * dev-tests/test_mic.js; RecordingPage applies them.
 *
 * On an iPhone or iPad every browser (Chrome, Firefox, Edge too) runs on WebKit, Safari's engine, with its rules:
 * - audio may only start inside the tap itself: the AudioContext is created and resumed before anything is awaited
 *   (waiting for the microphone permission first leaves it suspended, and nothing is ever captured);
 * - the context runs at the rate of the audio hardware (48 kHz on the built-in microphone, 16 or 24 kHz with some
 *   Bluetooth headsets): asking for another rate can give silence, so it is left to the device there.
 */

export interface Platform { userAgent: string; platform?: string; maxTouchPoints?: number }

/** iPhone, iPad or iPod (an iPad on iPadOS says "MacIntel" but has a touch screen): WebKit whatever the browser's name. */
export function isAppleMobile(p: Platform): boolean {
  if (/iP(hone|ad|od)/.test(p.userAgent)) return true
  return p.platform === 'MacIntel' && (p.maxTouchPoints ?? 0) > 1
}

/** The options of the AudioContext: the chosen rate, except on Apple mobile devices, where the hardware decides. */
export function contextOptions(appleMobile: boolean, sampleRate: number): AudioContextOptions | undefined {
  return appleMobile ? undefined : { sampleRate }
}

/** The text key for a failure to open the microphone (the name of the DOMException), with the iPhone's own hint. */
export function micErrorKey(name: string | undefined, appleMobile: boolean): string {
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return appleMobile ? 'rec.mic.blockedIos' : 'rec.toast.micBlocked'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'rec.mic.notFound'
    case 'NotReadableError':
    case 'AbortError':
      return 'rec.mic.busy'
    default:
      return 'rec.toast.openFail'
  }
}

/** True when the page can ask for the microphone at all (a secure page and a browser that offers it). */
export function canAskMic(md: { getUserMedia?: unknown } | undefined, secure: boolean): boolean {
  return secure && !!md && typeof md.getUserMedia === 'function'
}
