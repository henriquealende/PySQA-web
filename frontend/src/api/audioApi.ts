import { AudioFile, WaveformData, SpectrumData, SpectrumParams, SpectrogramData, OrderData, OrderParams, VkData, OctaveData, EnvelopeData, MetricResult, MetricKey, Section, ServerLoad, SpectrogramParams, EnvelopeParams, FieldType, TonalityPrecision } from '../types'
import { apiFetch, checkResponse, isNetworkError, newClientId, SessionExpiredError, waitForServer, watched } from './http'
import { t } from '../i18n'
import * as recovery from './recovery'
import { useStore } from '../store/useStore'
import { logEvent } from '../store/useEventLog'
import { cachedFetch, cachedValues, invalidateAudio, seedCache } from './viewCache'
import { binauralFor, metricChannel, selOf, viewParams } from '../utils/channelState'

export { SessionExpiredError }
export { isAbort } from './viewCache'

const BASE = '/api/audio'

/** `role` 'calibrator': the files are recordings of an acoustic calibrator (kept apart from the analysis files, also after a restore). */
export async function uploadFiles(sessionId: string, files: File[], role?: 'calibrator'): Promise<AudioFile[]> {
  const ids = files.map(() => newClientId())      // the browser names what it uploads, so a restore can reuse the ids
  const form = new FormData()
  form.append('session_id', sessionId)
  ids.forEach((id) => form.append('audio_ids', id))
  files.forEach((f) => form.append('files', f))
  let res: Response
  try {
    res = await apiFetch(sessionId, `${BASE}/upload`, { method: 'POST', body: form }, false)
  } catch (e) {
    // The connection dropped before an answer (Safari: "Load failed"): the server may be restarting after an update or waking up.
    // Wait for it and send once more, with the same ids (a file that did arrive is simply replaced).
    if (!isNetworkError(e)) throw e
    logEvent('warn', `upload: ${(e as Error).message}; waiting for the server and sending again`)
    if (!(await waitForServer())) throw new Error(t('pp.page.uploadNoAnswer'))
    try {
      res = await apiFetch(sessionId, `${BASE}/upload`, { method: 'POST', body: form }, false)
    } catch (e2) {
      if (isNetworkError(e2)) throw new Error(t('pp.page.uploadNoAnswer'))
      throw e2
    }
  }
  await checkResponse(res)
  const uploaded: AudioFile[] = (await res.json()).map((u: AudioFile) => (role ? { ...u, role } : u))
  // Keep a copy in this browser so the file can be put back if the server forgets it
  await Promise.all(uploaded.map((u, i) => recovery.recordUpload(sessionId, u, files[i], role)))
  return uploaded
}

export async function deleteAudio(sessionId: string, audioId: string): Promise<void> {
  await watched(() => fetch(`${BASE}/${sessionId}/${audioId}`, { method: 'DELETE' }))
  invalidateAudio(audioId)
  await recovery.recordDelete(sessionId, audioId)
}

/** What is played: the file as stored; a file with more than two channels is played as the one or two channels the charts show. */
export function getStreamUrl(sessionId: string, audioId: string): string {
  const sel = selOf(audioId)
  const n = useStore.getState().files.find((f) => f.audio_id === audioId)?.channels ?? 1
  const q = sel && n > 2 ? `?channel=${sel.view[0]}${sel.view[1] != null ? `&channel2=${sel.view[1]}` : ''}` : ''
  return `${BASE}/${sessionId}/${audioId}/stream${q}`
}

// ── Analysis results ──────────────────────────────────────────────────────────
// Every call below keeps its answer in memory (see viewCache), accepts an AbortSignal, and the server
// analyses only [t0, t1] seconds when a section is given (nothing means the whole file).

async function readJson<T>(res: Response): Promise<{ data: T; size: number }> {
  await checkResponse(res)
  const text = await res.text()
  return { data: JSON.parse(text) as T, size: text.length * 2 }
}

const getJson = async <T>(sessionId: string, url: string, signal: AbortSignal) =>
  readJson<T>(await apiFetch(sessionId, url, { signal }))

const postJson = async <T>(sessionId: string, url: string, body: unknown, signal: AbortSignal) =>
  readJson<T>(await apiFetch(sessionId, url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  }))

function withSection(q: URLSearchParams, section?: Section | null): URLSearchParams {
  if (section) { q.set('t0', String(section[0])); q.set('t1', String(section[1])) }
  return q
}

/** The channels the charts show for this file (a mono file sends nothing). */
function withChannels(q: URLSearchParams, audioId: string): URLSearchParams {
  const c = viewParams(audioId)
  if (c.channel != null) q.set('channel', String(c.channel))
  if (c.channel2 != null) q.set('channel2', String(c.channel2))
  return q
}

const cacheKey = (sessionId: string, audioId: string, kind: string, detail = '') => `${sessionId}|${audioId}|${kind}|${detail}`

export function fetchWaveform(sessionId: string, audioId: string, signal?: AbortSignal, section?: Section | null): Promise<WaveformData> {
  // the section only changes the signal statistics (#282): the curve is always the whole file
  const qs = withChannels(withSection(new URLSearchParams(), section), audioId).toString()
  return cachedFetch(audioId, cacheKey(sessionId, audioId, 'waveform', qs),
    (s) => getJson<WaveformData>(sessionId, `${BASE}/${sessionId}/${audioId}/waveform${qs ? '?' + qs : ''}`, s), signal)
}

export function fetchSpectrum(
  sessionId: string,
  audioId: string,
  section?: Section | null,
  params?: Partial<SpectrumParams>,
  signal?: AbortSignal,
  exportRes = false,
): Promise<SpectrumData> {
  const q = new URLSearchParams()
  if (exportRes) q.set('export', 'true')            // full resolution up to 262 144 lines (#290)
  if (params?.scaling) q.set('scaling', params.scaling)
  if (params?.nperseg != null) q.set('nperseg', String(params.nperseg))
  if (params?.overlap != null) q.set('overlap', String(params.overlap))
  if (params?.window) q.set('window', params.window)
  const qs = withChannels(withSection(q, section), audioId).toString()      // the cache key carries every parameter
  return cachedFetch(audioId, cacheKey(sessionId, audioId, 'spectrum', qs),
    (s) => getJson<SpectrumData>(sessionId, `${BASE}/${sessionId}/${audioId}/spectrum${qs ? '?' + qs : ''}`, s), signal)
}

export function fetchSpectrogram(
  sessionId: string,
  audioId: string,
  params?: Partial<SpectrogramParams>,
  section?: Section | null,
  signal?: AbortSignal,
): Promise<SpectrogramData> {
  const q = new URLSearchParams()
  if (params?.nfft      != null) q.set('nfft',       String(params.nfft))
  if (params?.overlap   != null) q.set('overlap',    String(params.overlap))
  if (params?.window    != null) q.set('window',     params.window)
  if (params?.kaiser_beta != null) q.set('kaiser_beta', String(params.kaiser_beta))
  if (params?.cmap      != null) q.set('cmap',       params.cmap)
  if (params?.freq_scale!= null) q.set('freq_scale', params.freq_scale)
  if (params?.fmax      != null) q.set('fmax',       String(params.fmax))
  if (params?.dyn_range != null) q.set('dyn_range',  String(params.dyn_range))
  // params.channel is the position among the channels shown (0: the first, 1: the second); the server wants the channel of the file
  const shown = selOf(audioId)?.view ?? [0]
  const real = shown[Math.min(Math.max(params?.channel ?? 0, 0), shown.length - 1)]
  if (real) q.set('channel', String(real))
  const qs = withSection(q, section).toString()
  return cachedFetch(audioId, cacheKey(sessionId, audioId, 'spectrogram', qs),
    (s) => getJson<SpectrogramData>(sessionId, `${BASE}/${sessionId}/${audioId}/spectrogram${qs ? '?' + qs : ''}`, s), signal)
}

/** Order and RPM analysis of the file's metric channel (#45). The tachometer channel is a channel of the file; null = the last one. */
/** The analysed channel and the RPM source of an order analysis, as query (or body) fields: shared by the maps, the
 *  Vold-Kalman levels and the Vold-Kalman new file. */
export function orderRpmQuery(audioId: string, params: OrderParams): Record<string, string> {
  const q: Record<string, string> = { channel: String(metricChannel(audioId)), rpm_source: params.rpm_source }
  if (params.rpm_source === 'tacho') {
    const n = useStore.getState().files.find((f) => f.audio_id === audioId)?.channels ?? 1
    q.tacho_channel = String(params.tacho_channel ?? n - 1)
    q.ppr = String(params.ppr)
  } else {
    q.ref_order = String(params.ref_order)
    q.rpm_min = String(params.rpm_min)
    q.rpm_max = String(params.rpm_max)
  }
  return q
}

/** Vold-Kalman order tracking (#45 stage 3): the levels of the cut orders against time and RPM. */
export function fetchOrderVk(sessionId: string, audioId: string, params: OrderParams, section?: Section | null, signal?: AbortSignal): Promise<VkData> {
  const q = new URLSearchParams(orderRpmQuery(audioId, params))
  if (params.rpm_step != null) q.set('rpm_step', String(params.rpm_step))
  q.set('vk_orders', params.cuts.replace(/\s+/g, ''))
  q.set('vk_bandwidth', String(params.vk_bandwidth))
  q.set('vk_poles', String(params.vk_poles))
  q.set('vk_joint', String(params.vk_joint !== false))
  const qs = withSection(q, section).toString()
  return cachedFetch(audioId, cacheKey(sessionId, audioId, 'ordervk', qs),
    (s) => getJson<VkData>(sessionId, `${BASE}/${sessionId}/${audioId}/orders/vk?${qs}`, s), signal)
}

export function fetchOrders(
  sessionId: string,
  audioId: string,
  params: OrderParams,
  section?: Section | null,
  signal?: AbortSignal,
): Promise<OrderData> {
  const q = new URLSearchParams(orderRpmQuery(audioId, params))
  q.set('max_order', String(params.max_order))
  q.set('order_resolution', String(params.order_resolution))
  q.set('nfft', String(params.nfft))
  if (params.fmax != null) q.set('fmax', String(params.fmax))
  if (params.rpm_step != null) q.set('rpm_step', String(params.rpm_step))
  q.set('dyn_range', String(params.dyn_range))
  q.set('cuts', params.cuts.replace(/\s+/g, ''))
  const qs = withSection(q, section).toString()
  return cachedFetch(audioId, cacheKey(sessionId, audioId, 'orders', qs),
    (s) => getJson<OrderData>(sessionId, `${BASE}/${sessionId}/${audioId}/orders?${qs}`, s), signal)
}

export function fetchOctave(
  sessionId: string,
  audioId: string,
  weighting = 'Z',
  section?: Section | null,
  signal?: AbortSignal,
): Promise<OctaveData> {
  const qs = withChannels(withSection(new URLSearchParams({ weighting }), section), audioId).toString()
  return cachedFetch(audioId, cacheKey(sessionId, audioId, 'octave', qs),
    (s) => getJson<OctaveData>(sessionId, `${BASE}/${sessionId}/${audioId}/octave?${qs}`, s), signal)
}

export function fetchEnvelope(
  sessionId: string,
  audioId: string,
  params?: Partial<EnvelopeParams>,
  section?: Section | null,
  signal?: AbortSignal,
): Promise<EnvelopeData> {
  const q = new URLSearchParams()
  if (params?.smoothing_ms != null) q.set('smoothing_ms', String(params.smoothing_ms))
  if (params?.lpf_hz       != null) q.set('lpf_hz',       String(params.lpf_hz))
  const qs = withChannels(withSection(q, section), audioId).toString()
  return cachedFetch(audioId, cacheKey(sessionId, audioId, 'envelope', qs),
    (s) => getJson<EnvelopeData>(sessionId, `${BASE}/${sessionId}/${audioId}/envelope${qs ? '?' + qs : ''}`, s), signal)
}

/**
 * A psychoacoustic metric. It can take a while on a small server: `job` names this request so that
 * /api/health tells where it is (running, or how many are ahead of it), and aborting the signal removes
 * it from the server's queue if it has not started yet.
 */
export function fetchMetric(
  sessionId: string,
  audioId: string,
  metricKey: MetricKey,
  fieldType: FieldType = 'free',
  section?: Section | null,
  opts?: { signal?: AbortSignal; job?: string; precision?: TonalityPrecision; batch?: boolean },
): Promise<MetricResult> {
  // only Tonality ECMA-418-2 has a fast mode; the others ignore it, so it must not split their cached results
  const precision = metricKey === 'tonality_ecma' && opts?.precision === 'fast' ? 'fast' : 'exact'
  const binaural = binauralFor(audioId, metricKey)
  const channel = binaural ? 0 : metricChannel(audioId)
  const detail = `${metricKey}|${fieldType}|${section ? section.join('-') : ''}${precision === 'fast' ? '|fast' : ''}${channel ? `|c${channel}` : ''}${binaural ? '|bin' : ''}`
  return cachedFetch(audioId, cacheKey(sessionId, audioId, 'metric', detail),
    async (s) => {
      const t0 = performance.now()
      const res = await postJson<MetricResult>(sessionId, `${BASE}/${sessionId}/${audioId}/metrics`, {
        metric_key: metricKey, field_type: fieldType, precision, ...(channel ? { channel } : {}), ...(binaural ? { binaural } : {}),
        ...(section ? { t0: section[0], t1: section[1] } : {}),
        ...(opts?.job ? { job: opts.job } : {}),
        ...(opts?.batch ? { batch: true } : {}),        // the server asks the Batch for an account on own files (#403)
      }, s)
      logMetric(audioId, metricKey, section, res.data, (performance.now() - t0) / 1000)
      return res
    }, opts?.signal)
}

/** One line in the event log per calculation the server did (cached results are not calculations). */
function logMetric(audioId: string, metricKey: MetricKey, section: Section | null | undefined, res: MetricResult, seconds: number) {
  const name = useStore.getState().files.find((f) => f.audio_id === audioId)?.name ?? audioId
  const where = `${name}${section ? ` [${section[0].toFixed(1)}–${section[1].toFixed(1)} s]` : ''} · ${metricKey}`
  if (res.error && res.global == null) logEvent('warn', `${where}: ${res.error}`)
  else logEvent('calc', `${where} = ${res.global == null ? '—' : +res.global.toPrecision(4)}${res.unit ? ' ' + res.unit : ''} (${seconds.toFixed(1)} s)`)
}

/** The metric results calculated in this session and still in memory (saved in a project, issue #53). */
export function cachedMetricResults(sessionId: string): { audioId: string; detail: string; result: MetricResult }[] {
  const prefix = `${sessionId}|`
  return cachedValues(prefix).flatMap(({ key, audioId, value }) => {
    const rest = key.slice(prefix.length + audioId.length + 1)
    return rest.startsWith('metric|') && value && typeof value === 'object' ? [{ audioId, detail: rest.slice(7), result: value as MetricResult }] : []
  })
}

/** A metric result read from a project: the next fetchMetric with the same options gets it without asking the server. */
export function seedMetricResult(sessionId: string, audioId: string, detail: string, result: MetricResult, size: number): void {
  seedCache(audioId, cacheKey(sessionId, audioId, 'metric', detail), result, size)
}

/** Before a Batch run (#403): the server refuses (`AccountRequiredError`) when these files need a free account. A result
 *  already in this tab's cache would otherwise never reach it. Any other trouble is left to the calculations to report. */
export async function checkBatchAccess(sessionId: string, audioIds: string[]): Promise<void> {
  const res = await apiFetch(sessionId, `${BASE}/${sessionId}/batch/access`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audio_ids: audioIds }),
  })
  if (res.status === 401 || res.status === 404) await checkResponse(res)
}

/** What the server is doing and how long its calculations usually take (null if it cannot be reached). */
export async function fetchServerLoad(): Promise<ServerLoad | null> {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' })
    if (!res.ok) return null
    const h = await res.json()
    return { heavy: h.limits?.heavy, timing_s_per_audio_s: h.limits?.timing_s_per_audio_s }
  } catch { return null }
}

export async function fetchBatch(
  sessionId: string,
  audioIds: string[],
  metricKeys: MetricKey[],
  fieldType: FieldType = 'free',
  sections?: Record<string, Section>,      // audio_id → the part of that file to use (files not listed use all of it)
  precision: TonalityPrecision = 'exact',
): Promise<{
  rows: any[]
  metric_keys: string[]
  skipped?: { audio_id: string; name: string; metric: string; reason: string }[]
}> {
  const res = await apiFetch(sessionId, `${BASE}/${sessionId}/batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audio_ids: audioIds, metric_keys: metricKeys, field_type: fieldType, precision, ...(sections && Object.keys(sections).length ? { sections } : {}),
      channels: Object.fromEntries(audioIds.map((id) => [id, metricChannel(id)])),
      ...(useStore.getState().binaural ? { binaural: true } : {}),
    }),
  })
  await checkResponse(res)
  return res.json()
}

export async function setCalibration(
  sessionId: string,
  audioId: string,
  sensitivityMvPa: number,
  fsVoltage = 1.0,
): Promise<{ calibration_pa: number }> {
  const res = await apiFetch(sessionId, `${BASE}/${sessionId}/${audioId}/calibrate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sensitivity_mv_pa: sensitivityMvPa, fs_voltage: fsVoltage }),
  })
  await checkResponse(res)
  invalidateAudio(audioId)                 // everything calculated for this file used the old calibration
  await recovery.recordCalibration(sessionId, audioId, { sensitivityMvPa, fsVoltage })
  return res.json()
}

export async function clearCalibration(sessionId: string, audioId: string): Promise<void> {
  await apiFetch(sessionId, `${BASE}/${sessionId}/${audioId}/calibrate`, { method: 'DELETE' })
  invalidateAudio(audioId)
  await recovery.recordCalibration(sessionId, audioId, null)
}

/** What the server measured in a recording of an acoustic calibrator (nothing is stored: the client applies the sensitivity afterwards). */
export interface CalibratorMeasurement {
  sensitivity_mv_pa: number
  calibration_pa: number
  fs_voltage: number
  level_db: number
  freq_hz: number
  measured_freq_hz: number
  rms_digital: number
  rms_dbfs: number
  span_s: [number, number]
  variation: number
  tone_purity_db: number
  warnings: string[]
  channel: number
}

/** Sensitivity in mV/Pa from a recording of a calibrator: sensitivity = V_rms * 1000 / p_rms, with V_rms = rms of the samples * fs_voltage. */
export async function measureCalibrator(
  sessionId: string,
  audioId: string,
  p: { levelDb: number; freqHz: number; fsVoltage: number; channel?: number },
): Promise<CalibratorMeasurement> {
  const res = await apiFetch(sessionId, `${BASE}/${sessionId}/${audioId}/calibrator`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ level_db: p.levelDb, freq_hz: p.freqHz, fs_voltage: p.fsVoltage, channel: p.channel ?? 0 }),
  })
  await checkResponse(res)
  return res.json()
}
