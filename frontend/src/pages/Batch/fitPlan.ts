import { checkFit, estimateSeconds, type FitCheck, type LimitsTable } from '../../utils/fits'
import { firstThatFits, workSeconds } from '../../hooks/useFits'
import type { AudioFile, MetricKey, Section } from '../../types'

/** A file against the metrics about to be calculated: which cells the server would refuse as they are, and how much of the file every metric accepts. */
export interface PlanFile {
  file: AudioFile
  section: Section | null                  // the section chosen in Post-Processing (null: the whole file)
  workS: number
  cells: Record<string, FitCheck>
  bad: string[]                            // metrics that do not fit
  fitsAllS: number | null                  // the longest stretch that fits for every metric of the batch (null: nothing limits this file)
}

export function buildPlan(table: LimitsTable | null | undefined, files: AudioFile[], metrics: MetricKey[], sectionOf: (f: AudioFile) => Section | null, precision: string): PlanFile[] {
  return files.map(file => {
    const section = sectionOf(file)
    const workS = workSeconds(file, section)
    const cells: Record<string, FitCheck> = {}
    const bad: string[] = []
    let fitsAllS: number | null = null
    for (const m of metrics) {
      const c = checkFit(table ?? null, m, workS, file.sample_rate, precision)
      cells[m] = c
      if (c.limited && !c.fits) bad.push(m)
      if (c.fitsS != null) fitsAllS = fitsAllS == null ? c.fitsS : Math.min(fitsAllS, c.fitsS)
    }
    return { file, section, workS, cells, bad, fitsAllS }
  })
}

/** The section a file is computed on when "shorten what does not fit" is on: the first stretch (from the start of its section) that fits every metric; undefined when nothing usable fits. */
export function shortenedSection(p: PlanFile): Section | null | undefined {
  if (!p.bad.length || p.fitsAllS == null) return p.section
  return firstThatFits({ fitsS: p.fitsAllS, duration: p.file.duration_s, section: p.section })
}

/** Expected seconds of the whole batch (the cells that would be refused are left out; `shorten` counts the files on their shortened section). */
export function batchEstimate(table: LimitsTable | null | undefined, plan: PlanFile[], metrics: MetricKey[], precision: string, shorten: boolean): { s: number; known: boolean } {
  let s = 0, known = true
  for (const p of plan) {
    let sec = p.section
    if (shorten && p.bad.length) { const x = shortenedSection(p); if (x !== undefined) sec = x }
    const workS = workSeconds(p.file, sec)
    for (const m of metrics) {
      if (p.bad.includes(m) && !(shorten && shortenedSection(p) !== undefined)) continue         // refused: no time spent
      const e = estimateSeconds(table ?? null, m, workS, p.file.sample_rate, precision)
      if (e) s += e.s
      else known = known && !table?.metrics[m === 'tonality_ecma' && precision === 'fast' ? 'tonality_ecma_fast' : m]?.time   // a modelled metric with no estimate is unknown; a quick one costs nothing worth saying
    }
  }
  return { s, known }
}
