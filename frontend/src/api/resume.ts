/**
 * Signing in leaves the page for the provider and comes back with a new one (#381). The files, their calibration and channel
 * choice are already kept by `api/recovery.ts`; here is the rest of what is on screen: the set-up and selection of the stores,
 * the sections, the metric results in memory, the Batch table and flow results, System Analysis, Audio Preparation and the
 * undo history. It is written to IndexedDB right before leaving, put back before the page is first drawn and then deleted.
 *
 * Not kept: what lives only inside a component (chart zoom, sort order, settings of the Process panel, the microphone and a
 * recording under review, which the sign-in dialog refuses to leave behind).
 */
import { useStore } from '../store/useStore'
import { pickData, resumeIsFresh, resumeIsStale } from '../utils/account'

const FLAG = 'pysqa.resume'               // sessionStorage: this tab went to sign in
const DB_NAME = 'pysqa-resume'
const STORE = 'snapshots'

/** Something to do once back and signed in (issue #383 uses it); it has to be plain data. */
export interface Intent { kind: string; data?: unknown }

// what describes this page load, not the person's work
const SKIP_APP = ['sessionId', 'files', 'isLoading', 'loadingMessage', 'audioIsPlaying', 'audioDuration', 'restore', 'serverWaking', 'daqState', 'daqUnsaved']

interface Snapshot {
  at: number
  intent?: Intent
  app: Record<string, unknown>
  frf: Record<string, unknown>
  aural: Record<string, unknown>
  flow: Record<string, unknown>
  undo: Record<string, unknown>
  results: { audioId: string; detail: string; result: unknown }[]
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE) }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('blocked'))
  })
}

async function inDb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const req = run(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally { db.close() }
}

/** Deletes the screens left behind. Silent: it is only tidying, and it never creates the database of a browser that has none. */
export async function pruneResume(): Promise<void> {
  try {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => { req.transaction?.abort() }      // it did not exist: leave it so
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
      req.onblocked = () => reject(new Error('blocked'))
    })
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite')
        const walk = tx.objectStore(STORE).openCursor()
        walk.onsuccess = () => {
          const c = walk.result
          if (!c) return
          if (resumeIsStale((c.value as { at?: unknown })?.at, Date.now())) c.delete()
          c.continue()
        }
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      })
    } finally { db.close() }
  } catch { /* nothing to tidy, or this browser refused */ }
}

const modules = () => Promise.all([
  import('../store/useFrfStore'), import('../store/useAuralStore'), import('../store/useBatchFlow'), import('../store/useUndo'), import('./audioApi'),
])

/** Is this page load the way back from a sign-in? */
export function resumePending(): boolean {
  try { return resumeIsFresh(sessionStorage.getItem(FLAG), Date.now()) } catch { return false }
}

/** Keeps what is on screen. False when this browser refused: the person is told before leaving. */
export async function saveResume(intent?: Intent): Promise<boolean> {
  try {
    const [{ useFrfStore }, { useAuralStore }, { useBatchFlow }, { useUndo }, { cachedMetricResults }] = await modules()
    const app = useStore.getState()
    const snap: Snapshot = {
      at: Date.now(), intent,
      app: pickData(app, SKIP_APP),
      frf: pickData(useFrfStore.getState(), ['busy', 'loading']),
      aural: pickData(useAuralStore.getState()),
      flow: pickData(useBatchFlow.getState()),
      undo: pickData(useUndo.getState(), ['busy']),
      results: cachedMetricResults(app.sessionId),
    }
    await pruneResume()
    await inDb('readwrite', (s) => s.put(snap, app.sessionId))
    sessionStorage.setItem(FLAG, String(snap.at))
    return true
  } catch (e) {
    console.warn('[account] could not keep the screen:', e)
    return false
  }
}

/** The page was not left after all (bfcache "Back"), so the screen is still here. */
export function cancelResume(): void {
  try { sessionStorage.removeItem(FLAG) } catch { /* storage blocked */ }
  void inDb('readwrite', (s) => s.delete(useStore.getState().sessionId)).catch(() => {})
}

let taken: Snapshot | null = null

/** First half, before the page is drawn: settings, selection and results. */
export async function restoreResume(): Promise<void> {
  if (!resumePending()) return
  try {
    const sid = useStore.getState().sessionId
    const snap = await inDb<Snapshot | undefined>('readonly', (s) => s.get(sid))
    cancelResume()
    if (!snap) return
    const [{ useFrfStore }, { useAuralStore }, { useBatchFlow }, , { seedMetricResult }] = await modules()
    useStore.setState(snap.app)
    useFrfStore.setState({ ...snap.frf, busy: false, loading: false })
    const modal = useFrfStore.getState().modal
    useFrfStore.setState({ modal: { ...modal, busy: false, fitting: false } })
    useAuralStore.setState(snap.aural)
    useBatchFlow.setState(snap.flow)
    for (const r of snap.results) seedMetricResult(sid, r.audioId, r.detail, r.result as never, JSON.stringify(r.result).length * 2)
    taken = snap
  } catch (e) { console.warn('[account] could not put the screen back:', e) }
}

/** Second half, once the file list is back: the undo history (it drops steps of files that are not there) and a selection that no longer exists. */
export async function finishResume(): Promise<Intent | undefined> {
  const snap = taken
  if (!snap) return undefined
  taken = null
  const { useUndo } = await import('../store/useUndo')
  useUndo.setState(snap.undo)
  const s = useStore.getState()
  const here = new Set(s.files.map((f) => f.audio_id))
  if (s.selectedId && !here.has(s.selectedId)) s.selectFile(s.files.find((f) => f.role !== 'calibrator')?.audio_id ?? null)
  if (s.compareIds.some((c) => !here.has(c))) s.setCompareIds(s.compareIds.filter((c) => here.has(c)))
  return snap.intent
}
