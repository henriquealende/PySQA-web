import { apiFetch, errorText } from './http'
import type { ExportMeta } from './provenance'
import { withSensors } from './sensorMeta'

const BASE = '/api/export'

export function getWavUrl(sessionId: string, audioId: string): string {
  return `${BASE}/wav/${sessionId}/${audioId}`
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = fileName; a.click()
  URL.revokeObjectURL(url)
}

/** File-name friendly version of a label: "1/3-octave bands" → "1-3-octave-bands". */
export function slug(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'export'
}

export async function exportXlsx(
  sessionId: string, audioIds: string[], plotData: any[], fileName = 'pysqa_export.xlsx', meta?: ExportMeta,
): Promise<void> {
  const res = await apiFetch(sessionId, `${BASE}/xlsx`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session_id: sessionId, audio_ids: audioIds, plot_data: plotData, ...(meta ? { meta: withSensors(audioIds, meta) } : {}) }),   // meta: adds the Metadata sheet
  })
  if (!res.ok) throw new Error(await errorText(res))
  downloadBlob(await res.blob(), fileName)
}

// ── CSV is made in the browser: no upload, no size limit ──────────────────────

type Cell = number | string | null | undefined

const quote = (v: Cell): string => {
  const s = v == null ? '' : String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** `headerLines` are written first, as they are (comment lines starting with `#`: the provenance of the numbers). */
export function csvFromColumns(columns: Record<string, Cell[]>, headerLines: string[] = []): string {
  const names = Object.keys(columns)
  const rows = Math.max(0, ...names.map((n) => columns[n].length))
  const out = [...headerLines, names.map(quote).join(',')]
  for (let i = 0; i < rows; i++) out.push(names.map((n) => quote(columns[n][i])).join(','))
  return out.join('\r\n')
}

export function downloadCsv(columns: Record<string, Cell[]>, fileName: string, headerLines: string[] = []): void {
  // The byte order mark makes Excel read accents and symbols (µ, °) correctly
  downloadBlob(new Blob(['﻿', csvFromColumns(columns, headerLines)], { type: 'text/csv;charset=utf-8' }), fileName)
}
