/**
 * Listening tests and their answers, kept in this browser (IndexedDB) and nowhere else: answers of participants never go
 * to the server. The researcher exports them (XLSX / CSV) and keeps them as the ethics protocol says.
 */
import type { JurySession, JuryTest } from './model'

const DB_NAME = 'pysqa-jury'
const DB_VERSION = 1

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        if (typeof indexedDB === 'undefined') return resolve(null)
        const req = indexedDB.open(DB_NAME, DB_VERSION)
        req.onupgradeneeded = () => {
          req.result.createObjectStore('tests', { keyPath: 'id' })
          req.result.createObjectStore('sessions', { keyPath: 'id' }).createIndex('testId', 'testId')
        }
        req.onsuccess = () => {
          const db = req.result
          db.onversionchange = () => { db.close(); dbPromise = null }
          resolve(db)
        }
        req.onerror = () => resolve(null)
        req.onblocked = () => resolve(null)
      } catch { resolve(null) }
    })
  }
  return dbPromise
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
}

async function store(name: 'tests' | 'sessions', mode: IDBTransactionMode): Promise<IDBObjectStore> {
  const db = await openDb()
  if (!db) throw new Error('storage')
  return db.transaction(name, mode).objectStore(name)
}

export async function saveTest(test: JuryTest): Promise<void> { await request((await store('tests', 'readwrite')).put(test)) }
export async function loadTest(id: string): Promise<JuryTest | null> { return (await request((await store('tests', 'readonly')).get(id))) ?? null }

/** The saved tests without their audio (for the list), newest first. */
export async function listTests(): Promise<{ id: string; title: string; created: string; method: JuryTest['method']; stimuli: number }[]> {
  try {
    const all: JuryTest[] = await request((await store('tests', 'readonly')).getAll())
    // a broken record (written by hand or by an older page) still lists, so it never hides the others
    return all.map((t) => ({ id: String(t.id), title: String(t.title ?? ''), created: String(t.created ?? ''), method: t.method, stimuli: Array.isArray(t.stimuli) ? t.stimuli.length : 0 }))
      .sort((a, b) => b.created.localeCompare(a.created))
  } catch { return [] }
}

export async function deleteTest(id: string): Promise<void> {
  const sessions = await listSessions(id)
  const db = await openDb()
  if (!db) return
  const t = db.transaction(['tests', 'sessions'], 'readwrite')
  t.objectStore('tests').delete(id)
  sessions.forEach((s) => t.objectStore('sessions').delete(s.id))
  await new Promise<void>((resolve, reject) => { t.oncomplete = () => resolve(); t.onerror = () => reject(t.error) })
}

/** Saved after every answer, so a closed tab loses at most the trial on screen. */
export async function saveSession(s: JurySession): Promise<void> { await request((await store('sessions', 'readwrite')).put(s)) }
export async function deleteSession(id: string): Promise<void> { await request((await store('sessions', 'readwrite')).delete(id)) }

export async function listSessions(testId: string): Promise<JurySession[]> {
  try {
    const s = await store('sessions', 'readonly')
    const all: JurySession[] = await request(s.index('testId').getAll(testId))
    return all.sort((a, b) => a.started.localeCompare(b.started))
  } catch { return [] }
}

/**
 * Asks the browser to keep this site's storage when space runs low (and Safari after 7 days without a visit): without it
 * the answers are "best effort" and may be evicted. Returns whether storage is persistent now (null: the browser cannot say).
 */
export async function requestPersistence(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch { return null }
}

export async function isPersistent(): Promise<boolean | null> {
  try { return navigator.storage?.persisted ? await navigator.storage.persisted() : null } catch { return null }
}

/** Approximate space used and allowed for this site, in MB (null when the browser does not say). */
export async function storageEstimate(): Promise<{ usedMb: number; quotaMb: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.()
    return e && e.usage != null && e.quota != null ? { usedMb: e.usage / 1048576, quotaMb: e.quota / 1048576 } : null
  } catch { return null }
}
