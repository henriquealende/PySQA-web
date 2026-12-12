export interface AudioFile {
  audio_id: string
  name: string
  sample_rate: number
  channels: number
  duration_s: number
  /** Set by the browser, never by the server. 'calibrator': a recording of an acoustic calibrator, not a file to analyse. */
  role?: 'calibrator'
}

export type ViewMode = 'normal' | 'spectrogram' | 'octave' | 'envelope'

export type FieldType = 'free' | 'diffuse'
/** Tonality ECMA-418-2: the exact calculation, or a faster one that is a little approximate. */
export type TonalityPrecision = 'exact' | 'fast'

/** The part of a file to analyse, [start, end] in seconds; no section means the whole file. */
export type Section = [number, number]

export type MetricKey =
  | 'none'
  | 'loudness_zwk'
  | 'loudness_ecma'
  | 'sharpness_din'
  | 'roughness_dw'
  | 'roughness_ecma'
  | 'tonality_ecma'
  | 'ipm'
  | 'sharpness_aures'
  | 'sharpness_bismarck'
  | 'sharpness_fastl'
  | 'tnr_ecma'
  | 'pr_ecma'
  | 'sii_ansi'
  | 'fluctuation_ecma'

export interface SpectrogramParams {
  nfft: number
  overlap: number
  window: string
  kaiser_beta: number
  cmap: string
  freq_scale: string
  fmax: number | null
  dyn_range: number
  channel?: number        // 0 = left (default), 1 = right
}

export interface EnvelopeParams {
  smoothing_ms: number
  lpf_hz: number | null
}

/** Statistics of a metric over time (N5 = value exceeded in 5 % of the time). */
export interface MetricStats {
  n: number
  mean: number
  std: number
  min: number
  max: number
  t_min: number
  t_max: number
  duration_s: number
  exceeded: Record<'5' | '10' | '50' | '90' | '95', number>
}

/** How the headline number of the ISO 532-1 loudness is chosen: the stationary N, or N5 of the time-varying loudness. */
export type LoudnessMethod = 'stationary' | 'timevarying'

/** The statistic of a metric that a Batch column shows: the global value, or the value exceeded in 5 % / 10 % of the time, or the maximum. */
export type BatchStat = 'global' | 'n5' | 'n10' | 'max'
export const BATCH_STATS: BatchStat[] = ['global', 'n5', 'n10', 'max']
/** Default of each column: the global value, except the ISO 532-1 loudness, for which ISO 532-1 recommends N5 for time-varying sounds. */
export const defaultBatchStat = (metric: string): BatchStat => (metric === 'loudness_zwk' ? 'n5' : 'global')

/** A batch calculation that gave no value (refused to protect the server, or failed). */
export interface BatchSkip { audio_id?: string; name: string; metric: string; reason: string; failed?: boolean }
/** What a batch run produced: one row per file, with every statistic of each metric kept in `raw` (so a column can be switched without computing again). */
export interface BatchRow {
  audio_id: string
  name: string
  section: Section | null
  calSens: number | null
  uncalibrated: boolean
  raw?: Record<string, Partial<Record<BatchStat, number | null>>>
  [metric: string]: any
}
export interface BatchResult { rows: BatchRow[]; keys: string[]; skipped: BatchSkip[] }

export interface MetricResult {
  global?: number
  calibrated?: boolean               // false: no microphone calibration, so full scale was taken as 1 Pa
  stats?: MetricStats
  precision?: TonalityPrecision      // set by Tonality ECMA-418-2: how it was calculated
  unit?: string
  x_axis?: number[]
  x_label?: string
  y_axis?: number[]
  y_label?: string
  t_label?: string                   // name of the quantity over time: "Loudness N(t)"
  plot_type?: 'bar_or_line' | 'bar' | 'line' | 'stem'
  x_scale?: 'log'                   // draw the frequency axis in log scale (TNR, PR, SII)
  prominent?: boolean[]             // TNR / PR: which of the tones are prominent
  time_data?: { t: number[]; values: number[] }
  threshold?: number
  threshold_label?: string
  error?: string
  requires?: string
  section?: Section | null
}

/** Samples of the whole file (Pa when calibrated, full scale otherwise) and, when calibrated, levels in dB re 20 µPa (null: silence). */
export interface WaveStats {
  mean: number
  std: number
  min: number
  max: number
  levels: { lzeq: number | null; laeq: number | null; lzmax: number | null; lamax: number | null; lpeak: number | null } | null
}

export interface WaveformData {
  t: number[]
  amplitude: number[]
  peak?: number          // highest absolute sample of the whole file (full scale = 1)
  reduced?: boolean      // true: min and max of each bucket, interleaved (long signals)
  calibrated?: boolean   // amplitude is in Pa instead of full scale
  stats?: WaveStats | null
  channels?: { name: string; amplitude: number[]; peak: number; stats?: WaveStats | null }[]   // left and right of a file with two channels
  duration_s: number
  sample_rate: number
}

/** How the spectrum is estimated: Welch average of windowed blocks, scaled as the level of each line or as a density. */
export interface SpectrumParams {
  scaling: 'spectrum' | 'psd'        // RMS level per line (dB SPL / dBFS) or power spectral density (dB re (20 µPa)²/Hz / dBFS/Hz)
  nperseg: number | null             // block size in samples; 0 = the whole file in one FFT; null = automatic (8192 at 48 kHz)
  overlap: number                    // percent
  window: string                     // hann | hamming | blackman | flattop | rect
}

/** What the server actually used for a spectrum (its caption and its export). */
export interface SpectrumUsed {
  fs: number; nperseg: number; single_block: boolean; df_hz: number; n_averages: number
  overlap_pct: number; window: string; scaling: 'spectrum' | 'psd'; enbw_hz: number
}

export interface SpectrumData {
  freqs: number[]
  magnitude_db: number[]  // first channel; per-bucket peak when the spectrum was reduced for plotting
  channels?: { name: string; magnitude_db: number[] }[]   // left and right, only for a file with two or more channels
  calibrated?: boolean
  scaling?: 'spectrum' | 'psd'
  unit?: string                                            // dB SPL | dB re (20 µPa)²/Hz | dBFS | dBFS/Hz
  params?: SpectrumUsed
  section?: Section | null
}

export interface OctaveData {
  centres_hz: number[]
  levels_db: (number | null)[]
  channels?: { name: string; levels_db: (number | null)[] }[]
  calibrated?: boolean
  section?: Section | null
}

export interface SpectrogramData {
  t: number[]
  f: number[]
  power_db: number[][]
  z_min: number
  z_max: number
  calibrated?: boolean
  unit?: string          // dB SPL (calibrated) or dBFS: the level of the RMS value of each line, as in the spectrum
  reduced?: boolean      // the time axis was reduced: each column is the per-frequency maximum of a group of frames
  cmap?: string
  freq_scale?: string
  section?: Section | null
}

export interface EnvelopeData {
  reduced?: boolean
  t: number[]
  signal: number[]
  envelope: number[]
  f_env: number[]
  env_spec_db: number[]
  channels?: { name: string; signal: number[]; envelope: number[]; f_env: number[]; env_spec_db: number[] }[]
  section?: Section | null
}

/** What /api/health says about the compute queue and how long calculations usually take. */
export interface ServerLoad {
  heavy?: {
    tracked: boolean
    running_job: string | null
    running_kind: string | null
    running_for_s: number | null
    queue: string[]
  }
  timing_s_per_audio_s?: Record<string, number>
}

/** A pass/fail limit of a batch column; a side left null is not checked. */
export interface BatchLimit {
  min: number | null
  max: number | null
}

/** A user-defined index for the batch: intercept + Σ weight · global value of each metric. */
export interface BatchModel {
  id: string
  name: string
  unit: string
  intercept: number
  weights: Partial<Record<MetricKey, number>>
  on: boolean
}
