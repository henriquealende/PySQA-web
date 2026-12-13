/** Metrics against RPM (#45, stage 2): a metric's curve over time placed on the RPM axis of the order analysis. Pure. */

/** RPM at time t: linear between the points of the RPM curve, null outside it (no extrapolation). */
export function rpmAtTimes(t: number[], rpmT: number[], rpm: number[]): (number | null)[] {
  const out: (number | null)[] = []
  let j = 0
  for (const x of t) {
    if (!rpmT.length || x < rpmT[0] || x > rpmT[rpmT.length - 1]) { out.push(null); continue }
    while (j > 0 && rpmT[j] > x) j--
    while (j < rpmT.length - 2 && rpmT[j + 1] < x) j++
    const t0 = rpmT[j], t1 = rpmT[Math.min(j + 1, rpmT.length - 1)]
    const r0 = rpm[j], r1 = rpm[Math.min(j + 1, rpm.length - 1)]
    out.push(t1 > t0 ? r0 + (r1 - r0) * (x - t0) / (t1 - t0) : r0)
  }
  return out
}

/** A unit in decibels: its values are averaged as energies (10·lg of the mean of 10^(L/10)), not arithmetically. */
export const isDecibel = (unit?: string) => !!unit && /^\s*d\s*B/i.test(unit)

export interface MetricByRpm {
  rpm: number[]                 // the RPM axis (the centres of the order analysis steps)
  mean: (number | null)[]       // the metric in each step: arithmetic mean, energy mean for a unit in dB
  max: (number | null)[]        // the largest value in each step
  count: number[]               // how many samples of the curve fell in each step
}

/** The values of a metric's curve grouped by the RPM step of the time they were computed at (steps of width `step` centred on `axis`). */
export function metricByRpm(t: number[], values: (number | null)[], rpmT: number[], rpm: number[], axis: number[], step: number, unit?: string): MetricByRpm {
  const n = axis.length
  const sum = new Array<number>(n).fill(0)
  const count = new Array<number>(n).fill(0)
  const max: (number | null)[] = new Array(n).fill(null)
  const db = isDecibel(unit)
  const r = rpmAtTimes(t, rpmT, rpm)
  if (!n || !(step > 0)) return { rpm: axis, mean: [], max: [], count: [] }
  for (let i = 0; i < t.length; i++) {
    const v = values[i], ri = r[i]
    if (v == null || ri == null || !Number.isFinite(v)) continue
    const k = Math.round((ri - axis[0]) / step)
    if (k < 0 || k >= n) continue
    sum[k] += db ? Math.pow(10, v / 10) : v
    count[k]++
    if (max[k] == null || v > (max[k] as number)) max[k] = v
  }
  const mean = sum.map((s, k) => (count[k] ? (db ? 10 * Math.log10(s / count[k]) : s / count[k]) : null))
  return { rpm: axis, mean, max, count }
}
