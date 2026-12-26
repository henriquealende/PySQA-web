import { AudioFile } from '../types'
import { apiFetch, checkResponse, newClientId } from './http'
import * as recovery from './recovery'

const BASE = '/api/auralization'

export const SPHERE_ID = 'builtin:sphere'

export interface HrtfParams {
  enabled: boolean      // off: the sound is not placed around a head, both ears get the same (#357)
  asset: string
  azimuth: number       // degrees, positive to the right of the listener
  elevation: number
  distance_m: number
}

export type EnvType = 'none' | 'rir' | 'brir'

export interface EnvParams {
  type: EnvType
  asset: string | null
  reverb_gain_db: number
  synth?: SynthParams & { name: string }   // the synthetic room in use: the server makes it at the rate of each audio (#362)
}

export const NO_ENV: EnvParams = { type: 'none', asset: null, reverb_gain_db: 0 }

export type NoiseType = 'none' | 'white' | 'pink' | 'brown'

export interface NoiseParams {
  type: NoiseType
  snr_db: number
}

export const NO_NOISE: NoiseParams = { type: 'none', snr_db: 15 }

export type HeadphoneMode = 'off' | 'compensate' | 'simulate'

export interface HeadphoneParams {
  mode: HeadphoneMode
  asset: string | null
  max_boost_db: number
}

export const NO_HEADPHONE: HeadphoneParams = { mode: 'off', asset: null, max_boost_db: 12 }

export type LevelMode = 'off' | 'spl' | 'source'

export interface LevelParams {
  mode: LevelMode
  target_db_spl: number
  fs_db_spl: number          // SPL at the ear of a full-scale sine on the user's equipment
  weighting: 'A' | 'Z'
}

export const NO_LEVEL: LevelParams = { mode: 'off', target_db_spl: 60, fs_db_spl: 100, weighting: 'A' }

export interface NoiseSpectrum {
  freq: number[]
  signal_db: number[]
  noises: Record<'white' | 'pink' | 'brown', number[]>
  selected: NoiseType
  snr_db: number
}

export interface HeadphoneLibraryItem {
  id: string                // starts with lib:
  brand: string
  model: string
  rig: string               // measuring rig code, for example cFPC21
  channels: string[]
  label: string
}

export interface HeadphoneLibrary {
  source: { name: string; license: string; url: string; ref: string }
  rigs: Record<string, { pt: string; en: string }>
  items: HeadphoneLibraryItem[]
}

export interface HeadphoneResponse {
  freq: number[]
  measured_db: number[]
  target_db: number[]
  filter_db: number[]
  result_db: number[] | null
  max_boost_db: number
}

/** What the synthetic room needs: volume, source distance and the reverberation time of each octave band. */
export interface SynthParams {
  volume_m3: number
  distance_m: number
  rt60: Record<string, number>
}

export const BANDS = ['125', '250', '500', '1000', '2000', '4000'] as const

export interface Scene {
  id: 'kitchen' | 'living' | 'car' | 'aircraft'
  icon: string
  name: { pt: string; en: string }
  description: { pt: string; en: string }
  room: SynthParams
  hrtf: { azimuth: number; elevation: number; distance_m: number }
  noise: { type: NoiseType; snr_db: number } | null
}

/** A file the user uploaded: an HRTF set (SOFA) or a room response (WAV). */
export interface Asset {
  asset_id: string
  kind: 'hrtf' | 'rir' | 'headphone'
  name: string
  sample_rate: number
  n_directions: number
  n_taps: number
  radius_m: number
  channels: number
  duration_s: number
  suggested_type: 'rir' | 'brir' | null
  n_points: number
  f_min: number
  f_max: number
}

export interface RirInfo {
  channels: number
  sample_rate: number
  duration_s: number
  metrics: { rt60_t20: number | null; rt60_t30: number | null; edt: number | null; c50: number | null; c80: number | null; d50: number | null }
  bands: Record<string, number | null>
  decay: { t: number[]; db: number[] }
}

export interface CatalogDataset {
  id: string
  kind: 'hrtf' | 'headphone' | 'room'
  name: string
  license: string
  license_status: 'verified' | 'to_confirm' | 'per_item'
  ref: string
  url: string
  embedded: boolean
  note: string
}

export interface Catalog {
  builtin: { id: string; kind: string; name: string; description: { pt: string; en: string }; license: string }[]
  datasets: CatalogDataset[]
  scenes: Scene[]
  scenes_note: { pt: string; en: string }
}

export interface HrtfResponse {
  freq: number[]
  left_db: number[]
  right_db: number[]
  itd_ms: number
  azimuth: number
  elevation: number
  distance_gain_db: number
}

export interface RenderResult extends AudioFile {
  peak_dbfs: number
  gain_db: number | null
  level_db_spl: number | null
  ear_levels: { left: number | null; right: number | null; weighting: 'A' | 'Z' } | null   // their energy mean is level_db_spl
  azimuth: number
  elevation: number
  notes: string[]
  calibration: { sensitivity_mv_pa: number; fs_voltage: number; fs_db_spl: number } | null   // set when the level was: the pressure scale at the ear
}

const json = { 'Content-Type': 'application/json' }
/** A synthetic room travels by its parameters, so the file can be made again after the server forgot the room (#365). */
const envBlock = (env: EnvParams) => (env.synth ? { ...env, asset: null } : env)
const blocks = (h: HrtfParams, env: EnvParams, noise: NoiseParams, hp: HeadphoneParams, lv: LevelParams) => ({
  hrtf: { ...h, enabled: h.enabled && env.type !== 'brir' },
  environment: envBlock(env),
  noise,
  headphone: hp,
  level: lv,
})

export async function fetchCatalog(): Promise<Catalog> {
  const res = await fetch(`${BASE}/catalog`)
  await checkResponse(res)
  return res.json()
}

export async function listAssets(sessionId: string): Promise<Asset[]> {
  const res = await apiFetch(sessionId, `${BASE}/${sessionId}/assets`, undefined, false)
  if (!res.ok) return []
  return res.json()
}

async function upload(sessionId: string, kind: 'hrtf' | 'rir' | 'headphone', file: File): Promise<Asset> {
  const form = new FormData()
  form.append('session_id', sessionId)
  form.append('kind', kind)
  form.append('file', file)
  const res = await apiFetch(sessionId, `${BASE}/assets`, { method: 'POST', body: form }, false)
  await checkResponse(res)
  return res.json()
}

export const uploadHrtf = (sessionId: string, file: File) => upload(sessionId, 'hrtf', file)
export const uploadRir = (sessionId: string, file: File) => upload(sessionId, 'rir', file)
export const uploadHeadphone = (sessionId: string, file: File) => upload(sessionId, 'headphone', file)

export async function fetchHeadphoneResponse(
  sessionId: string, asset: string, mode: 'compensate' | 'simulate', maxBoostDb: number, fs: number, signal?: AbortSignal,
): Promise<HeadphoneResponse> {
  const res = await fetch(`${BASE}/headphone/response`, {
    method: 'POST', headers: json, signal,
    body: JSON.stringify({ session_id: sessionId, asset, mode, max_boost_db: maxBoostDb, fs }),
  })
  await checkResponse(res)
  return res.json()
}

export async function deleteAsset(sessionId: string, assetId: string): Promise<void> {
  await fetch(`${BASE}/${sessionId}/assets/${assetId}`, { method: 'DELETE' })
}

/** A synthetic room response; the server returns it as an uploaded file (kind rir). */
export async function synthesizeRoom(sessionId: string, name: string, fs: number, p: SynthParams): Promise<Asset> {
  const res = await fetch(`${BASE}/rir/synth`, {
    method: 'POST', headers: json,
    body: JSON.stringify({ session_id: sessionId, name, fs, ...p }),
  })
  await checkResponse(res)
  return res.json()
}

/** 1/3-octave levels of the signal (room and head applied, before the noise) and of each noise colour at the chosen SNR. */
export async function fetchNoiseSpectrum(
  sessionId: string, audioId: string, h: HrtfParams, env: EnvParams, noise: NoiseParams, signal?: AbortSignal,
): Promise<NoiseSpectrum> {
  const res = await apiFetch(sessionId, `${BASE}/noise/spectrum`, {
    method: 'POST', headers: json, signal,
    body: JSON.stringify({ session_id: sessionId, audio_id: audioId, t0: 0, blocks: { hrtf: { ...h, enabled: h.enabled && env.type !== 'brir' }, environment: envBlock(env), noise } }),
  })
  await checkResponse(res)
  return res.json()
}

export async function fetchHeadphoneLibrary(): Promise<HeadphoneLibrary> {
  const res = await fetch(`${BASE}/headphones/library`)
  await checkResponse(res)
  return res.json()
}

export async function fetchRirInfo(sessionId: string, assetId: string, signal?: AbortSignal): Promise<RirInfo> {
  const res = await fetch(`${BASE}/${sessionId}/assets/${assetId}/info`, { signal })
  await checkResponse(res)
  return res.json()
}

export async function fetchHrtfResponse(sessionId: string, h: HrtfParams, fs: number, signal?: AbortSignal): Promise<HrtfResponse> {
  const res = await fetch(`${BASE}/response`, {
    method: 'POST', headers: json, signal,
    body: JSON.stringify({ session_id: sessionId, hrtf: h, fs }),
  })
  await checkResponse(res)
  return res.json()
}

/** A short stretch of the result, ready to play. The caller owns the object URL (revoke it when done). */
export async function fetchPreview(
  sessionId: string, audioId: string, h: HrtfParams, env: EnvParams, noise: NoiseParams, hp: HeadphoneParams, lv: LevelParams, t0: number, signal?: AbortSignal,
): Promise<{ url: string; peakDbfs: number; gainDb: number | null; silent: boolean }> {
  const res = await apiFetch(sessionId, `${BASE}/preview`, {
    method: 'POST', headers: json, signal,
    body: JSON.stringify({ session_id: sessionId, audio_id: audioId, blocks: blocks(h, env, noise, hp, lv), t0 }),
  })
  await checkResponse(res)
  const peak = Number(res.headers.get('X-Peak-Dbfs'))
  const blob = await res.blob()
  const gainHeader = res.headers.get('X-Gain-Db')
  const gain = gainHeader === null ? null : Number(gainHeader)
  return { url: URL.createObjectURL(blob), peakDbfs: Number.isFinite(peak) ? peak : -200, gainDb: gain !== null && Number.isFinite(gain) ? gain : null, silent: res.headers.get('X-Silent') === '1' }
}

/**
 * Render the whole file into a new stereo audio of the session. The browser names the new file; when nothing from the
 * server's memory is needed (the built-in head model, no room response and no headphone file) it also remembers the step so the file can
 * be rebuilt after a server restart. Uploaded SOFA and room files live only in the server's memory, so results made
 * with them cannot be rebuilt.
 */
export async function renderToSession(sessionId: string, audioId: string, h: HrtfParams, env: EnvParams, noise: NoiseParams, hp: HeadphoneParams, lv: LevelParams): Promise<RenderResult> {
  const body = { audio_id: audioId, blocks: blocks(h, env, noise, hp, lv) }
  const res = await apiFetch(sessionId, `${BASE}/render`, {
    method: 'POST', headers: json,
    body: JSON.stringify({ ...body, session_id: sessionId, new_audio_id: newClientId() }),
  })
  await checkResponse(res)
  const result: RenderResult = await res.json()
  if (h.asset === SPHERE_ID && (env.type === 'none' || env.synth) && (hp.mode === 'off' || hp.asset?.startsWith('lib:'))) await recovery.recordDerived(sessionId, result, `${BASE}/render`, { ...body, name: result.name }, [audioId])
  // a level was set: the server calibrated the file at the ear (#31); the browser keeps it like any calibration
  if (result.calibration) await recovery.recordCalibration(sessionId, result.audio_id, { sensitivityMvPa: result.calibration.sensitivity_mv_pa, fsVoltage: result.calibration.fs_voltage })
  return result
}
