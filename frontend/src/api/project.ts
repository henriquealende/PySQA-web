/**
 * Saving and opening a project (.pysqa, issue #53): the browser part. The format and its checks are utils/project.ts.
 *
 * Opening replaces the files on screen: the files of the project are uploaded again with their own ids (processed ones are made
 * again from their parents, as the recovery copy does), become this browser's recovery copy, get their calibration, section and
 * channels, and the results the project carries go into the view cache, so the screen shows them without calculating again.
 */
import { useStore } from '../store/useStore'
import { buildConfig } from '../utils/analysisConfig'
import {
  PROJECT_FORMAT, PROJECT_JSON, PROJECT_KIND, ProjectError, audioEntryName, matchOriginals, missingOriginals, parseProject,
  projectFileName, unzipStored, zipParts, type ProjectFile, type ProjectJson,
} from '../utils/project'
import { currentUses } from '../utils/sensors'
import { cachedMetricResults, seedMetricResult } from './audioApi'
import { downloadBlob } from './exportApi'
import { getVersionInfo } from './provenance'
import { syncFiles } from './http'
import { useGate } from '../store/useGate'
import { clearViewCache } from './viewCache'
import * as recovery from './recovery'
import type { BatchJury } from '../pages/Batch/jury'
import { useBatchFlow } from '../store/useBatchFlow'

export interface SaveOptions { name: string; includeAudio: boolean; includeResults: boolean }
export interface SaveSummary { files: number; results: number; bytes: number; withoutAudio: string[] }

/** The original of an uploaded file: this browser's copy, else the server's stored file. */
async function originalBlob(sessionId: string, audioId: string): Promise<Blob | undefined> {
  const local = await recovery.originalOf(sessionId, audioId)
  if (local) return local
  try {
    const res = await fetch(`/api/export/wav/${sessionId}/${audioId}`)
    return res.ok ? await res.blob() : undefined
  } catch { return undefined }
}

/** Writes the project of what is on screen and downloads it. */
export async function saveProject(opts: SaveOptions): Promise<SaveSummary> {
  const s = useStore.getState()
  const sid = s.sessionId
  const cfg = buildConfig(s)
  const records = await recovery.recordsFor(sid)
  const byId = new Map(records.map((r) => [r.audioId, r]))

  // Every file the session needs: the recovery copy describes them; a file it does not know (no IndexedDB) is saved as an upload
  const files: ProjectFile[] = records.map((r) => ({
    audioId: r.audioId, name: r.name, kind: r.kind, seq: r.seq, parents: r.parents,
    ...(r.kind === 'derived' ? { path: r.path, body: r.body } : {}),
    calibration: r.calibration, ...(r.sensors ? { sensors: r.sensors } : {}), ...(r.channels ? { channels: r.channels } : {}), ...(r.role ? { role: r.role } : {}), ...(r.deleted ? { deleted: true } : {}),
  }))
  s.files.forEach((f, i) => {
    if (!byId.has(f.audio_id)) files.push({ audioId: f.audio_id, name: f.name, kind: 'upload', seq: Number.MAX_SAFE_INTEGER - s.files.length + i, parents: [], calibration: null, ...(f.role ? { role: f.role } : {}) })
  })
  // What is on screen wins over the copy: calibration and channels
  for (const f of files) {
    const cal = s.calibrations[f.audioId]
    if (s.files.some((x) => x.audio_id === f.audioId)) {
      f.calibration = cal != null ? { sensitivityMvPa: cal, fsVoltage: s.fsVoltages[f.audioId] ?? 1 } : null
      if (s.channelSel[f.audioId]) f.channels = s.channelSel[f.audioId]
      const uses = currentUses(s.sensorUses[f.audioId], cal, s.fsVoltages[f.audioId] ?? 1)
      if (uses.length) f.sensors = uses
    }
  }

  const entries: { name: string; data: Uint8Array }[] = []
  const withoutAudio: string[] = []
  for (const f of files.filter((x) => x.kind === 'upload')) {
    const blob = await originalBlob(sid, f.audioId)
    if (blob) f.size = blob.size
    if (opts.includeAudio && blob) {
      f.entry = audioEntryName(f.audioId, f.name)
      entries.push({ name: f.entry, data: new Uint8Array(await blob.arrayBuffer()) })
    } else {
      f.entry = null
      if (opts.includeAudio) withoutAudio.push(f.name)
    }
  }

  const ids = new Set(files.map((f) => f.audioId))
  const results = opts.includeResults
    ? cachedMetricResults(sid).filter((r) => ids.has(r.audioId) && !r.result.error).map((r) => ({ audioId: r.audioId, detail: r.detail, result: r.result as unknown as Record<string, unknown> }))
    : []
  const v = await getVersionInfo()
  const json = {
    app: cfg.app, kind: PROJECT_KIND, format: PROJECT_FORMAT, saved_at: new Date().toISOString(), app_version: v?.version ?? '',
    name: opts.name, config: cfg, selected: s.selectedId, compare: s.compareIds, files, results,
    batch: { result: opts.includeResults ? s.batchResult : null, jury: s.batchJury, flow: useBatchFlow.getState().flow,
      flowResult: opts.includeResults ? useBatchFlow.getState().result : null, flowGroups: useBatchFlow.getState().groupEdits },
  }
  const parts = zipParts([{ name: PROJECT_JSON, data: new TextEncoder().encode(JSON.stringify(json)) }, ...entries])
  const blob = new Blob(parts as BlobPart[], { type: 'application/zip' })
  downloadBlob(blob, projectFileName(opts.name))
  return { files: files.filter((f) => !f.deleted && f.role !== 'calibrator').length, results: results.length, bytes: blob.size, withoutAudio }
}

export interface OpenSummary { name: string; files: number; results: number; failed: { name: string; reason: string }[]; migrated: boolean }

/** Reads a project file (throws ProjectError when it is not one). */
export async function readProject(file: Blob): Promise<{ project: ProjectJson; entries: Map<string, Uint8Array>; missing: ProjectFile[] }> {
  const entries = unzipStored(new Uint8Array(await file.arrayBuffer()))
  const json = entries.get(PROJECT_JSON)
  if (!json) throw new ProjectError('notPysqa')
  const s = useStore.getState()
  const project = parseProject(new TextDecoder().decode(json), { spectrogram: s.spectrogramParams, spectrum: s.spectrumParams, envelope: s.envelopeParams })
  return { project, entries, missing: missingOriginals(project, new Set(entries.keys())) }
}

/** The originals the user chose for a project without audio: the names that were not found (empty when all were). */
export function unmatchedOriginals(missing: ProjectFile[], chosen: File[]): string[] {
  const m = matchOriginals(missing, chosen.map((c) => ({ name: c.name, size: c.size })))
  return missing.filter((f) => !m.has(f.audioId)).map((f) => f.name)
}

/** Puts a project on screen, in place of the files there. `chosen`: the originals the archive does not carry. */
export async function openProject(read: { project: ProjectJson; entries: Map<string, Uint8Array>; missing: ProjectFile[] }, chosen: File[] = []): Promise<OpenSummary> {
  const { project: p, entries, missing } = read
  const match = matchOriginals(missing, chosen.map((c) => ({ name: c.name, size: c.size })))
  const blobs = new Map<string, Blob>()
  for (const f of p.files) {
    if (f.kind !== 'upload') continue
    const data = f.entry ? entries.get(f.entry) : undefined
    if (data) blobs.set(f.audioId, new Blob([data as BlobPart]))
    else if (match.has(f.audioId)) blobs.set(f.audioId, chosen[match.get(f.audioId)!])
  }

  // The files on screen give way to the project's: the server forgets them, this browser's copy too (awaited, so it cannot
  // run after the project's files are written), and so do the results in memory
  const st = useStore.getState()
  const sid = st.sessionId
  const keep = new Set(p.files.map((f) => f.audioId))
  const before = await fetch(`/api/audio/list/${sid}`).then((r) => (r.ok ? r.json() : [])).catch(() => []) as { audio_id: string }[]
  await Promise.all(before.filter((f) => !keep.has(f.audio_id)).map((f) => fetch(`/api/audio/${sid}/${f.audio_id}`, { method: 'DELETE' }).catch(() => null)))
  await recovery.forgetSession(sid)
  clearViewCache()
  useStore.setState({ files: [], selectedId: null, compareIds: [], calibrations: {}, fsVoltages: {}, calibrateNew: null, sensorUses: {}, sections: {}, channelSel: {}, batchResult: null, batchJury: null })
  const recs = p.files.map((f) => ({
    audioId: f.audioId, name: f.name, kind: f.kind, seq: f.seq, parents: f.parents,
    ...(f.kind === 'derived' ? { path: f.path, body: f.body } : {}),
    calibration: f.calibration, ...(f.sensors ? { sensors: f.sensors } : {}), ...(f.channels ? { channels: f.channels } : {}), ...(f.role ? { role: f.role } : {}), ...(f.deleted ? { deleted: true } : {}),
  }))
  await recovery.importRecords(sid, recs, blobs)

  // Upload again (ids kept) what the server does not have; a file whose parent failed fails too
  const listRes = await fetch(`/api/audio/list/${sid}`).catch(() => null)
  const onServer = new Set<string>(listRes?.ok ? (await listRes.json()).map((f: { audio_id: string }) => f.audio_id) : [])
  const steps = recs.filter((r) => !onServer.has(r.audioId)).map((r) => ({ ...r, id: `${sid}:${r.audioId}`, sessionId: sid, updatedAt: Date.now() }))
  st.setRestore({ done: 0, total: steps.length })
  let failed: OpenSummary['failed'] = []
  let locked: string[] = []
  useGate.setState({ locked: [] })
  try {
    const res = await recovery.restoreRecords(sid, steps, (done) => useStore.getState().setRestore({ done, total: steps.length }), (r) => blobs.get(r.audioId))
    failed = res.failed.filter((f) => !f.account)
    locked = res.failed.filter((f) => f.account).map((f) => f.name)
    // Files already on the server keep what they had: set the calibration the project says
    for (const f of p.files.filter((x) => onServer.has(x.audioId))) {
      const url = `/api/audio/${sid}/${f.audioId}/calibrate`
      await (f.calibration
        ? fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sensitivity_mv_pa: f.calibration.sensitivityMvPa, fs_voltage: f.calibration.fsVoltage }) })
        : fetch(url, { method: 'DELETE' })).catch(() => null)
    }
  } finally { useStore.getState().setRestore(null) }

  useGate.getState().lock(locked)
  await syncFiles()
  const s2 = useStore.getState()
  for (const f of p.files) {
    if (!s2.files.some((x) => x.audio_id === f.audioId)) continue
    s2.setCalibration(f.audioId, f.calibration?.sensitivityMvPa ?? null, f.calibration?.fsVoltage ?? 1)
    if (f.channels) s2.setChannelSel(f.audioId, f.channels)
    s2.setSensorUses(f.audioId, f.sensors ?? [])
  }
  await applyConfigOf(p)

  // The results the project carries: the screen reads them from memory
  const present = new Set(useStore.getState().files.map((f) => f.audio_id))
  const failedNames = new Set(failed.map((f) => f.name))
  const results = p.results.filter((r) => present.has(r.audioId) && !failedNames.has(p.files.find((f) => f.audioId === r.audioId)!.name))
  for (const r of results) {
    // a project saved before #345 has the level of an uncalibrated file in dB, as if full scale were 1 Pa: calculate it again
    if (r.detail.includes('level_la') && r.result.calibrated === false && r.result.unit === 'dB') continue
    seedMetricResult(sid, r.audioId, r.detail, r.result as never, JSON.stringify(r.result).length * 2)
  }
  const s3 = useStore.getState()
  if (p.batch.result) s3.setBatchResult({ ...p.batch.result, rows: p.batch.result.rows.filter((row) => present.has(row.audio_id)) })
  if (p.batch.jury) s3.setBatchJury(p.batch.jury as BatchJury)
  const bf = useBatchFlow.getState()
  if (p.batch.flow) bf.setFlow(p.batch.flow)
  bf.setGroupEdits(p.batch.flowGroups ?? {})
  const fr = p.batch.flowResult
  const frFiles = fr ? fr.files.filter((f) => present.has(f.audio_id)) : []
  bf.setResult(fr && frFiles.length ? { ...fr, files: frFiles } : null)

  return { name: p.name, files: p.files.filter((f) => !f.deleted && f.role !== 'calibrator' && present.has(f.audioId)).length, results: results.length, failed, migrated: !!p.config.migrated }
}

async function applyConfigOf(p: ProjectJson) {
  const { applyConfig } = await import('./applyConfig')
  await applyConfig(p.config, { calibrate: false })
  const st = useStore.getState()
  if (p.selected && st.files.some((f) => f.audio_id === p.selected)) st.selectFile(p.selected)
  st.setCompareIds(p.compare)
}
