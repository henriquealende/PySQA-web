import { useStore } from '../store/useStore'
import { toSection } from '../components/SectionBar'
import { checkFit, sectionLength, type FitCheck, type LimitsTable } from '../utils/fits'
import type { AudioFile, Section } from '../types'
import { AUDIO_EXT_RE } from '../utils/audioFormats'

/** A file (or its section) that is longer than the metric accepts on this server. */
export interface FitItem {
  id: string
  name: string                 // for the list
  letter?: string              // A, B, C ... when files are compared
  workS: number                // seconds that would be calculated (the section, or the whole file)
  fitsS: number                // the longest that fits at this file's sample rate
  bound: 'time' | 'memory' | null
  duration: number
  section: Section | null
}

export const workSeconds = (f: AudioFile, section: Section | null | undefined) => (section ? section[1] - section[0] : f.duration_s)

/** The files among `entries` for which `metric` does not fit, in the same order. Empty when the limits are off or the table has not arrived. */
export function misfits(table: LimitsTable | null | undefined, metric: string, precision: string,
                        entries: { file: AudioFile; section: Section | null; letter?: string; name?: string }[]): FitItem[] {
  if (!table || metric === 'none') return []
  const out: FitItem[] = []
  for (const e of entries) {
    const workS = workSeconds(e.file, e.section)
    const c: FitCheck = checkFit(table, metric, workS, e.file.sample_rate, precision)
    if (c.limited && !c.fits && c.fitsS != null) out.push({ id: e.file.audio_id, name: e.name ?? e.file.name.replace(AUDIO_EXT_RE, ''), letter: e.letter, workS, fitsS: c.fitsS, bound: c.bound, duration: e.file.duration_s, section: e.section })
  }
  return out
}

/** The section that starts where the current one does (or at 0) and is as long as fits, clipped to the file: null when nothing usable fits. */
export function firstThatFits(item: Pick<FitItem, 'fitsS' | 'duration' | 'section'>): Section | null | undefined {
  const x = sectionLength(item.fitsS)
  if (x == null) return undefined
  const start = item.section ? item.section[0] : 0
  return toSection(start, start + x, item.duration)
}

/** Select, for every file in `items`, the first stretch that fits (what the "Select the first X s" button does). */
export function selectFirstThatFits(items: FitItem[]) {
  const set = useStore.getState().setSection
  for (const it of items) {
    const sec = firstThatFits(it)
    if (sec !== undefined) set(it.id, sec)
  }
}
