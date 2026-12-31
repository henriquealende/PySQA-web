import { readTargetSet } from '../utils/targetSets'
import { useStore } from '../store/useStore'
import { setCalibration as apiSetCalibration } from './audioApi'
import { normalizeSel } from '../utils/channels'
import type { AnalysisConfig } from '../utils/analysisConfig'

/**
 * Puts a set-up on screen: options, Batch, and per file (matched by name) calibration, section and channels, then the comparison.
 * Used by the set-up file (.json) and by the project (.pysqa), which brings the calibrations with its files and skips them here.
 * Returns how many named files are not in the list and how many calibrations the server refused.
 */
export async function applyConfig(cfg: AnalysisConfig, opts: { calibrate?: boolean } = {}): Promise<{ missing: number; calFailed: number }> {
  const s = useStore.getState()
  s.setFieldType(cfg.view.fieldType)
  s.setPrecision(cfg.view.precision)
  s.setOctaveWeighting(cfg.view.octaveWeighting)
  s.setLoudnessMethod(cfg.view.loudnessMethod)
  s.setBatchStats(cfg.batch.statistics)
  s.setSpectrogramParams(cfg.view.spectrogram)
  s.setSpectrumParams(cfg.view.spectrum)
  s.setEnvelopeParams(cfg.view.envelope)
  s.setBatchMetrics(cfg.batch.metrics)
  s.setBatchAnnoyance(cfg.batch.annoyance)
  s.setBatchLimits(cfg.batch.limits)
  s.setBatchTargets(readTargetSet(cfg.batch.targets))
  s.setBatchModels(cfg.batch.models)
  s.setViewMode(cfg.view.viewMode)
  s.setMetricKey(cfg.view.metricKey)

  // Per-file settings go to the files that have the same name; what the file does not mention stays as it is
  let calFailed = 0
  const names = new Set([...cfg.files.map(f => f.name), ...(cfg.compare.reference ? [cfg.compare.reference] : []), ...cfg.compare.others])
  for (const f of useStore.getState().files) {
    const fs = cfg.files.find(x => x.name === f.name)
    if (!fs) continue
    if (fs.calibration_mv_pa != null && opts.calibrate !== false) {
      try {
        await apiSetCalibration(s.sessionId, f.audio_id, fs.calibration_mv_pa, fs.fs_voltage)
        useStore.getState().setCalibration(f.audio_id, fs.calibration_mv_pa, fs.fs_voltage)
      } catch { calFailed++ }
    }
    if (fs.section) useStore.getState().setSection(f.audio_id, fs.section)
    if (fs.channels && f.channels > 1) useStore.getState().setChannelSel(f.audio_id, normalizeSel(fs.channels, f.channels))
  }
  // The comparison: the reference is selected and the other files are compared with it (those that are in the list)
  const st = useStore.getState()
  const idOf = (n: string) => st.files.find(f => f.name === n && f.role !== 'calibrator')?.audio_id
  const ref = cfg.compare.reference ? idOf(cfg.compare.reference) : undefined
  if (ref) st.selectFile(ref)
  st.setCompareIds(cfg.compare.others.map(idOf).filter((x): x is string => !!x))
  st.setDeltaMode(cfg.compare.delta)
  const missing = [...names].filter(n => !useStore.getState().files.some(f => f.name === n)).length
  return { missing, calFailed }
}
