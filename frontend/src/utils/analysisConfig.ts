import type { BatchLimit, BatchModel, EnvelopeParams, FieldType, MetricKey, Section, SpectrogramParams, SpectrumParams, TonalityPrecision, ViewMode } from '../types'
import { BATCH_STATS } from '../types'
import { MAX_COMPARED_FILES } from './compare'
import type { BatchStat, LoudnessMethod } from '../types'
import { readTargetSet, targetsPayload, type TargetSet } from './targetSets'

/**
 * The analysis set-up written to a .json file so it can be repeated later: view, metric, field type, spectrogram and envelope
 * options, the batch (metrics, annoyance models, limits) and, per file name, the calibration (sensitivity and full-scale voltage) and the section.
 * Files are matched by name when the setup is loaded, because file ids change from one session to the next.
 */
export const CONFIG_APP = 'pysqa-web'
export const CONFIG_VERSION = 1

export interface FileSetup {
  name: string
  calibration_mv_pa: number | null
  /** Full-scale voltage of that calibration, in volts. Files saved before it existed have none, and mean 1 V. */
  fs_voltage: number
  section: Section | null
  /** The channel the metrics use and the channels the charts show (0-based). Absent: channel 0 and the first two. */
  channels?: { metric: number; view: number[] }
}

/** The comparison on screen, by file name (ids change between sessions): the reference A, the files compared with it (B, C ...) and the delta mode. */
export interface CompareSetup {
  reference: string | null
  others: string[]
  delta: boolean
}

export interface AnalysisConfig {
  app: typeof CONFIG_APP
  version: number
  saved_at: string
  view: {
    viewMode: ViewMode
    metricKey: MetricKey
    fieldType: FieldType
    precision: TonalityPrecision
    octaveWeighting: string
    loudnessMethod: LoudnessMethod
    spectrogram: SpectrogramParams
    spectrum: SpectrumParams
    envelope: EnvelopeParams
  }
  batch: {
    metrics: MetricKey[]
    annoyance: string[]
    limits: Record<string, BatchLimit>
    models: BatchModel[]
    statistics: Record<string, BatchStat>
    /** The applied target set (#402), as `targetsPayload` writes it; absent without one. */
    targets?: Record<string, unknown>
  }
  files: FileSetup[]
  compare: CompareSetup
  /** Set by parseConfig when the file named a removed metric and it was replaced: the interface tells the user once. Never written to a file. */
  migrated?: boolean
}

export type ConfigErrorCode = 'notJson' | 'notPysqa' | 'newer'

export class ConfigError extends Error {
  constructor(public code: ConfigErrorCode) { super(code) }
}

const VIEW_MODES: ViewMode[] = ['normal', 'spectrogram', 'octave', 'envelope', 'orders']
const METRICS: MetricKey[] = [
  'none', 'loudness_zwk', 'loudness_ecma', 'sharpness_din', 'roughness_dw', 'roughness_ecma', 'tonality_ecma', 'ipm',
  'sharpness_aures', 'sharpness_bismarck', 'sharpness_fastl', 'tnr_ecma', 'pr_ecma', 'sii_ansi', 'fluctuation_ecma',
  'level_laf', 'level_las', 'modulation_spectrum', 'tonality_aures', 'tonal_audibility',
]
/** How many metrics the app computes (the home page says it). */
export const METRIC_COUNT = METRICS.length - 1   // without 'none'
const ANNOYANCE = ['sil', 'zwk', 'more', 'di']

/** Metrics that were removed, and the one that replaces each. The in-house fluctuation strength (0.2.x) gave way to ECMA-418-2 clause 9 in 0.3.0. */
export const REMOVED_METRICS: Record<string, MetricKey> = { fluctuation_strength: 'fluctuation_ecma' }
const migrateKey = (k: unknown): unknown => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(REMOVED_METRICS, k) ? REMOVED_METRICS[k] : k)

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback)

export function buildConfig(s: {
  viewMode: ViewMode; metricKey: MetricKey; fieldType: FieldType; precision: TonalityPrecision; octaveWeighting: string
  spectrogramParams: SpectrogramParams; spectrumParams: SpectrumParams; envelopeParams: EnvelopeParams
  batchMetrics: MetricKey[]; batchAnnoyance: string[]; batchLimits: Record<string, BatchLimit>; batchModels: BatchModel[]
  loudnessMethod: LoudnessMethod; batchStats: Record<string, BatchStat>
  batchTargets?: TargetSet | null
  files: { audio_id: string; name: string; role?: 'calibrator' }[]
  calibrations: Record<string, number | null>; fsVoltages?: Record<string, number>; sections: Record<string, Section | undefined>
  channelSel?: Record<string, { metric: number; view: number[] }>
  selectedId?: string | null; compareIds?: string[]; deltaMode?: boolean
}): AnalysisConfig {
  const nameOf = (id: string | null | undefined) => s.files.find(f => f.audio_id === id)?.name ?? null
  return {
    app: CONFIG_APP,
    version: CONFIG_VERSION,
    saved_at: new Date().toISOString(),
    view: {
      viewMode: s.viewMode, metricKey: s.metricKey, fieldType: s.fieldType, precision: s.precision,
      octaveWeighting: s.octaveWeighting, spectrogram: s.spectrogramParams, spectrum: s.spectrumParams, envelope: s.envelopeParams,
      loudnessMethod: s.loudnessMethod,
    },
    batch: { metrics: s.batchMetrics, annoyance: s.batchAnnoyance, limits: s.batchLimits, models: s.batchModels, statistics: s.batchStats,
      ...(s.batchTargets ? { targets: targetsPayload(s.batchTargets) } : {}) },
    files: s.files.filter(f => f.role !== 'calibrator').map(f => ({      // a calibrator recording is not an analysis file
      name: f.name,
      calibration_mv_pa: s.calibrations[f.audio_id] ?? null,
      fs_voltage: s.calibrations[f.audio_id] != null ? (s.fsVoltages?.[f.audio_id] ?? 1) : 1,
      section: s.sections[f.audio_id] ?? null,
      ...(s.channelSel?.[f.audio_id] ? { channels: { metric: s.channelSel[f.audio_id].metric, view: [...s.channelSel[f.audio_id].view] } } : {}),
    })),
    compare: {
      reference: nameOf(s.selectedId),
      others: (s.compareIds ?? []).map(nameOf).filter((n): n is string => !!n),
      delta: !!s.deltaMode,
    },
  }
}

/** One user-defined Batch model, cleaned (setup files, project files and the models saved in an account); null when it is not one. */
export function parseModel(m: unknown, mig: (k: unknown) => unknown = migrateKey): BatchModel | null {
  if (!isObj(m) || typeof m.id !== 'string' || !m.id || typeof m.name !== 'string') return null
  const weights: BatchModel['weights'] = {}
  if (isObj(m.weights)) for (const [k0, w] of Object.entries(m.weights)) {
    const k = mig(k0) as string
    if (METRICS.includes(k as MetricKey) && k !== 'none' && num(w) != null && w !== 0 && !(k !== k0 && k in weights)) weights[k as MetricKey] = w as number
  }
  const stats: NonNullable<BatchModel['stats']> = {}
  if (isObj(m.stats)) for (const [k0, st] of Object.entries(m.stats)) {
    const k = mig(k0) as MetricKey
    if (k in weights && BATCH_STATS.includes(st as BatchStat) && st !== 'global') stats[k] = st as BatchStat
  }
  return {
    id: m.id.slice(0, 16), name: m.name.slice(0, 40), unit: typeof m.unit === 'string' ? m.unit.slice(0, 16) : '',
    intercept: num(m.intercept) ?? 0, weights, ...(Object.keys(stats).length ? { stats } : {}), on: m.on !== false,
  }
}

/** Reads and cleans a setup file: anything that is not valid is dropped, never trusted. Throws a ConfigError if it is not ours. */
export function parseConfig(text: string, current: { spectrogram: SpectrogramParams; spectrum: SpectrumParams; envelope: EnvelopeParams }): AnalysisConfig {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new ConfigError('notJson') }
  if (!isObj(raw) || raw.app !== CONFIG_APP) throw new ConfigError('notPysqa')
  if (typeof raw.version !== 'number' || raw.version > CONFIG_VERSION) throw new ConfigError('newer')

  const v = isObj(raw.view) ? raw.view : {}
  const sp = isObj(v.spectrogram) ? v.spectrogram : {}
  const en = isObj(v.envelope) ? v.envelope : {}
  const su = isObj(v.spectrum) ? v.spectrum : {}
  const b = isObj(raw.batch) ? raw.batch : {}
  let migrated = false
  const mig = (k: unknown): unknown => { const n = migrateKey(k); if (n !== k) migrated = true; return n }

  const spectrogram: SpectrogramParams = {
    ...current.spectrogram,
    ...(num(sp.nfft) != null && { nfft: num(sp.nfft)! }),
    ...(num(sp.overlap) != null && { overlap: num(sp.overlap)! }),
    ...(typeof sp.window === 'string' && { window: sp.window }),
    ...(num(sp.kaiser_beta) != null && { kaiser_beta: num(sp.kaiser_beta)! }),
    ...(typeof sp.cmap === 'string' && { cmap: sp.cmap }),
    ...(typeof sp.freq_scale === 'string' && { freq_scale: sp.freq_scale }),
    ...('fmax' in sp && { fmax: num(sp.fmax) }),
    ...(num(sp.dyn_range) != null && { dyn_range: num(sp.dyn_range)! }),
    ...(num(sp.channel) != null && { channel: num(sp.channel)! }),
  }
  const spectrum: SpectrumParams = {
    ...current.spectrum,
    ...(su.scaling === 'spectrum' || su.scaling === 'psd' ? { scaling: su.scaling as SpectrumParams['scaling'] } : {}),
    ...('nperseg' in su && (su.nperseg === null || (num(su.nperseg) != null && num(su.nperseg)! >= 0)) && { nperseg: num(su.nperseg) }),
    ...(num(su.overlap) != null && num(su.overlap)! >= 0 && num(su.overlap)! < 96 && { overlap: num(su.overlap)! }),
    ...(typeof su.window === 'string' && ['hann', 'hamming', 'blackman', 'flattop', 'rect'].includes(su.window) && { window: su.window }),
  }
  const envelope: EnvelopeParams = {
    ...current.envelope,
    ...(num(en.smoothing_ms) != null && { smoothing_ms: num(en.smoothing_ms)! }),
    ...('lpf_hz' in en && { lpf_hz: num(en.lpf_hz) }),
  }

  const limits: Record<string, BatchLimit> = {}
  if (isObj(b.limits)) {
    for (const [k0, l] of Object.entries(b.limits)) {
      if (!isObj(l)) continue
      const k = mig(k0) as string
      if (k !== k0 && k in limits) continue                  // the replacement already has its own limit: keep it
      const min = num(l.min), max = num(l.max)
      if (min != null || max != null) limits[k] = { min, max }
    }
  }

  const models: BatchModel[] = []
  if (Array.isArray(b.models)) {
    for (const m of b.models.slice(0, 20)) {
      const model = parseModel(m, mig)
      if (model) models.push(model)
    }
  }

  const statistics: Record<string, BatchStat> = {}
  if (isObj(b.statistics)) {
    for (const [k0, st] of Object.entries(b.statistics)) {
      const k = mig(k0) as string
      if (METRICS.includes(k as MetricKey) && BATCH_STATS.includes(st as BatchStat) && !(k !== k0 && k in statistics)) statistics[k] = st as BatchStat
    }
  }

  const targets = readTargetSet(b.targets)      // checked like a file of targets; an unreadable one is left out

  const files: FileSetup[] = []
  if (Array.isArray(raw.files)) {
    for (const f of raw.files) {
      if (!isObj(f) || typeof f.name !== 'string') continue
      const cal = num(f.calibration_mv_pa)
      const fsv = num(f.fs_voltage)       // absent in files saved before the voltage was kept: 1 V
      const sec = Array.isArray(f.section) && f.section.length === 2 && num(f.section[0]) != null && num(f.section[1]) != null
        && f.section[1] > f.section[0] ? [f.section[0], f.section[1]] as Section : null
      const ch = isObj(f.channels) ? f.channels : null
      const isIdx = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < 1024
      const view = ch && Array.isArray(ch.view) ? [...new Set(ch.view.filter(isIdx))].slice(0, 2) : []
      const channels = ch && isIdx(ch.metric) && view.length ? { metric: ch.metric, view } : undefined      // a file with fewer channels is corrected when it is applied
      files.push({ name: f.name, calibration_mv_pa: cal != null && cal > 0 ? cal : null, fs_voltage: fsv != null && fsv > 0 ? fsv : 1, section: sec, ...(channels ? { channels } : {}) })
    }
  }

  // The files compared with A. Files saved before the comparison of several files had at most one ("compareName"/"compare" as a name): a list of one.
  const cmp = isObj(raw.compare) ? raw.compare : {}
  const legacy = [v.compareName, v.compare, raw.compare].find((x): x is string => typeof x === 'string' && x !== '')
  const names: string[] = Array.isArray(cmp.others) ? cmp.others.filter((n: unknown): n is string => typeof n === 'string' && n !== '') : legacy ? [legacy] : []
  const reference = typeof cmp.reference === 'string' && cmp.reference ? cmp.reference : null
  const others = [...new Set(names)].filter(n => n !== reference).slice(0, MAX_COMPARED_FILES - 1)

  return {
    app: CONFIG_APP,
    version: raw.version,
    saved_at: typeof raw.saved_at === 'string' ? raw.saved_at : '',
    view: {
      viewMode: oneOf(v.viewMode, VIEW_MODES, 'normal'),
      metricKey: oneOf(mig(v.metricKey), METRICS, 'none'),
      fieldType: oneOf(v.fieldType, ['free', 'diffuse'] as const, 'free'),
      precision: oneOf(v.precision, ['exact', 'fast'] as const, 'exact'),
      octaveWeighting: oneOf(v.octaveWeighting, ['Z', 'A'] as const, 'Z'),
      loudnessMethod: oneOf(v.loudnessMethod, ['stationary', 'timevarying'] as const, 'timevarying'),
      spectrogram,
      spectrum,
      envelope,
    },
    batch: {
      metrics: Array.isArray(b.metrics)
        ? [...new Set(b.metrics.map(mig))].filter((k: unknown): k is MetricKey => METRICS.includes(k as MetricKey) && k !== 'none')
        : [],
      annoyance: Array.isArray(b.annoyance) ? b.annoyance.filter((k: unknown): k is string => ANNOYANCE.includes(k as string)) : [],
      limits,
      models,
      statistics,
      ...(targets ? { targets: targetsPayload(targets) } : {}),
    },
    files,
    compare: { reference, others, delta: cmp.delta === true },
    ...(migrated ? { migrated: true } : {}),
  }
}
