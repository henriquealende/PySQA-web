import type { BatchRow } from '../../../types'
import type { Column } from '../useBatchTable'
import { AUDIO_EXT_RE } from '../../../utils/audioFormats'

export const C_FAIL = '#f87171'      // red of the failed cells of the table
export const C_MISS = '#64748b'      // grey: no value or no limit to judge by

export interface ChartProps {
  rows: BatchRow[]                   // in the order of the table
  columns: Column[]
  judged: (r: BatchRow) => { row: BatchRow; blocked: Record<string, string> }   // what may be compared with a limit (#409)
}

/** The name of a file as the charts show it. */
export const fileName = (r: BatchRow) => r.name.replace(AUDIO_EXT_RE, '')

/** "Loudness ZWK (sone)" */
export const axisTitle = (c: Column) => (c.unit ? `${c.label} (${c.unit})` : c.label)

export const valueOf = (r: BatchRow, key: string): number | null => (typeof r[key] === 'number' && Number.isFinite(r[key]) ? r[key] : null)

/** Columns with at least two files that have a value: the ones a chart can use. */
export const usableColumns = (rows: BatchRow[], columns: Column[]) => columns.filter(c => rows.filter(r => valueOf(r, c.key) != null).length >= 2)

export function ColumnSelect({ label, value, columns, onChange }: { label: string; value: string; columns: Column[]; onChange: (k: string) => void }) {
  return (
    <label className="flex items-center gap-1.5 text-[11px] text-muted">
      <span className="eyebrow">{label}</span>
      <select value={value} onChange={e => onChange(e.target.value)} aria-label={label}
        className="bg-field border border-border rounded px-1.5 py-1 text-xs text-fg max-w-[14rem]">
        {columns.map(c => <option key={c.key} value={c.key}>{c.label}{c.unit ? ` (${c.unit})` : ''}</option>)}
      </select>
    </label>
  )
}

/** A number with 4 significant figures, without trailing noise. */
export const sig = (v: number, n = 4) => String(Number(v.toPrecision(n)))
