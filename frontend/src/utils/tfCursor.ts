// Time-frequency cursors of the spectrogram (#55): pure helpers, tested by dev-tests/test_tf_cursor.js.
// A grid is what /spectrogram returns: t (s, absolute in the file), f (Hz) and z[fi][ti] (dB).

export interface TfGrid { t: number[]; f: number[]; z: (number | null)[][] }
export interface TfPoint { t: number; f: number }
export interface TfRead { t: number; f: number; level: number | null; ti: number; fi: number }
export type Cursors = [TfPoint | null, TfPoint | null]

/** Index of the value of `axis` (ascending) nearest to v, or -1 when v lies more than half a step outside the axis. */
export function nearestIndex(axis: number[], v: number, log = false): number {
  const n = axis.length
  if (!n || !Number.isFinite(v)) return -1
  const tr = (x: number) => (log ? Math.log(Math.max(x, 1e-12)) : x)
  const x = tr(v)
  const first = tr(axis[0]), last = tr(axis[n - 1])
  const lo = n > 1 ? (tr(axis[1]) - first) / 2 : 0.5
  const hi = n > 1 ? (last - tr(axis[n - 2])) / 2 : 0.5
  if (x < first - lo || x > last + hi) return -1
  let a = 0, b = n - 1
  while (b - a > 1) { const m = (a + b) >> 1; if (tr(axis[m]) <= x) a = m; else b = m }
  return Math.abs(tr(axis[a]) - x) <= Math.abs(tr(axis[b]) - x) ? a : b
}

/** The cell of the grid under a point: its time, frequency and level (null outside the grid). Log frequency axes snap in log. */
export function readAt(g: TfGrid | null | undefined, p: TfPoint | null, logF = false): TfRead | null {
  if (!g || !p) return null
  const ti = nearestIndex(g.t, p.t), fi = nearestIndex(g.f, p.f, logF)
  if (ti < 0 || fi < 0) return null
  const v = g.z[fi]?.[ti]
  return { t: g.t[ti], f: g.f[fi], level: v == null || !Number.isFinite(v) ? null : v, ti, fi }
}

export interface TfDelta { dt: number; df: number; octaves: number | null; dL: number | null }

/** Cursor 2 minus cursor 1: time (s), frequency (Hz), interval in octaves and level (dB). */
export function delta(a: TfRead | null, b: TfRead | null): TfDelta | null {
  if (!a || !b) return null
  return {
    dt: b.t - a.t,
    df: b.f - a.f,
    octaves: a.f > 0 && b.f > 0 ? Math.log2(b.f / a.f) : null,
    dL: a.level == null || b.level == null ? null : b.level - a.level,
  }
}

/** A click places the active cursor; the next click goes to the other one. */
export function place(cursors: Cursors, active: 0 | 1, p: TfPoint): { cursors: Cursors; active: 0 | 1 } {
  const next: Cursors = [cursors[0], cursors[1]]
  next[active] = p
  return { cursors: next, active: active === 0 ? 1 : 0 }
}
