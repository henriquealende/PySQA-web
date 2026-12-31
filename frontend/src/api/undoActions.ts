// Undo / redo of processing steps (#57): the calls behind Ctrl+Z / Ctrl+Shift+Z and the buttons of components/UndoBar.tsx.
import type { AudioFile } from '../types'
import { useStore } from '../store/useStore'
import { useUndo } from '../store/useUndo'
import { toast } from '../store/useToast'
import { t } from '../i18n'
import { afterRedo, afterUndo, type FileSnapshot, type UndoEntry } from '../utils/undoStack'
import { deleteAudio, setCalibration as apiSetCalibration, clearCalibration as apiClearCalibration } from './audioApi'
import { apiFetch, checkResponse } from './http'
import { AccountRequiredError, messageOf } from './errors'
import { askForAccount } from './accountGate'
import * as recovery from './recovery'

const exists = (id: string | null) => !!id && useStore.getState().files.some((f) => f.audio_id === id)

/** The words of a step for a tip or a toast: "Filter Low-pass 1000 Hz (motor.wav)". */
export function stepText(e: UndoEntry): string {
  return `${t(`undo.kind.${e.kind}`)}${e.detail ? ` ${e.detail}` : ''} (${e.sourceName})`
}

async function guarded(work: () => Promise<void>) {
  const u = useUndo.getState()
  if (u.busy) return
  u.setBusy(true)
  try { await work() } catch (e) {
    if (e instanceof AccountRequiredError) void askForAccount('vk', { resume: { do: 'redo' } })     // only Vold-Kalman steps are gated
    else toast.error(messageOf(e))
  } finally { useUndo.getState().setBusy(false) }
}

/** Remove the files of the last step and show again the file that was on screen before it. */
export function undo(sessionId: string): Promise<void> {
  return guarded(async () => {
    const u = useUndo.getState()
    const entry = u.done[u.done.length - 1]
    if (!entry) return
    const s = useStore.getState()
    const snapshot: Record<string, FileSnapshot> = {}
    for (const f of entry.files) {
      snapshot[f.audioId] = { cal: s.calibrations[f.audioId] ?? null, fsv: s.fsVoltages[f.audioId] ?? null, channels: s.channelSel[f.audioId] ?? null }
    }
    const shown = s.selectedId, compared = s.compareIds
    for (const f of [...entry.files].reverse()) {
      await deleteAudio(sessionId, f.audioId)
      useStore.getState().removeFile(f.audioId)
    }
    // back to the file of before the step (if the user had moved on to another file, stay there)
    const wasOnStep = shown != null && entry.files.some((f) => f.audioId === shown)
    if (wasOnStep && exists(entry.selectedBefore)) useStore.getState().selectFile(entry.selectedBefore!)
    useStore.getState().setCompareIds(compared)          // removing the file on screen may have moved the reference (#338)
    useUndo.getState().replace(afterUndo(useUndo.getState(), snapshot).state)
    toast.info(t('undo.done', { step: stepText(entry) }))
  })
}

/** Make the files of the last undone step again, with the same ids, and put back their calibration and channel choice. */
export function redo(sessionId: string): Promise<void> {
  return guarded(async () => {
    const u = useUndo.getState()
    const entry = u.undone[u.undone.length - 1]
    if (!entry) return
    const made: AudioFile[] = []
    for (const f of entry.files) {
      if (!f.parents.every(exists)) throw new Error(t('undo.parentGone', { name: entry.sourceName }))
      const res = await apiFetch(sessionId, f.path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...f.body, session_id: sessionId, new_audio_id: f.audioId }),
      })
      await checkResponse(res)
      const file: AudioFile = await res.json()
      await recovery.recordDerived(sessionId, file, f.path, f.body, f.parents)
      useStore.getState().addFiles([file])
      made.push(file)
      // the server copied the source's calibration: set what the file had when it was undone
      const snap = entry.snapshot?.[f.audioId]
      if (snap?.cal != null) {
        await apiSetCalibration(sessionId, f.audioId, snap.cal, snap.fsv ?? 1)
        useStore.getState().setCalibration(f.audioId, snap.cal, snap.fsv ?? 1)
      } else if (snap) {
        await apiClearCalibration(sessionId, f.audioId)
        useStore.getState().setCalibration(f.audioId, null)
      }
      const sensors = useStore.getState().sensorUses[f.audioId]      // kept while the file was undone (#401)
      if (sensors) useStore.getState().setSensorUses(f.audioId, sensors)
      if (snap?.channels) { useStore.getState().setChannelSel(f.audioId, snap.channels); await recovery.recordChannels(sessionId, f.audioId, snap.channels) }
    }
    if (entry.selectedAfter && exists(entry.selectedAfter)) useStore.getState().selectFile(entry.selectedAfter)
    useUndo.getState().replace(afterRedo(useUndo.getState()).state)
    toast.info(t('undo.redone', { step: stepText(entry) }))
  })
}
