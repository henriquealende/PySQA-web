export interface AudioFile {
  audio_id: string
  name: string
  sample_rate: number
  channels: number
  duration_s: number
  /** The calibration the server holds (only in the file list: GET /audio/list). */
  sensitivity_mv_pa?: number | null
  fs_voltage?: number | null
  /** The processing steps applied, first to last, as the server describes them (empty for an upload). */
  history?: string[]
  /** Set by the browser, never by the server. 'calibrator': a recording of an acoustic calibrator, not a file to analyse. */
  role?: 'calibrator'
}

export type ViewMode = 'normal' | 'spectrogram' | 'octave' | 'envelope' | 'orders'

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
  | 'level_laf'
  | 'level_las'
  | 'modulation_spectrum'
  | 'tonality_aures'
  | 'tonal_audibility'

export interface SpectrogramParams {
  nfft: number
  overlap: number
  window: string
  kaiser_beta: number
  cmap: string
  freq_scale: string
  fmax: number | null
  dyn_range: number
  channel?: number        // which of the channels shown: 0 = the first (default), 1 = the second
}

/** Order and RPM analysis (#45). Channels are channels of the file (from 0). */
export interface OrderParams {
  rpm_source: 'tacho' | 'sound'
  tacho_channel: number | null     // null: the last channel of the file
  ppr: number                      // tachometer pulses per revolution
  ref_order: number                // the order whose ridge gives the RPM (source 'sound')
  rpm_min: number
  rpm_max: number
  max_order: number
  order_resolution: number         // 1, 0.5, 0.25, 0.125 or 0.0625
  nfft: number
  fmax: number | null
  rpm_step: number | null          // null: automatic
  dyn_range: number
  cuts: string                     // orders to cut, comma-separated (also the orders the Vold-Kalman filter tracks)
  cmap: string
  vk_bandwidth: number             // Vold-Kalman -3 dB bandwidth (full width), Hz
  vk_poles: 1 | 2
  vk_joint: boolean                // extract the orders together (else one at a time)
}

/** Vold-Kalman order tracking (#45 stage 3): each order's RMS level every 10 ms and per RPM step (GET .../orders/vk). */
export interface VkData {
  t: number[]
  rpm: number[]
  rpm_axis: number[]
  rpm_step: number
  orders: { order: number; level_db: (number | null)[]; rpm_level_db: (number | null)[]; overall_db: number | null }[]
  total_db: (number | null)[]
  total_rpm_db: (number | null)[]
  bandwidth: number
  poles: number
  joint: boolean                   // the orders were extracted together
  sweeps: number                   // Gauss-Seidel sweeps of the joint extraction (1 when one at a time)
  converged: boolean
  edge_s: number
  unit: string
  calibrated: boolean
  section?: [number, number] | null
  channel_name?: string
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
  /** ISO 532-1 loudness (#162): the part between the digital silence at the ends that the statistics cover, in s. */
  sound_span?: [number, number]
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
  dbfs?: boolean                  // its sound levels are in dBFS (absent in results saved before #345)
  channelIndex?: number           // the same channel as a number from 0 (the API's)
  channel?: string                // the channel the metrics were computed on ("L", "R", "3"); only for a file with more than one channel
  raw?: Record<string, Partial<Record<BatchStat, number | null>>>
  [metric: string]: any
}
export interface BatchResult { rows: BatchRow[]; keys: string[]; skipped: BatchSkip[] }

export interface MetricResult {
  channel?: number                   // which channel of the file the metric was computed on (from 0); absent for a mono file
  channel_name?: string              // "L" / "R" for a stereo file, "3" ... for more channels
  global?: number
  calibrated?: boolean               // false: no microphone calibration, so full scale was taken as 1 Pa
  signal_warnings?: string[]         // DC, clipping or a file already weighted (#284), in the request language
  stats?: MetricStats
  precision?: TonalityPrecision      // set by Tonality ECMA-418-2: how it was calculated
  unit?: string
  x_axis?: number[]
  x_label?: string
  y_axis?: number[]
  y_label?: string
  t_label?: string                   // name of the quantity over time: "Loudness N(t)"
  plot_type?: 'bar_or_line' | 'bar' | 'line' | 'stem' | 'heatmap'
  x_scale?: 'log'                   // draw the frequency axis in log scale (TNR, PR, SII)
  prominent?: boolean[]             // TNR / PR: which of the tones are prominent
  max_tone_hz?: number | null       // TNR / PR: frequency of the largest tone (#145)
  prominent_any?: boolean           // TNR / PR: any tone passes the ECMA-74 criterion
  total_prominent?: number | null   // TNR / PR: energy sum of the prominent tones (the former global value)
  criterion?: { f: number[]; values: number[] }   // TNR / PR: the ECMA-74 Annex D criterion against frequency
  y_unit?: string                   // unit of y_axis when it is not the metric's (Aures tonality: level excess in dB)
  top_frame_s?: number              // Aures tonality: time of the most tonal frame, whose components the stem plot shows
  /** Tonal audibility ISO/TS 20065: the spectra averaged, how many had a tone, and the decisive tone of the most audible one */
  n_spectra?: number
  /** Binaural ECMA-418-2 loudness / roughness: the global value of each ear (the result itself is the combination) */
  ears?: { L: number; R: number }
  binaural?: boolean
  n_spectra_tonal?: number
  block_s?: number
  decisive?: { f: number; lt: number; lg: number; ls: number; av: number; dl: number; dfc: number; n_tones_band: number } | null
  time_data?: { t: number[]; values: number[] }
  threshold?: number
  threshold_label?: string
  /** Sound levels (level_laf / level_las): LAeq per interval, drawn as steps on the time plot */
  interval?: { t: number[]; values: (number | null)[]; seconds: number }
  /** Sound levels: single values in dB (null: silence) */
  levels?: Partial<Record<'laeq' | 'lceq' | 'lzeq' | 'lmax' | 'lmin' | 'lcpeak' | 'lzpeak' | 'sel' | 'l5' | 'l10' | 'l50' | 'l90' | 'l95', number | null>>
  time_weighting?: 'F' | 'S'
  /** Modulation spectrum: depth m per band (rows, band centre in Bark and Hz) and modulation frequency (columns); null = band left out */
  map?: { x: number[]; y: number[]; y_hz: number[]; z: (number | null)[][] }
  peak_fm_hz?: number
  band_peak_m?: number
  band_peak_fm_hz?: number | null
  band_peak_hz?: number | null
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
  stats_section?: [number, number] | null   // the section the statistics are of (#282); absent / null = the whole file
  amplitude: number[]
  peak?: number          // highest absolute sample of the whole file (full scale = 1)
  reduced?: boolean      // true: min and max of each bucket, interleaved (long signals)
  calibrated?: boolean   // amplitude is in Pa instead of full scale
  stats?: WaveStats | null
  channels?: { name: string; index?: number; amplitude: number[]; peak: number; stats?: WaveStats | null }[]   // the two channels shown
  channel?: number; channel_name?: string   // the (first) channel shown, for a file with more than one channel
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

/** How a long spectrum was cut to fewer points (#290): `mean` = power mean of each bucket of lines (PSD), `peak` = its largest line. */
export interface SpectrumReduction { kind: 'mean' | 'peak'; lines: number; points: number }

export interface SpectrumData {
  freqs: number[]
  magnitude_db: number[]  // first channel; when reduced, per bucket: the power mean (PSD) or the largest line (spectrum), see reduction
  reduction?: SpectrumReduction | null
  peak_freqs?: number[]   // reduced to the largest line: the frequency each value came from (#344)
  channels?: { name: string; index?: number; magnitude_db: number[]; peak_freqs?: number[] }[]   // the two channels shown, only when two are shown
  channel?: number; channel_name?: string
  calibrated?: boolean
  scaling?: 'spectrum' | 'psd'
  unit?: string                                            // dB SPL | dB re (20 µPa)²/Hz | dBFS | dBFS/Hz
  params?: SpectrumUsed
  section?: Section | null
}

export interface OctaveData {
  centres_hz: number[]
  levels_db: (number | null)[]
  channels?: { name: string; index?: number; levels_db: (number | null)[] }[]
  channel?: number; channel_name?: string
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
  channel?: number; channel_name?: string
}

export interface OrderData {
  rpm_curve: { t: number[]; rpm: number[] }
  rpm_info: { source: 'tacho' | 'sound'; tacho_channel?: number; tacho_channel_name?: string; ppr?: number; n_pulses?: number; n_dropped?: number
              ref_order?: number; rpm_min?: number; rpm_max?: number; strength_db?: number; at_edge?: number; jumps?: number
              sub?: Record<string, number>   // share of frames with a line at 1/m of the ridge as strong as it (#205)
              tacho_suggest?: number; tacho_suggest_name?: string }
  rpm_axis: number[]
  rpm_step: number
  rows_with_data: boolean[]
  freq_map: { f: number[]; level_db: (number | null)[][]; df: number }
  order_map: { order: number[]; level_db: (number | null)[][]; order_resolution: number; samples_per_rev: number; lowpass_hz: number }
  cuts: { order: number; level_db: (number | null)[] }[]
  max_order?: number
  max_order_raised?: [number, number]   // [asked, used]: a cut above the highest order raised it (#144)
  close_cuts?: [number, number][]     // pairs of cut orders less than 3 lines apart: each leaks into the other's cut
  overall_db: (number | null)[]
  z_min: number
  z_max: number
  unit: string
  calibrated: boolean
  section?: Section | null
  channel?: number; channel_name?: string
}

export interface EnvelopeData {
  reduced?: boolean
  t: number[]
  signal: number[]
  envelope: number[]
  f_env: number[]
  env_spec_db: number[]
  calibrated?: boolean                       // Pa and dB SPL when true (#291); full scale and dBFS otherwise
  unit?: 'Pa' | 'FS'; spec_unit?: 'dB SPL' | 'dBFS'
  channels?: { name: string; index?: number; signal: number[]; envelope: number[]; f_env: number[]; env_spec_db: number[] }[]
  channel?: number; channel_name?: string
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
    side_by_side?: number            // without the slot: how many run at the same time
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
  /** Statistic of each metric the model reads (absent: the global value). A model saved from the jury regression keeps the statistics it was fitted on. */
  stats?: Partial<Record<MetricKey, BatchStat>>
  on: boolean
}
