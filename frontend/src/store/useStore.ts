import { TAB_START, openMetrics, openProcess, openViews, showMetric, showView, type TabState } from '../utils/ppTabs'
import { create } from 'zustand'
import type { TargetSet } from '../utils/targetSets'
import { AudioFile, ViewMode, MetricKey, FieldType, TonalityPrecision, Section, SpectrogramParams, OrderParams, SpectrumParams, EnvelopeParams, BatchLimit, BatchModel, BatchResult } from '../types'
import type { LoudnessMethod, BatchStat } from '../types'
import { forgetSession, recordChannels, recordSensors } from '../api/recovery'
import { currentUses, type SensorSnapshot, type SensorUse } from '../utils/sensors'
import { clearViewCache } from '../api/viewCache'
import { isAnalysis } from '../utils/fileRoles'
import { MAX_COMPARED_FILES } from '../utils/compare'
import type { ChannelSel } from '../utils/channels'
import type { BatchJury } from '../pages/Batch/jury'

export const DEFAULT_ORDERS: OrderParams = {
  rpm_source: 'sound', tacho_channel: null, ppr: 1, ref_order: 1, rpm_min: 500, rpm_max: 6000,
  max_order: 20, order_resolution: 0.125, nfft: 4096, fmax: null, rpm_step: null, dyn_range: 80, cuts: '1, 2', cmap: 'magma',
  vk_bandwidth: 5, vk_poles: 2, vk_joint: true,
}

const DEFAULT_SPECTROGRAM: SpectrogramParams = {
  nfft: 2048,
  overlap: 75,
  window: 'hann',
  kaiser_beta: 14,
  cmap: 'magma',
  freq_scale: 'log',
  fmax: null,
  dyn_range: 90,
}

export const DEFAULT_SPECTRUM: SpectrumParams = {
  scaling: 'spectrum',
  nperseg: null,
  overlap: 50,
  window: 'hann',
}

const DEFAULT_ENVELOPE: EnvelopeParams = {
  smoothing_ms: 0,
  lpf_hz: null,
}

interface AppState extends TabState {
  sessionId: string
  files: AudioFile[]
  selectedId: string | null
  compareIds: string[]                          // the files compared with the selected one (A): B, C ... in the order they were ticked; never contains selectedId
  deltaMode: boolean                            // plot every compared file minus A in the spectrum, 1/3-octave and metric views
  fieldType: FieldType
  precision: TonalityPrecision
  binaural: boolean                              // ECMA-418-2 loudness / roughness of a file with 2+ channels: channels 1 and 2 as the two ears, combined
  octaveWeighting: string
  loudnessMethod: LoudnessMethod                  // headline of the ISO 532-1 loudness: stationary N or N5 (time-varying)
  spectrogramParams: SpectrogramParams
  orderParams: OrderParams
  orderSplits: Record<string, { order: number | null; audio_id: string }[]>   // Orders view, metrics of the orders (#45 stage 5): the files each extraction made, by its settings
  orderMetric: MetricKey        // the metric of the Orders view's Metric x RPM chart (#45 stage 2): its own, since the sidebar metric opens the metric view
  spectrumParams: SpectrumParams
  envelopeParams: EnvelopeParams
  calibrations: Record<string, number | null>  // audio_id → sensitivity_mv_pa
  fsVoltages: Record<string, number>            // audio_id → full-scale voltage of its calibration (absent: 1 V)
  calibrateNew: { sensitivityMvPa: number; fsVoltage: number; sensor?: SensorSnapshot } | null   // applied to the files uploaded from now on (this session only)
  sensorUses: Record<string, SensorUse[]>       // audio_id → copies of the sensors its calibration came from (#401)
  sections: Record<string, Section | undefined> // audio_id → the part of the file every analysis looks at
  channelSel: Record<string, ChannelSel>        // audio_id → the channel the metrics use and the channels the charts show (absent: channel 0, first two)
  resultCardOpen: boolean | null                  // the user's choice for the result card (null: not chosen, so open on a desktop and folded on a phone)
  batchEnabled: boolean
  batchMetrics: MetricKey[]                       // metrics ticked in the batch
  batchStats: Record<string, BatchStat>           // statistic shown by a batch column (absent: defaultBatchStat)
  batchAnnoyance: string[]                        // annoyance models ticked in the batch
  batchLimits: Record<string, BatchLimit>         // pass/fail limit per batch column
  batchTargets: TargetSet | null                  // the target set applied to the limits (#402): a copy, the saved one may change
  setBatchTargets: (s: TargetSet | null) => void
  batchModels: BatchModel[]                       // user-defined indices (weights on the metrics)
  batchResult: BatchResult | null                 // the last batch run: kept while the user visits other pages
  batchChecked: string[] | null                   // files ticked on the Batch page (null: all of them)
  batchJury: BatchJury | null                     // listening test scores as a Batch column (issue #27), this session only
  batchPredictors: string[]                       // metric columns the jury regression uses
  isLoading: boolean
  loadingMessage: string
  audioIsPlaying: boolean
  audioDuration: number
  restore: { done: number; total: number } | null   // files being put back after the server forgot them
  serverWaking: boolean                              // the server is not answering: a cold start
  daqState: 'idle' | 'monitoring' | 'recording'      // is the microphone in use on the Data Acquisition page?
  daqUnsaved: boolean                                // a take that a reload would lose (#381)

  setFiles: (files: AudioFile[]) => void
  addFiles: (files: AudioFile[]) => void
  removeFile: (id: string) => void
  selectFile: (id: string | null) => void
  setCompareIds: (ids: string[]) => void
  toggleCompare: (id: string) => void
  setCompareId: (id: string | null) => void       // one compared file (or none)
  setDeltaMode: (v: boolean) => void
  setViewMode: (m: ViewMode) => void
  setMetricKey: (k: MetricKey) => void
  openViews: () => void                         // the two tabs: each comes back to what it showed last
  openMetrics: () => void
  openProcess: () => void
  setFieldType: (t: FieldType) => void
  setPrecision: (p: TonalityPrecision) => void
  setBinaural: (v: boolean) => void
  setOctaveWeighting: (w: string) => void
  setLoudnessMethod: (m: LoudnessMethod) => void
  setBatchStats: (s: Record<string, BatchStat>) => void
  setBatchStat: (metric: string, stat: BatchStat) => void
  setSpectrogramParams: (p: Partial<SpectrogramParams>) => void
  setOrderParams: (p: Partial<OrderParams>) => void
  setOrderMetric: (k: MetricKey) => void
  setOrderSplit: (key: string, parts: { order: number | null; audio_id: string }[]) => void
  setSpectrumParams: (p: Partial<SpectrumParams>) => void
  setEnvelopeParams: (p: Partial<EnvelopeParams>) => void
  setCalibration: (audioId: string, mVPa: number | null, fsVoltage?: number) => void
  setSensorUses: (audioId: string, uses: SensorUse[]) => void
  copySensorUses: (fromId: string, toId: string) => void      // a processed file takes its parent's calibration and sensors
  setCalibrateNew: (c: { sensitivityMvPa: number; fsVoltage: number } | null) => void
  setSection: (audioId: string, section: Section | null) => void
  setChannelSel: (audioId: string, sel: ChannelSel | null) => void
  setResultCardOpen: (v: boolean) => void
  setFileRole: (audioId: string, role: AudioFile['role']) => void
  setBatchEnabled: (v: boolean) => void
  setBatchMetrics: (m: MetricKey[]) => void
  setBatchAnnoyance: (a: string[]) => void
  setBatchLimits: (l: Record<string, BatchLimit>) => void
  setBatchModels: (m: BatchModel[]) => void
  setBatchResult: (r: BatchResult | null) => void
  setBatchChecked: (ids: string[] | null) => void
  setBatchJury: (j: BatchJury | null) => void
  setBatchPredictors: (keys: string[]) => void
  setBatchLimit: (key: string, patch: Partial<BatchLimit>) => void
  setLoading: (v: boolean, msg?: string) => void
  setAudioPlayback: (isPlaying: boolean, duration: number) => void
  clearSession: () => void
  hydrate: (files: AudioFile[], calibrations: Record<string, number | null>, fsVoltages?: Record<string, number>, roles?: Record<string, AudioFile['role']>, channelSel?: Record<string, ChannelSel>, sensorUses?: Record<string, SensorUse[]>) => void
  setRestore: (r: { done: number; total: number } | null) => void
  setServerWaking: (v: boolean) => void
  setDaqState: (s: 'idle' | 'monitoring' | 'recording') => void
  setDaqUnsaved: (v: boolean) => void
}

// Stable session ID per tab — persists across hot-reloads in dev
const SESSION_ID = (() => {
  const k = 'pysqa_session_id'
  let id = sessionStorage.getItem(k)
  if (!id) { id = crypto.randomUUID(); sessionStorage.setItem(k, id) }
  return id
})()

export const useStore = create<AppState>((set, get) => ({
  sessionId: SESSION_ID,
  files: [],
  selectedId: null,
  compareIds: [],
  deltaMode: false,
  ...TAB_START,
  fieldType: 'free',
  precision: 'exact',
  binaural: false,
  octaveWeighting: 'Z',
  loudnessMethod: 'timevarying',
  batchStats: {},
  spectrogramParams: DEFAULT_SPECTROGRAM,
  orderParams: DEFAULT_ORDERS,
  orderMetric: 'loudness_zwk',
  orderSplits: {},
  spectrumParams: DEFAULT_SPECTRUM,
  envelopeParams: DEFAULT_ENVELOPE,
  calibrations: {},
  fsVoltages: {},
  calibrateNew: null,
  sensorUses: {},
  sections: {},
  channelSel: {},
  resultCardOpen: null,
  batchEnabled: false,
  batchMetrics: ['loudness_zwk', 'sharpness_din'],
  batchAnnoyance: [],
  batchLimits: {},
  batchTargets: null,
  batchModels: [],
  batchResult: null,
  batchChecked: null,
  batchJury: null,
  batchPredictors: [],
  isLoading: false,
  loadingMessage: '',
  audioIsPlaying: false,
  audioDuration: 0,
  restore: null,
  serverWaking: false,
  daqState: 'idle',
  daqUnsaved: false,

  setFiles: (files) => set({ files }),
  addFiles: (incoming) => set((s) => {
    const ids = new Set(s.files.map((f) => f.audio_id))
    const fresh = incoming.filter((f) => !ids.has(f.audio_id))
    const next = [...s.files, ...fresh]
    return { files: next, selectedId: s.selectedId ?? (next.find(isAnalysis)?.audio_id ?? null) }   // a calibrator recording is never the file on screen
  }),
  removeFile: (id) => set((s) => {
    const files = s.files.filter((f) => f.audio_id !== id)
    const selectedId = s.selectedId === id ? (files.find(isAnalysis)?.audio_id ?? null) : s.selectedId
    const compareIds = s.compareIds.filter((c) => c !== id)
    const sections = { ...s.sections }
    delete sections[id]
    const channelSel = { ...s.channelSel }
    delete channelSel[id]
    return { files, selectedId, compareIds: compareIds.filter((c) => c !== selectedId), sections, channelSel }
  }),
  // A compared file that becomes the reference trades places with it: the comparison stays (it cannot be compared with itself)
  selectFile: (id) => set((s) => ({ selectedId: id, compareIds: s.compareIds.flatMap((c) => (c !== id ? [c] : s.selectedId && s.selectedId !== id ? [s.selectedId] : [])) })),
  setCompareIds: (ids) => set((s) => ({ compareIds: [...new Set(ids)].filter((c) => c !== s.selectedId && s.files.some((f) => f.audio_id === c && isAnalysis(f))).slice(0, MAX_COMPARED_FILES - 1) })),
  toggleCompare: (id) => set((s) => {
    if (id === s.selectedId) return s
    if (s.compareIds.includes(id)) return { compareIds: s.compareIds.filter((c) => c !== id) }
    return s.compareIds.length >= MAX_COMPARED_FILES - 1 ? s : { compareIds: [...s.compareIds, id] }
  }),
  setCompareId: (id) => set((s) => ({ compareIds: id && id !== s.selectedId ? [id] : [] })),
  setDeltaMode: (deltaMode) => set({ deltaMode }),

  setViewMode: (viewMode) => set(showView(viewMode)),
  setMetricKey: (metricKey) => set((s) => showMetric(s, metricKey)),
  openViews: () => set(openViews),
  openMetrics: () => set(openMetrics),
  openProcess: () => set(openProcess()),
  setFieldType: (fieldType) => set({ fieldType }),
  setPrecision: (precision) => set({ precision }),
  setBinaural: (binaural) => set({ binaural }),
  setOctaveWeighting: (octaveWeighting) => set({ octaveWeighting }),
  setLoudnessMethod: (loudnessMethod) => set({ loudnessMethod }),
  setBatchStats: (batchStats) => set({ batchStats }),
  setBatchStat: (metric, stat) => set((s) => ({ batchStats: { ...s.batchStats, [metric]: stat } })),
  setSpectrogramParams: (p) => set((s) => ({ spectrogramParams: { ...s.spectrogramParams, ...p } })),
  setOrderParams: (p) => set((s) => ({ orderParams: { ...s.orderParams, ...p } })),
  setOrderMetric: (orderMetric) => set({ orderMetric }),
  setOrderSplit: (key, parts) => set((s) => ({ orderSplits: { ...s.orderSplits, [key]: parts } })),
  setSpectrumParams: (p) => set((s) => ({ spectrumParams: { ...s.spectrumParams, ...p } })),
  setEnvelopeParams: (p) => set((s) => ({ envelopeParams: { ...s.envelopeParams, ...p } })),
  setCalibration: (audioId, mVPa, fsVoltage = 1) => {
    set((s) => ({
      calibrations: { ...s.calibrations, [audioId]: mVPa },
      fsVoltages: { ...s.fsVoltages, [audioId]: mVPa == null ? 1 : fsVoltage },
    }))
    // a sensor whose value was not used is not kept with the file (#401)
    const had = get().sensorUses[audioId]
    if (had && currentUses(had, mVPa, fsVoltage).length !== had.length) get().setSensorUses(audioId, currentUses(had, mVPa, fsVoltage))
  },
  setSensorUses: (audioId, uses) => {
    set((s) => {
      const sensorUses = { ...s.sensorUses }
      if (uses.length) sensorUses[audioId] = uses
      else delete sensorUses[audioId]
      return { sensorUses }
    })
    void recordSensors(get().sessionId, audioId, uses)        // this browser's copy keeps them through a reload
  },
  copySensorUses: (fromId, toId) => {
    const uses = currentUses(get().sensorUses[fromId], get().calibrations[toId], get().fsVoltages[toId] ?? 1)
    if (uses.length) get().setSensorUses(toId, uses)
  },
  setCalibrateNew: (calibrateNew) => set({ calibrateNew }),
  setSection: (audioId, section) => set((s) => {
    const prev = s.sections[audioId]
    if (!section && !prev) return s
    if (section && prev && prev[0] === section[0] && prev[1] === section[1]) return s
    const sections = { ...s.sections }
    if (section) sections[audioId] = section
    else delete sections[audioId]
    return { sections }
  }),
  setChannelSel: (audioId, sel) => set((s) => {
    const channelSel = { ...s.channelSel }
    if (sel) channelSel[audioId] = sel
    else if (audioId in channelSel) delete channelSel[audioId]
    else return s
    void recordChannels(s.sessionId, audioId, sel)       // this browser's copy keeps the choice through a reload
    return { channelSel }
  }),
  setResultCardOpen: (resultCardOpen) => set({ resultCardOpen }),
  setFileRole: (audioId, role) => set((s) => ({ files: s.files.map((f) => (f.audio_id === audioId ? { ...f, role } : f)) })),
  setBatchEnabled: (batchEnabled) => set({ batchEnabled }),
  setBatchMetrics: (batchMetrics) => set({ batchMetrics }),
  setBatchAnnoyance: (batchAnnoyance) => set({ batchAnnoyance }),
  setBatchLimits: (batchLimits) => set({ batchLimits }),
  setBatchTargets: (batchTargets) => set({ batchTargets }),
  setBatchModels: (batchModels) => set({ batchModels }),
  setBatchResult: (batchResult) => set({ batchResult }),
  setBatchChecked: (batchChecked) => set({ batchChecked }),
  setBatchJury: (batchJury) => set({ batchJury }),
  setBatchPredictors: (batchPredictors) => set({ batchPredictors }),
  setBatchLimit: (key, patch) => set((s) => {
    const prev = s.batchLimits[key]
    const next: BatchLimit = { min: prev?.min ?? null, max: prev?.max ?? null, ...patch }
    const batchLimits = { ...s.batchLimits }
    if (next.min == null && next.max == null) delete batchLimits[key]
    else batchLimits[key] = next
    return { batchLimits }
  }),
  setLoading: (isLoading, loadingMessage = '') => set({ isLoading, loadingMessage }),
  setAudioPlayback: (audioIsPlaying, audioDuration) => set({ audioIsPlaying, audioDuration }),
  clearSession: () => {
    void forgetSession(get().sessionId)     // also drop this browser's copy, or it would be restored again
    clearViewCache()
    set({ files: [], selectedId: null, compareIds: [], calibrations: {}, fsVoltages: {}, calibrateNew: null, sensorUses: {}, sections: {}, channelSel: {} })
  },
  // After a reload: the files the server (or this browser's copy) still has, with their calibrations
  hydrate: (incoming, calibrations, fsVoltages = {}, roles = {}, channelSel = {}, sensorUses = {}) => set((s) => {
    const ids = new Set(incoming.map((f) => f.audio_id))
    const files = [...incoming.map((f) => (roles[f.audio_id] ? { ...f, role: roles[f.audio_id] } : f)), ...s.files.filter((f) => !ids.has(f.audio_id))]
    return {
      files,
      selectedId: s.selectedId ?? files.find(isAnalysis)?.audio_id ?? null,
      calibrations: { ...calibrations, ...s.calibrations },
      fsVoltages: { ...fsVoltages, ...s.fsVoltages },
      channelSel: { ...channelSel, ...s.channelSel },
      sensorUses: { ...sensorUses, ...s.sensorUses },
    }
  }),
  setRestore: (restore) => set({ restore }),
  setServerWaking: (serverWaking) => set({ serverWaking }),
  setDaqState: (daqState) => set({ daqState }),
  setDaqUnsaved: (daqUnsaved) => set({ daqUnsaved }),
}))
