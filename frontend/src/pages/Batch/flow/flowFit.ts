import { checkFit, sectionLength, type LimitsTable } from '../../../utils/fits'
import type { FlowJob } from '../../../utils/batchFlow'

/** Long files in the flow (#183): which metric cells this server would refuse as they are, and the first stretch of each
 *  file that every such cell accepts. Pure: the limits table comes from /api/limits/table (`useLimits`). */

export interface FlowFitFile { audio_id: string; duration_s: number; sample_rate: number }
export interface FlowFitCell { audio_id: string; jobId: string; metric: string; workS: number; fitsS: number | null; trimS: number }

/** Seconds a job's chain cuts off (its trim blocks): the metric sees the section minus this. */
export const trimSeconds = (job: FlowJob): number =>
  job.steps.filter(s => s.type === 'trim').reduce((a, s) => a + (Number(s.params.start_s) || 0) + (Number(s.params.end_cut_s) || 0), 0)

/** The metric cells (file × metric job) that would not fit. Spectra, octaves, envelopes and order maps are not in the table. */
export function flowMisfits(table: LimitsTable | null | undefined, files: FlowFitFile[], jobs: FlowJob[],
  sectionOf: (audioId: string) => [number, number] | null, precision: string): FlowFitCell[] {
  const out: FlowFitCell[] = []
  for (const f of files) {
    const sec = sectionOf(f.audio_id)
    const span = sec ? sec[1] - sec[0] : f.duration_s
    for (const j of jobs) {
      if (j.analysis.type !== 'metric') continue
      const metric = String(j.analysis.params.key)
      const trimS = trimSeconds(j)
      const workS = Math.max(0, span - trimS)
      const c = checkFit(table ?? null, metric, workS, f.sample_rate, precision)
      if (c.limited && !c.fits) out.push({ audio_id: f.audio_id, jobId: j.id, metric, workS, fitsS: c.fitsS, trimS })
    }
  }
  return out
}

/** The section a refused cell is computed on with "first stretch that fits" on: from the start of the file's section, as long as
 *  fits plus what the chain trims; undefined when nothing usable fits (the cell is then left out with the reason). */
export function fittedSection(cell: FlowFitCell, file: FlowFitFile, section: [number, number] | null): [number, number] | undefined {
  const len = cell.fitsS == null ? null : sectionLength(cell.fitsS)
  if (len == null) return undefined
  const start = section ? section[0] : 0
  const end = Math.min(start + len + cell.trimS, section ? section[1] : file.duration_s)
  return end - start > cell.trimS + 0.5 ? [Math.round(start * 1000) / 1000, Math.round(end * 1000) / 1000] : undefined
}
