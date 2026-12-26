import { AudioFile, OrderParams } from '../types'
import { orderRpmQuery } from './audioApi'
import { apiFetch, checkResponse, newClientId } from './http'
import * as recovery from './recovery'
import { useStore } from '../store/useStore'
import { useUndo } from '../store/useUndo'
import { describe, type StepFile } from '../utils/undoStack'

/** Put a processing step in the undo history (#57): the files it made, each with the request that remakes it. */
function remember(path: string, body: Record<string, unknown>, sourceId: string, files: StepFile[], selectsNew: boolean) {
  const s = useStore.getState()
  const { kind, detail } = describe(path, body, files.length)
  useUndo.getState().record({
    kind, detail, sourceId, sourceName: s.files.find((f) => f.audio_id === sourceId)?.name ?? sourceId, files,
    selectedBefore: s.selectedId, selectedAfter: selectsNew ? files[0]?.audioId ?? null : null,
  })
}

const BASE = '/api/processing'

/**
 * Apply a processing step. The browser names the new file and remembers the step, so the
 * file can be rebuilt (same id, same result) if the server forgets the session.
 */
async function post(sessionId: string, path: string, body: Record<string, unknown>, parents: string[]): Promise<AudioFile> {
  const res = await apiFetch(sessionId, path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, session_id: sessionId, new_audio_id: newClientId() }),
  })
  await checkResponse(res)
  const result: AudioFile = await res.json()
  await recovery.recordDerived(sessionId, result, path, body, parents)
  remember(path, body, parents[0], [{ audioId: result.audio_id, name: result.name, path, body, parents }], true)
  return result
}

export async function applyFilter(
  sessionId: string, audioId: string,
  filterType: string,
  cutoff?: number | [number, number],
  method = 'Butterworth',
  fundamental?: number,
  qFactor = 30,
  octaveGainsDb?: number[],
): Promise<AudioFile> {
  return post(sessionId, `${BASE}/filter`, {
    audio_id: audioId,
    filter_type: filterType,
    cutoff: cutoff ?? null,
    method,
    fundamental: fundamental ?? null,
    q_factor: qFactor,
    octave_gains_db: octaveGainsDb ?? null,
  }, [audioId])
}

/** The sections of a filter, to hear it while its settings are changed (see useLiveFilter). */
export async function fetchFilterSos(
  sessionId: string, audioId: string,
  p: { filterType: string; cutoff?: number | [number, number]; method: string; fundamental?: number; qFactor: number },
  signal?: AbortSignal,
): Promise<{ sos: number[][]; passes: number }> {
  const res = await apiFetch(sessionId, `${BASE}/filter-sos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      session_id: sessionId, audio_id: audioId, filter_type: p.filterType, cutoff: p.cutoff ?? null,
      method: p.method, fundamental: p.fundamental ?? null, q_factor: p.qFactor,
    }),
  })
  await checkResponse(res)
  return res.json()
}

export async function applyWindow(
  sessionId: string, audioId: string,
  startSample: number, endSample: number,
  windowType: string,
): Promise<AudioFile> {
  return post(sessionId, `${BASE}/window`, {
    audio_id: audioId,
    start_sample: startSample, end_sample: endSample,
    window_type: windowType,
  }, [audioId])
}

/** A stretch with a ramp at its start and end (#372). */
export async function applyFade(
  sessionId: string, audioId: string,
  startSample: number, endSample: number,
  fadeInMs: number, fadeOutMs: number,
): Promise<AudioFile> {
  return post(sessionId, `${BASE}/fade`, {
    audio_id: audioId,
    start_sample: startSample, end_sample: endSample,
    fade_in_ms: fadeInMs, fade_out_ms: fadeOutMs,
  }, [audioId])
}

export async function applyWeighting(
  sessionId: string, audioId: string,
  curve: string,
): Promise<AudioFile> {
  return post(sessionId, `${BASE}/weighting`, { audio_id: audioId, curve }, [audioId])
}

/** Vold-Kalman (#45 stage 3): a new file with only the cut orders (extract) or without them (remove), whole file. */
export async function applyOrderFilter(sessionId: string, audioId: string, mode: 'extract' | 'remove', params: OrderParams): Promise<AudioFile> {
  return post(sessionId, `${BASE}/order-filter`, { ...vkBody(audioId, params), mode }, [audioId])
}

/** The body of a Vold-Kalman request (order-filter / order-split): orders, filter and how the RPM is found. */
function vkBody(audioId: string, params: OrderParams): Record<string, unknown> {
  const q = orderRpmQuery(audioId, params)
  return {
    audio_id: audioId, vk_orders: params.cuts.replace(/\s+/g, ''), vk_bandwidth: params.vk_bandwidth, vk_poles: params.vk_poles, vk_joint: params.vk_joint !== false,
    channel: Number(q.channel), rpm_source: q.rpm_source,
    ...(q.tacho_channel != null ? { tacho_channel: Number(q.tacho_channel), ppr: Number(q.ppr) }
      : { ref_order: Number(q.ref_order), rpm_min: Number(q.rpm_min), rpm_max: Number(q.rpm_max) }),
  }
}

export interface OrderPart extends AudioFile { order: number | null }   // null: the rest (the file without the orders)

/** Metrics of the orders (#45 stage 5): one new file per cut order and one with the rest, from one extraction. Each is
 *  remembered as the order-filter step that gives the same data (only that order, or without the orders), so it can be remade. */
export async function splitOrders(sessionId: string, audioId: string, params: OrderParams): Promise<OrderPart[]> {
  const body = vkBody(audioId, params)
  const n = params.cuts.split(/[,;]/).filter((s) => s.trim()).length
  const ids = Array.from({ length: n + 1 }, () => newClientId())
  const res = await apiFetch(sessionId, `${BASE}/order-split`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, session_id: sessionId, new_audio_ids: ids }),
  })
  await checkResponse(res)
  const { files } = await res.json() as { files: OrderPart[] }
  const steps: StepFile[] = []
  for (const f of files) {
    const step = f.order == null ? { ...body, mode: 'remove' } : { ...body, mode: 'extract', vk_keep: String(f.order) }
    await recovery.recordDerived(sessionId, f, `${BASE}/order-filter`, step, [audioId])
    steps.push({ audioId: f.audio_id, name: f.name, path: `${BASE}/order-filter`, body: step, parents: [audioId] })
  }
  remember(`${BASE}/order-split`, body, audioId, steps, false)
  return files
}

export async function applyLoudnessAdj(
  sessionId: string, audioId: string,
  referenceAudioId: string,
): Promise<AudioFile> {
  return post(sessionId, `${BASE}/loudness_adj`, {
    audio_id: audioId,
    reference_audio_id: referenceAudioId,
  }, [audioId, referenceAudioId])
}
