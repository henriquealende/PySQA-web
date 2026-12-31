/**
 * Keeps what is needed to rebuild a session on the server: the files the user uploaded
 * (as blobs) and the processing steps applied to them. A Render instance keeps its
 * sessions on a temporary disk and forgets them on every restart, deploy or out-of-memory
 * kill; with this, the app puts the files back on its own, under the same ids, so nothing
 * on screen has to change.
 *
 * Everything lives in this browser's IndexedDB and is never sent anywhere else.
 * Copies of sessions untouched for a week are deleted.
 */
import { currentUses, type SensorUse } from '../utils/sensors'
import type { AudioFile } from '../types'
import { toast } from '../store/useToast'
import { t } from '../i18n'
import { AccountRequiredError, serverError } from './errors'
import { messageOf } from './errors'

const DB_NAME = 'pysqa-recovery'
const DB_VERSION = 1
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

export interface Calibration { sensitivityMvPa: number; fsVoltage: number }

export interface RecoveryRecord {
  id: string                          // `${sessionId}:${audioId}`
  sessionId: string
  audioId: string
  seq: number                         // creation order: a file always comes after the files it was made from
  updatedAt: number
  name: string
  kind: 'upload' | 'derived'
  path?: string                       // derived: the endpoint that makes the file
  body?: Record<string, unknown>      // derived: the request, without session_id and new_audio_id
  parents: string[]                   // audio ids this file was made from
  calibration: Calibration | null
  sensors?: SensorUse[]               // copies of the sensors the calibration came from (#401)
  deleted?: boolean                   // removed by the user but still needed to rebuild a descendant
  channels?: { metric: number; view: number[] } | null   // the channel choice of the file (see utils/channels.ts), so a reload keeps it
  role?: 'calibrator'                 // a recording of an acoustic calibrator (not an analysis file); kept so a restore does not turn it into one
}

// ── IndexedDB plumbing ────────────────────────────────────────────────────────

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        if (typeof indexedDB === 'undefined') return resolve(null)
        const req = indexedDB.open(DB_NAME, DB_VERSION)
        req.onupgradeneeded = () => {
          const records = req.result.createObjectStore('records', { keyPath: 'id' })
          records.createIndex('bySession', 'sessionId')
          req.result.createObjectStore('blobs')           // out-of-line key: the record id
        }
        req.onsuccess = () => {
          const db = req.result
          db.onversionchange = () => { db.close(); dbPromise = null }   // let another tab upgrade or delete the database
          resolve(db)
        }
        req.onerror = () => resolve(null)
        req.onblocked = () => resolve(null)
      } catch { resolve(null) }
    })
  }
  return dbPromise
}

function reqP<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

function done(t: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve()
    t.onerror = () => reject(t.error)
    t.onabort = () => reject(t.error)
  })
}

const keyOf = (sessionId: string, audioId: string) => `${sessionId}:${audioId}`

let lastSeq = 0
const nextSeq = () => (lastSeq = Math.max(Date.now(), lastSeq + 1))

let warned = false
function storageProblem(err: unknown) {
  console.warn('[recovery] could not keep a copy in this browser:', err)
  if (!warned) {
    warned = true
    toast.info(t('cal.api.noCopy'))
  }
}

async function allRecords(db: IDBDatabase, sessionId: string): Promise<RecoveryRecord[]> {
  const rows = await reqP(db.transaction('records', 'readonly').objectStore('records').index('bySession').getAll(sessionId))
  return (rows as RecoveryRecord[]).sort((a, b) => a.seq - b.seq)
}

/** Ids the live (not deleted) records need, counting the files they were made from. */
function neededIds(all: RecoveryRecord[]): Set<string> {
  const byId = new Map(all.map((r) => [r.audioId, r]))
  const needed = new Set<string>()
  const visit = (id: string) => {
    if (needed.has(id)) return
    needed.add(id)
    byId.get(id)?.parents.forEach(visit)
  }
  all.filter((r) => !r.deleted).forEach((r) => visit(r.audioId))
  return needed
}

async function collectGarbage(db: IDBDatabase, sessionId: string) {
  const all = await allRecords(db, sessionId)
  const needed = neededIds(all)
  const drop = all.filter((r) => !needed.has(r.audioId))
  if (!drop.length) return
  const t = db.transaction(['records', 'blobs'], 'readwrite')
  drop.forEach((r) => { t.objectStore('records').delete(r.id); t.objectStore('blobs').delete(r.id) })
  await done(t)
}

// ── Recording what the user does ──────────────────────────────────────────────

export async function recordUpload(sessionId: string, uploaded: AudioFile, file: Blob, role?: 'calibrator'): Promise<void> {
  const db = await openDb()
  if (!db) return
  try {
    const rec: RecoveryRecord = {
      id: keyOf(sessionId, uploaded.audio_id), sessionId, audioId: uploaded.audio_id,
      seq: nextSeq(), updatedAt: Date.now(), name: uploaded.name,
      kind: 'upload', parents: [], calibration: null, ...(role ? { role } : {}),
    }
    const t = db.transaction(['records', 'blobs'], 'readwrite')
    t.objectStore('blobs').put(file, rec.id)
    t.objectStore('records').put(rec)
    await done(t)
  } catch (e) { storageProblem(e) }
}

export async function recordDerived(
  sessionId: string, result: AudioFile, path: string, body: Record<string, unknown>, parents: string[],
): Promise<void> {
  const db = await openDb()
  if (!db) return
  try {
    // The server copies the parent's calibration into the new file; remember the same
    const parent = parents[0]
      ? await reqP(db.transaction('records', 'readonly').objectStore('records').get(keyOf(sessionId, parents[0]))) as RecoveryRecord | undefined
      : undefined
    const rec: RecoveryRecord = {
      id: keyOf(sessionId, result.audio_id), sessionId, audioId: result.audio_id,
      seq: nextSeq(), updatedAt: Date.now(), name: result.name,
      kind: 'derived', path, body, parents, calibration: parent?.calibration ?? null,
      ...(parent?.sensors ? { sensors: parent.sensors } : {}),
    }
    const t = db.transaction('records', 'readwrite')
    t.objectStore('records').put(rec)
    await done(t)
  } catch (e) { storageProblem(e) }
}

export async function recordCalibration(sessionId: string, audioId: string, calibration: Calibration | null): Promise<void> {
  const db = await openDb()
  if (!db) return
  try {
    const id = keyOf(sessionId, audioId)
    const rec = await reqP(db.transaction('records', 'readonly').objectStore('records').get(id)) as RecoveryRecord | undefined
    if (!rec) return
    const t = db.transaction('records', 'readwrite')
    const sensors = currentUses(rec.sensors, calibration?.sensitivityMvPa, calibration?.fsVoltage)
    t.objectStore('records').put({ ...rec, calibration, sensors: sensors.length ? sensors : undefined, updatedAt: Date.now() })
    await done(t)
  } catch (e) { console.warn('[recovery] calibration not saved:', e) }
}

export async function recordSensors(sessionId: string, audioId: string, sensors: SensorUse[]): Promise<void> {
  const db = await openDb()
  if (!db) return
  try {
    const id = keyOf(sessionId, audioId)
    // one transaction, so a calibration written at the same time is not lost
    const t = db.transaction('records', 'readwrite')
    const rec = await reqP(t.objectStore('records').get(id)) as RecoveryRecord | undefined
    if (rec) t.objectStore('records').put({ ...rec, sensors: sensors.length ? sensors : undefined, updatedAt: Date.now() })
    await done(t)
  } catch (e) { console.warn('[recovery] sensor not saved:', e) }
}

export async function recordChannels(sessionId: string, audioId: string, channels: { metric: number; view: number[] } | null): Promise<void> {
  const db = await openDb()
  if (!db) return
  try {
    const id = keyOf(sessionId, audioId)
    const rec = await reqP(db.transaction('records', 'readonly').objectStore('records').get(id)) as RecoveryRecord | undefined
    if (!rec) return
    const t = db.transaction('records', 'readwrite')
    t.objectStore('records').put({ ...rec, channels, updatedAt: Date.now() })
    await done(t)
  } catch (e) { console.warn('[recovery] channel choice not saved:', e) }
}

export async function recordDelete(sessionId: string, audioId: string): Promise<void> {
  const db = await openDb()
  if (!db) return
  try {
    const id = keyOf(sessionId, audioId)
    const rec = await reqP(db.transaction('records', 'readonly').objectStore('records').get(id)) as RecoveryRecord | undefined
    if (!rec) return
    const t = db.transaction('records', 'readwrite')
    t.objectStore('records').put({ ...rec, deleted: true, updatedAt: Date.now() })
    await done(t)
    await collectGarbage(db, sessionId)
  } catch (e) { console.warn('[recovery] delete not saved:', e) }
}

export async function recordsFor(sessionId: string): Promise<RecoveryRecord[]> {
  const db = await openDb()
  if (!db) return []
  try { return await allRecords(db, sessionId) } catch { return [] }
}

export async function forgetSession(sessionId: string): Promise<void> {
  const db = await openDb()
  if (!db) return
  try {
    const all = await allRecords(db, sessionId)
    const t = db.transaction(['records', 'blobs'], 'readwrite')
    all.forEach((r) => { t.objectStore('records').delete(r.id); t.objectStore('blobs').delete(r.id) })
    await done(t)
  } catch (e) { console.warn('[recovery] could not forget the session:', e) }
}

/** Delete the copies of sessions nobody has touched for a week (tabs that were closed long ago). */
export async function pruneOldSessions(keepSessionId: string): Promise<void> {
  const db = await openDb()
  if (!db) return
  try {
    const rows = await reqP(db.transaction('records', 'readonly').objectStore('records').getAll()) as RecoveryRecord[]
    const newest = new Map<string, number>()
    rows.forEach((r) => newest.set(r.sessionId, Math.max(newest.get(r.sessionId) ?? 0, r.updatedAt)))
    const stale = rows.filter((r) => r.sessionId !== keepSessionId && Date.now() - (newest.get(r.sessionId) ?? 0) > MAX_AGE_MS)
    if (!stale.length) return
    const t = db.transaction(['records', 'blobs'], 'readwrite')
    stale.forEach((r) => { t.objectStore('records').delete(r.id); t.objectStore('blobs').delete(r.id) })
    await done(t)
  } catch (e) { console.warn('[recovery] pruning failed:', e) }
}

/** The original bytes of an uploaded file, as this browser keeps them (undefined when there is no copy). */
export async function originalOf(sessionId: string, audioId: string): Promise<Blob | undefined> {
  const db = await openDb()
  if (!db) return undefined
  try { return await reqP(db.transaction('blobs', 'readonly').objectStore('blobs').get(keyOf(sessionId, audioId))) as Blob | undefined } catch { return undefined }
}

/** Files read from a project (issue #53) become this session's copy, so a reload or a server restart puts them back as well. */
export async function importRecords(sessionId: string, recs: Omit<RecoveryRecord, 'id' | 'sessionId' | 'updatedAt'>[], blobs: Map<string, Blob>): Promise<void> {
  const db = await openDb()
  if (!db) return
  try {
    const t = db.transaction(['records', 'blobs'], 'readwrite')
    for (const r of recs) {
      const id = keyOf(sessionId, r.audioId)
      t.objectStore('records').put({ ...r, id, sessionId, seq: nextSeq(), updatedAt: Date.now() })
      const b = blobs.get(r.audioId)
      if (b) t.objectStore('blobs').put(b, id)
    }
    await done(t)
  } catch (e) { storageProblem(e) }
}

// ── Putting it back ───────────────────────────────────────────────────────────

const failedThisLoad = new Set<string>()      // do not retry, within this page load, what already failed

/** Records the server no longer has but the session still needs, parents first. */
export async function missingRecords(sessionId: string, serverIds: Set<string>): Promise<RecoveryRecord[]> {
  const all = await recordsFor(sessionId)
  const needed = neededIds(all)
  return all.filter((r) => needed.has(r.audioId) && !serverIds.has(r.audioId) && !failedThisLoad.has(r.audioId))
}

export interface RestoreResult {
  restored: number
  failed: { name: string; reason: string; account?: boolean }[]     // account: refused until the person signs in (#383)
}

async function send(path: string, init: RequestInit): Promise<void> {
  const res = await fetch(path, init)
  if (!res.ok) throw await serverError(res)
}

const JSON_HEADERS = { 'Content-Type': 'application/json' }

export async function restoreRecords(
  sessionId: string, steps: RecoveryRecord[], onProgress: (done: number) => void,
  blobOf?: (rec: RecoveryRecord) => Blob | undefined,     // a project brings its own originals (issue #53)
): Promise<RestoreResult> {
  const db = await openDb()
  const result: RestoreResult = { restored: 0, failed: [] }
  const failedIds = new Set<string>()
  const lockedIds = new Set<string>()
  const hidden: string[] = []
  let count = 0

  for (const rec of steps) {
    try {
      if (rec.parents.some((p) => failedIds.has(p))) throw new Error(t('cal.api.dependsOn'))

      if (rec.kind === 'upload') {
        const blob = blobOf?.(rec) ?? (db ? await reqP(db.transaction('blobs', 'readonly').objectStore('blobs').get(rec.id)) as Blob | undefined : undefined)
        if (!blob) throw new Error(t('cal.api.noOriginal'))
        const form = new FormData()
        form.append('session_id', sessionId)
        form.append('audio_ids', rec.audioId)
        form.append('files', new File([blob], rec.name, { type: blob.type }))
        await send('/api/audio/upload', { method: 'POST', body: form })
      } else {
        await send(rec.path!, {
          method: 'POST', headers: JSON_HEADERS,
          body: JSON.stringify({ ...rec.body, session_id: sessionId, new_audio_id: rec.audioId }),
        })
      }

      // A derived file inherits its parent's calibration when it is created; set it to what it had
      const calibrate = `/api/audio/${sessionId}/${rec.audioId}/calibrate`
      if (rec.calibration) {
        await send(calibrate, {
          method: 'POST', headers: JSON_HEADERS,
          body: JSON.stringify({ sensitivity_mv_pa: rec.calibration.sensitivityMvPa, fs_voltage: rec.calibration.fsVoltage }),
        })
      } else if (rec.kind === 'derived') {
        await send(calibrate, { method: 'DELETE' })
      }

      if (rec.deleted) hidden.push(rec.audioId)
      result.restored++
    } catch (e) {
      failedIds.add(rec.audioId)
      failedThisLoad.add(rec.audioId)
      // what depends on a file that needs an account needs it too
      const account = e instanceof AccountRequiredError || rec.parents.some((p) => lockedIds.has(p))
      if (account) lockedIds.add(rec.audioId)
      result.failed.push({ name: rec.name, reason: messageOf(e), ...(account ? { account } : {}) })
    }
    onProgress(++count)
  }

  // Files the user had removed were only rebuilt to serve as a base for others
  for (const id of hidden) await fetch(`/api/audio/${sessionId}/${id}`, { method: 'DELETE' }).catch(() => {})
  return result
}
