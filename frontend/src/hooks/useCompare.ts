import { useMemo } from 'react'
import { useStore } from '../store/useStore'
import { analysisFiles } from '../utils/fileRoles'
import { assignColors, FILE_COLORS, FILE_DASH, letterOf } from '../utils/compare'
import type { FileDash } from '../utils/compare'
import type { Section } from '../types'
import { AUDIO_EXT_RE } from '../utils/audioFormats'
import { useTheme } from '../store/usePrefs'
import { themeColor } from '../utils/chartTheme'

/** A file taking part in the comparison: A is the selected file, B, C ... the files compared with it. */
export interface CmpFile {
  id: string
  name: string              // as uploaded
  short: string             // without the .wav
  letter: string            // A, B, C ...
  index: number             // 0 for A
  color: string             // the file's colour in every view (see plot/common.ts), already in the theme drawn (#56)
  dash: FileDash
  section: Section | null   // each file uses its own section
}

export interface CompareSet {
  list: CmpFile[]           // A first
  ref: CmpFile | null
  multi: boolean            // more than one file: the views overlay them
  ids: string[]
  byId: Record<string, CmpFile>
}

/** The files to draw, with their letters, colours and sections. With nothing to compare, `list` has the selected file only. */
export function useCompare(): CompareSet {
  const files = useStore((s) => s.files)
  const selectedId = useStore((s) => s.selectedId)
  const compareIds = useStore((s) => s.compareIds)
  const sections = useStore((s) => s.sections)
  const theme = useTheme()
  return useMemo(() => {
    const analysis = analysisFiles(files)
    const ids = selectedId ? [selectedId, ...compareIds.filter((c) => c !== selectedId && analysis.some((f) => f.audio_id === c))] : []
    const slots = assignColors(analysis.map((f) => f.audio_id), ids)
    const list: CmpFile[] = ids.flatMap((id, index) => {
      const f = files.find((x) => x.audio_id === id)
      if (!f) return []
      const slot = slots[id] ?? 0
      return [{ id, name: f.name, short: f.name.replace(AUDIO_EXT_RE, ''), letter: letterOf(index), index, color: themeColor(FILE_COLORS[slot], theme), dash: FILE_DASH[slot], section: sections[id] ?? null }]
    })
    return { list, ref: list[0] ?? null, multi: list.length > 1, ids: list.map((f) => f.id), byId: Object.fromEntries(list.map((f) => [f.id, f])) }
  }, [files, selectedId, compareIds, sections, theme])
}
