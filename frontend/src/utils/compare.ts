/**
 * Comparison of several files: colours, the difference curves of the delta mode and the A/B/1-8 listening keys.
 * Pure functions (no React, no store), so that dev-tests/test_compare.js can run them under Node.
 *
 * Vocabulary: the selected file is the reference, **A**; the files ticked in "Compare" are B, C, D ... in the order they were ticked.
 * In every view the delta mode plots each file minus A ("Δ (X − A)").
 */

/** At most this many files at once, A included (the keys 1-8 of the A/B listening and the palette below stop here). */
export const MAX_COMPARED_FILES = 8

// ── Colours ─────────────────────────────────────────────────────────────────
/**
 * One colour per file, the same in every view, chosen for a dark background (#111c28) and for the common colour-vision deficiencies.
 * The first two slots are the app's teal and orange (a pair that stays apart for every common deficiency, and the colours of the single-file
 * views); the others were found by a search that maximises the smallest colour difference between any two of the eight, seen with normal vision and
 * with protanopia, deuteranopia and tritanopia, among colours that keep a contrast of 4.5:1 or more with the chart background. The slots 4-7 are also drawn dashed, so that two colours that look alike to
 * someone with a deficiency still differ by their line. dev-tests/test_compare.js checks the contrast against the background and that every
 * pair stays apart when simulated with protanopia, deuteranopia and tritanopia.
 */
export const FILE_COLORS = [
  '#50b89e', // 0 teal (the app's time-domain colour)
  '#ed693b', // 1 orange (the app's frequency-domain colour)
  '#d453d4', // 2 magenta
  '#f0e442', // 3 yellow (Okabe-Ito)
  '#a97ea9', // 4 dusty violet (dashed)
  '#8f9bff', // 5 periwinkle (dashed)
  '#d6dde6', // 6 light grey (dashed)
  '#a9ffa9', // 7 mint (dashed)
] as const
export const FILE_DASH = ['solid', 'solid', 'solid', 'solid', 'dash', 'dash', 'dash', 'dash'] as const
export type FileDash = typeof FILE_DASH[number]

export const CHART_BACKGROUND = '#111c28'

/**
 * Colour slot of each shown file. A file prefers the slot of its position in the file list (so a file keeps its colour whatever the
 * selection is); when two shown files would share a slot (a list longer than the palette) the later one takes the next free slot.
 */
export function assignColors(listOrder: string[], shown: string[], slots = FILE_COLORS.length): Record<string, number> {
  const out: Record<string, number> = {}
  const used = new Set<number>()
  const pos = (id: string) => { const i = listOrder.indexOf(id); return i < 0 ? 0 : i }
  const ordered = [...shown].sort((a, b) => pos(a) - pos(b))
  for (const id of ordered) {
    let s = pos(id) % slots
    for (let k = 0; k < slots && used.has(s); k++) s = (s + 1) % slots
    used.add(s)
    out[id] = s
  }
  return out
}

export const letterOf = (index: number): string => String.fromCharCode(65 + index)   // 0 → A, 1 → B ...

// ── Difference curves (delta mode) ──────────────────────────────────────────
/** Linear interpolation of (xs, ys) at xq; null outside the range of xs (no extrapolation) or where a neighbour is missing. xs must be increasing. */
export function resampleLinear(xs: number[], ys: (number | null)[], xq: number[]): (number | null)[] {
  const out: (number | null)[] = new Array(xq.length).fill(null)
  const n = Math.min(xs.length, ys.length)
  if (n === 0) return out
  let j = 0
  for (let i = 0; i < xq.length; i++) {
    const x = xq[i]
    if (!(x >= xs[0]) || !(x <= xs[n - 1])) continue
    while (j < n - 2 && xs[j + 1] < x) j++
    if (n === 1) { out[i] = ys[0]; continue }
    const x0 = xs[j], x1 = xs[j + 1], y0 = ys[j], y1 = ys[j + 1]
    if (y0 == null || y1 == null) continue
    out[i] = x1 === x0 ? y0 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
  }
  return out
}

/**
 * Other minus reference, on the reference's axis. `other` is resampled onto `refX` (the reference itself is used as it is), which is what lets
 * the time curves of two files of different length, or the specific loudness of two sample rates, be subtracted. Points outside the range
 * of `other` are null (a gap in the line).
 */
export function deltaOnAxis(refX: number[], refY: (number | null)[], otherX: number[], otherY: (number | null)[]): (number | null)[] {
  const o = resampleLinear(otherX, otherY, refX)
  return refX.map((_, i) => (o[i] == null || refY[i] == null ? null : (o[i] as number) - (refY[i] as number)))
}

/** Difference per band when the bands are named by their centre (1/3-octave): matched by centre frequency, so two files with different top bands still compare. */
export function deltaByCentre(refCentres: number[], refY: (number | null)[], otherCentres: number[], otherY: (number | null)[]): (number | null)[] {
  const m = new Map<number, number | null>()
  otherCentres.forEach((c, i) => m.set(c, otherY[i] ?? null))
  return refCentres.map((c, i) => {
    const o = m.get(c), r = refY[i]
    return o == null || r == null ? null : o - r
  })
}

/** Δ % of a value against the reference value (relative to the reference); undefined when it cannot be defined. */
export function deltaPercent(value: number | undefined, ref: number | undefined): number | undefined {
  return value === undefined || ref === undefined || !ref ? undefined : ((value - ref) / Math.abs(ref)) * 100
}

/**
 * The difference of a compared value X from the reference A, the same convention everywhere (result card with one file or several, Δ mode
 * of the charts): X − A, and its percentage relative to A. Either part is undefined when it cannot be defined (a missing value; A = 0 for the percentage).
 */
export function deltaFromReference(a: number | undefined, x: number | undefined): { delta: number | undefined; percent: number | undefined } {
  return { delta: a === undefined || x === undefined ? undefined : x - a, percent: deltaPercent(x, a) }
}

// ── A/B/1-8 listening ───────────────────────────────────────────────────────
/** What a key chooses among `count` files (A first): "a" the reference, "b" the first compared file, "1"-"8" the n-th file; null for other keys or out of range. */
export function listenIndexForKey(key: string, count: number): number | null {
  const k = key.toLowerCase()
  let i: number | null = null
  if (k === 'a') i = 0
  else if (k === 'b') i = 1
  else if (/^[1-8]$/.test(k)) i = Number(k) - 1
  return i !== null && i < count ? i : null
}

// ── Colour-vision simulation (used by the test only) ────────────────────────
const lin = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
export const hexToRgb = (hex: string): [number, number, number] => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]

/** WCAG relative luminance and contrast ratio. */
export function luminance(hex: string): number { const [r, g, b] = hexToRgb(hex).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
export function contrast(a: string, b: string): number { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

/** Machado et al. (2009), severity 1.0, applied to linear RGB. */
const CVD: Record<string, number[][]> = {
  protanopia:   [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  tritanopia:   [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
}
export const CVD_KINDS = Object.keys(CVD)
function toLab(rgbLin: number[]): [number, number, number] {
  const [r, g, b] = rgbLin.map(v => Math.min(1, Math.max(0, v)))
  const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116)
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))]
}
/** CIE76 colour difference between two colours as seen with the given deficiency ('none' = normal vision). */
export function colourDistance(a: string, b: string, kind: string = 'none'): number {
  const sim = (hex: string) => {
    const rgb = hexToRgb(hex).map(lin)
    const m = CVD[kind]
    return m ? m.map(row => row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2]) : rgb
  }
  const [l1, a1, b1] = toLab(sim(a)), [l2, a2, b2] = toLab(sim(b))
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2)
}
