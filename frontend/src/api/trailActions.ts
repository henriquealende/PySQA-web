/**
 * "Do it for me" of the learning paths (#118): each action of `utils/trails.ts` done on the real page, with the same
 * calls the buttons use (upload, calibration, calibrator measurement, view, metric, Batch). A sound already open is
 * reused, not uploaded again.
 */
import type { NavigateFunction } from 'react-router'
import { useStore } from '../store/useStore'
import { useFrfStore } from '../store/useFrfStore'
import { openFrfExample } from './exampleFrf'
import { measureCalibrator, setCalibration as apiSetCalibration, uploadFiles } from './audioApi'
import { errorText } from './errors'
import { CALIBRATOR, SITE_FS_VOLTAGE, SITE_SENSITIVITY_MV_PA, idsOf, soundFiles, type Action, type SoundRef, type TrailSnapshot } from '../utils/trails'
import type { MetricKey, ViewMode } from '../types'

/** What the trail checks, read from the store. */
export function snapshot(): TrailSnapshot {
  const s = useStore.getState()
  return {
    files: s.files.map((f) => ({ audio_id: f.audio_id, name: f.name, role: f.role })),
    selectedId: s.selectedId,
    compareIds: s.compareIds,
    calibrations: s.calibrations,
    viewMode: s.viewMode,
    metricKey: s.metricKey,
    deltaMode: s.deltaMode,
    batch: s.batchResult ? { keys: s.batchResult.keys, rows: s.batchResult.rows.length } : null,
    batchAnnoyance: s.batchAnnoyance,
    frf: frfSnapshot(),
  }
}

/** System Analysis: each chosen channel as (file name, column), so a path recognises the example records (#137). */
function frfSnapshot(): TrailSnapshot['frf'] {
  const f = useFrfStore.getState()
  const where = (id: string) => {
    const file = f.files.find((x) => id.startsWith(x.id + '_'))
    return { file: file?.name ?? '', col: file ? Number(id.slice(file.id.length + 1)) : -1 }
  }
  return {
    inputs: f.excitations.map(where),
    outputs: f.responses.map(where),
    view: f.view,
    result: f.result ? { estimator: f.result.estimator, averaging: f.result.averaging } : null,
    fitModes: f.modal.fit?.modes.length ?? 0,
  }
}

async function fetchFile(url: string, name: string): Promise<File> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(await errorText(r))
  return new File([await r.blob()], name, { type: 'audio/wav' })
}

/** The ids of the sound's files in this session, uploading (and calibrating) what is not there yet. */
async function ensureOpen(sound: SoundRef, calibrate: boolean): Promise<string[]> {
  const have = idsOf(snapshot(), sound)
  const want = soundFiles(sound)
  if (have.length === want.length) {
    if (calibrate) await calibrateIds(have.filter((id) => !(useStore.getState().calibrations[id] ?? 0)))
    return have
  }
  const st = useStore.getState()
  const files = await Promise.all(want.map((f) => fetchFile(f.url, f.name)))
  const uploaded = await uploadFiles(st.sessionId, files)
  st.addFiles(uploaded)
  const ids = uploaded.map((u) => u.audio_id)
  if (calibrate) await calibrateIds(ids)
  return ids
}

async function calibrateIds(ids: string[]) {
  const st = useStore.getState()
  for (const id of ids) {
    await apiSetCalibration(st.sessionId, id, SITE_SENSITIVITY_MV_PA, SITE_FS_VOLTAGE)
    st.setCalibration(id, SITE_SENSITIVITY_MV_PA, SITE_FS_VOLTAGE)
  }
}

/** Runs one action; throws with a readable message when the server refuses. */
export async function runAction(action: Action, navigate: NavigateFunction): Promise<void> {
  const st = () => useStore.getState()
  switch (action.kind) {
    case 'open': {
      const ids = await ensureOpen(action.sound, action.calibrate)
      if (!ids.length) return
      st().selectFile(ids[0])
      st().setCompareIds(ids.slice(1))
      st().setDeltaMode(false)
      if (action.view) st().setViewMode(action.view as ViewMode)
      if (action.metric) st().setMetricKey(action.metric as MetricKey)
      navigate('/post-processing')
      return
    }
    case 'calibrateFromCalibrator': {
      const [target] = await ensureOpen(action.target, false)
      const s = st()
      // the calibrator recording is uploaded as one (kept out of the file list, Batch and exports), then measured
      const cal = soundFiles({ source: 'ref', id: 'calibrator' })[0]
      let calId = s.files.find((f) => f.role === 'calibrator' && f.name === cal.name)?.audio_id
      if (!calId) {
        const [up] = await uploadFiles(s.sessionId, [await fetchFile(cal.url, cal.name)], 'calibrator')
        s.addFiles([up])
        calId = up.audio_id
      }
      const m = await measureCalibrator(s.sessionId, calId, { levelDb: CALIBRATOR.levelDb, freqHz: CALIBRATOR.freqHz, fsVoltage: SITE_FS_VOLTAGE })
      await apiSetCalibration(s.sessionId, target, m.sensitivity_mv_pa, m.fs_voltage)
      st().setCalibration(target, m.sensitivity_mv_pa, m.fs_voltage)
      st().selectFile(target)
      navigate('/post-processing')
      return
    }
    case 'view':
      st().setMetricKey('none')
      st().setViewMode(action.view as ViewMode)
      navigate('/post-processing')
      return
    case 'metric':
      st().setViewMode('normal')                 // as the metric selector does: a metric shows in the normal view
      st().setMetricKey(action.metric as MetricKey)
      navigate('/post-processing')
      return
    case 'delta':
      st().setMetricKey('none')
      st().setViewMode('normal')
      st().setDeltaMode(true)
      navigate('/post-processing')
      return
    case 'batch': {
      const s = st()
      s.setBatchMetrics([...new Set([...s.batchMetrics, ...action.metrics])] as MetricKey[])
      if (action.annoyance && !s.batchAnnoyance.includes(action.annoyance)) s.setBatchAnnoyance([...s.batchAnnoyance, action.annoyance])
      if (action.sound) {
        const ids = idsOf(snapshot(), action.sound)
        if (ids.length) s.setBatchChecked(ids)
      }
      navigate('/batch')
      return
    }
    case 'goto':
      navigate(action.path)
      return
    case 'frf':
      await openFrfExample(action.example, { responses: action.responses, view: action.view,
        params: action.estimator ? { estimator: action.estimator } : undefined })
      navigate('/system-analysis')
      return
  }
}
