/** The given ticks that stand at least a tenth of the axis apart (about the width of a label on a phone), the highest kept first. */
export function spacedTicks({ tickvals, ticktext, range }: { tickvals: number[]; ticktext?: string[]; range: number[] }) {
  const gap = Math.abs(range[1] - range[0]) / 10
  const keep: number[] = []
  for (let i = tickvals.length - 1; i >= 0; i--)
    if (!keep.length || Math.abs(tickvals[keep[0]] - tickvals[i]) >= gap) keep.unshift(i)
  return { tickvals: keep.map((i) => tickvals[i]), ...(ticktext ? { ticktext: keep.map((i) => ticktext[i]) } : {}) }
}
