/**
 * Where a number comes from: the application and library versions (from /api/version, the single source is
 * backend/version.py) and the metadata block that every export carries. The server writes the part it knows
 * (versions, UTC date, file, sample rate, channels, calibration, standard behind a metric); the browser adds
 * what only it knows (section, field type, statistic, spectrum parameters ...).
 */
import { useEffect, useState } from 'react'
import { apiFetch } from './http'
import { withSensors } from './sensorMeta'

export interface VersionInfo { app: string; version: string; libraries: Record<string, string>; standards?: Record<string, string> }

let versionPromise: Promise<VersionInfo | null> | null = null

/** The versions the server runs (cached; null when the server cannot be reached). */
export function getVersionInfo(): Promise<VersionInfo | null> {
  if (!versionPromise) {
    versionPromise = fetch('/api/version', { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<VersionInfo>) : null))
      .catch(() => null)
    versionPromise.then((v) => { if (!v) versionPromise = null })      // try again next time
  }
  return versionPromise
}

/** The standard behind each metric key (same text as in the export metadata); empty until the server has answered. */
export function useMetricStandards(): Record<string, string> {
  const [standards, setStandards] = useState<Record<string, string>>({})
  useEffect(() => {
    let alive = true
    void getVersionInfo().then((v) => { if (alive && v?.standards) setStandards(v.standards) })
    return () => { alive = false }
  }, [])
  return standards
}

export type MetaRow = [string, string]

/** What the browser tells the server about an export. */
export interface ExportMeta {
  metric_key?: string
  metric_keys?: string[]        // Batch: several metrics
  view?: string                 // 'octave' adds the octave method
  extra?: MetaRow[]
  channels?: Record<string, number[]>   // audio_id → the channels (from 0) the numbers of the export come from; the server writes them for files with more than one channel
}

/** Rows [label, value] of the metadata block, ready for a sheet or for CSV comment lines. */
export async function fetchMetadata(sessionId: string, audioIds: string[], meta: ExportMeta): Promise<{ rows: MetaRow[]; lines: string[] }> {
  const res = await apiFetch(sessionId, '/api/export/metadata', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session_id: sessionId, audio_ids: audioIds, ...withSensors(audioIds, meta) }),
  })
  if (!res.ok) return { rows: [], lines: [] }
  return res.json()
}

/** Comment lines (`# label: value`) for a file that is not made by the server (no session needed). */
export async function provenanceLines(extra: MetaRow[], labels: { app: string; date: string; libs: string }): Promise<string[]> {
  const v = await getVersionInfo()
  const lines = [
    `# ${labels.app}: ${v ? `${v.app} ${v.version}` : 'PySQA Web'}`,
    `# ${labels.date}: ${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC`,
  ]
  if (v) lines.push(`# ${labels.libs}: ${Object.entries(v.libraries).map(([k, x]) => `${k} ${x}`).join(', ')}`)
  extra.forEach(([k, x]) => lines.push(`# ${k}: ${x}`))
  return lines
}

/** The versions the server runs, for the footer and the About page (null until the server answers). */
export function useVersionInfo(): VersionInfo | null {
  const [info, setInfo] = useState<VersionInfo | null>(null)
  useEffect(() => { let alive = true; getVersionInfo().then((v) => { if (alive) setInfo(v) }); return () => { alive = false } }, [])
  return info
}

/** 'numpy 2.5.3, scipy 1.18.1, ...' */
export const librariesText = (v: VersionInfo) => Object.entries(v.libraries).map(([k, x]) => `${k} ${x}`).join(', ')
