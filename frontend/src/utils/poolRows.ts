// Rows of a heatmap for the height it is drawn at (#344). A spectrogram has a thousand frequency lines on a few hundred pixels: the browser
// drew one line in several, and a narrow tone could fall on a line left out. Lines that share a pixel become one row with their loudest value.

export interface Pooled { f: number[]; z: (number | null)[][]; from: number[] }      // from[i]: first line of row i (its last is from[i + 1] - 1)

/** `f` ascending; `range` = the frequencies on screen (Hz); lines outside it stay out, but for one on each side. */
export function poolRows(f: number[], z: (number | null)[][], pixels: number, log: boolean, range?: [number, number] | null): Pooled {
  const pos = (v: number) => (log ? Math.log(v) : v)
  let a = 0, b = f.length
  if (log) while (a < b && f[a] <= 0) a++                      // 0 Hz has no place on a log axis
  if (range) {
    while (a < b - 1 && f[a + 1] < range[0]) a++
    while (b > a + 1 && f[b - 2] > range[1]) b--
  }
  const out: Pooled = { f: [], z: [], from: [] }
  if (b <= a) return out
  const lo = pos(f[a]), scale = pixels / Math.max(pos(f[b - 1]) - lo, 1e-12)
  let i = a
  while (i < b) {
    const px = Math.floor((pos(f[i]) - lo) * scale)
    let j = i + 1
    while (j < b && Math.floor((pos(f[j]) - lo) * scale) === px) j++
    out.from.push(i)
    if (j === i + 1) { out.f.push(f[i]); out.z.push(z[i]) } else {
      out.f.push(log ? Math.sqrt(f[i] * f[j - 1]) : (f[i] + f[j - 1]) / 2)
      const row = z[i].slice()
      for (let k = i + 1; k < j; k++) { const zk = z[k]; for (let c = 0; c < row.length; c++) { const v = zk[c]; if (v != null && (row[c] == null || v > row[c]!)) row[c] = v } }
      out.z.push(row)
    }
    i = j
  }
  out.from.push(b)
  return out
}

/** The line that gave the colour of row `r` at column `c`: the loudest of the ones it stands for. */
export function lineOfRow(p: Pooled, z: (number | null)[][], r: number, c: number): number {
  let best = p.from[r]
  for (let k = best + 1; k < p.from[r + 1]; k++) if ((z[k][c] ?? -Infinity) > (z[best][c] ?? -Infinity)) best = k
  return best
}
