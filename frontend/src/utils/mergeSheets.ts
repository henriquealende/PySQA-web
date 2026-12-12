import { AUDIO_EXT_RE } from './audioFormats'
export type Column = (number | string | null)[]
export interface Sheet { id: string; name: string; columns: Record<string, Column> }

const SUMMARY_ID = 'summary'

/**
 * The tables of several files of the same view in one table each: the first column of a sheet (frequency, time, band centre) is the axis and
 * every file adds its own columns, named after it. Files that do not share the axis (another sample rate or length) bring their axis column too,
 * so every column keeps meaning what it says. The one-row summary of a metric gets a row per file instead.
 */
export function mergeSheets(fileColumn: string, parts: { file: { letter: string; name: string }; sheets: Sheet[] }[]): Sheet[] {
  const first = parts[0]
  return first.sheets.map((sheet, si) => {
    const per = parts.map((p) => ({ file: p.file, sheet: p.sheets.find((x) => x.id === sheet.id) as Sheet })).filter((x) => x.sheet)
    if (sheet.id === SUMMARY_ID) {
      const names = Object.keys(sheet.columns)
      const columns: Record<string, Column> = { [fileColumn]: per.map((x) => `${x.file.letter} · ${x.file.name}`) }
      names.forEach((n) => { columns[n] = per.map((x) => x.sheet.columns[n]?.[0] ?? null) })
      return { ...sheet, columns }
    }
    const names = Object.keys(sheet.columns)
    const axisName = names[0]
    const axisA = sheet.columns[axisName]
    const same = (c: Column | undefined) => !!c && c.length === axisA.length && c.every((v, i) => v === axisA[i])
    const columns: Record<string, Column> = { [axisName]: axisA }
    per.forEach(({ file, sheet: sh }, i) => {
      const tag = `[${file.letter} ${file.name.replace(AUDIO_EXT_RE, '')}]`
      const axis = sh.columns[axisName]
      if (i > 0 && !same(axis)) columns[`${axisName} ${tag}`] = axis ?? []
      Object.keys(sh.columns).slice(1).forEach((n) => { columns[parts.length > 1 ? `${n} ${tag}` : n] = sh.columns[n] })
    })
    return { ...sheet, columns }
  })
}

