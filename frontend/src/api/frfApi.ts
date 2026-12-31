import { errorText, serverError } from './errors'
import { usableCalibration, type ChannelCalibration } from '../utils/sensors'

const BASE = '/api/frf'

export interface FrfChannel {
  id: string
  name: string
  file: string
  kind: 'time' | 'frf'
  n: number
  unit: string
  fs?: number
  duration_s?: number
  f_min?: number
  f_max?: number
}

export type Estimator = 'H1' | 'H2' | 'HV'
export type Averaging = 'welch' | 'impact'
export type RespType = 'none' | 'acceleration' | 'velocity' | 'displacement'
export type ModeMethod = 'half_power' | 'fit' | 'both'

export interface FrfParams {
  estimator: Estimator
  averaging: Averaging
  nperseg: number
  overlap: number
  window: string
  detrend: string
  response_type: RespType
  show_as: RespType
  fmin: number
  fmax: number | null
  unwrap: boolean
  impact: { trigger_pct: number; pretrigger_pct: number; force_ms: number; exp_end_pct: number }
  modes: { enabled: boolean; prominence_db: number; min_sep_hz: number | null; max_modes: number; method: ModeMethod }
  /** By channel id: the sensor behind a record in volts (#401). */
  calibration: Record<string, ChannelCalibration>
}

export interface FrfCurve {
  id: string
  name: string
  mag_db: number[]
  phase_deg: number[]
  real: number[]
  imag: number[]
  coherence: number[] | null
}

export interface FrfMode {
  fn_hz: number
  level_db: number
  zeta: number | null
  zeta_hp: number | null
  zeta_fit: number | null
  bandwidth_hz: number | null
  q: number | null
  fit_error: number | null
  coherence: number | null
  residues: number[][] | null
  warnings: string[]
  /** #142: probably a noise peak (damping at the fit's bound, low coherence, far under the strongest peak); `doubt` says why */
  doubtful?: boolean
  doubt?: string[]
}

export interface FrfResult {
  freqs: number[]
  responses: FrfCurve[]
  estimator: string
  averaging: Averaging
  n_averages: number
  df_hz: number
  coherence_valid: boolean
  quantity: string
  show_as: RespType
  exp_decay_rate: number
  warnings: string[]
  modes?: FrfMode[]
  mif_db?: number[]
}

/** The server no longer has these records (restart, or idle for a while): the browser sends them again. */
export class FrfExpiredError extends Error {
  constructor() { super('The server no longer has these records.') }
}

export async function loadFrfFiles(
  sessionId: string, items: { id: string; file: File }[], csvFs?: number,
): Promise<{ channels: FrfChannel[]; errors: { file: string; error: string }[] }> {
  const form = new FormData()
  items.forEach((it) => { form.append('files', it.file); form.append('file_ids', it.id) })
  if (csvFs) form.append('fs', String(csvFs))
  const res = await fetch(`${BASE}/${sessionId}/load`, { method: 'POST', body: form })
  if (!res.ok) throw new Error(await errorText(res))
  return res.json()
}

export async function removeFrfFile(sessionId: string, fileId: string): Promise<void> {
  try { await fetch(`${BASE}/${sessionId}/${fileId}`, { method: 'DELETE' }) } catch { /* nothing to undo */ }
}

function frfBody(excitations: string[], responses: string[], p: FrfParams, modal?: ModalRequest) {
  const { calibration, ...rest } = p
  const used = usableCalibration(calibration, excitations, responses, p.response_type)
  return JSON.stringify({
    excitations, responses, ...rest, ...(Object.keys(used).length ? { calibration: used } : {}),
    modes: p.modes.enabled ? { ...p.modes, min_sep_hz: p.modes.min_sep_hz ?? undefined } : null,
    ...(modal ? { modal: { max_order: modal.maxOrder, auto: modal.auto ?? true, poles: modal.poles.map((q) => ({ lambda_re: q.lambda_re, lambda_im: q.lambda_im, ...(q.participation ? { participation: q.participation } : {}) })) } } : {}),
  })
}

async function postFrf(path: string, body: string, signal?: AbortSignal): Promise<Response> {
  const res = await fetch(`${BASE}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal, body })
  if (res.status === 404) throw new FrfExpiredError()
  if (!res.ok) throw await serverError(res)
  return res
}

export async function computeFrf(
  sessionId: string, excitations: string[], responses: string[], p: FrfParams, signal?: AbortSignal,
): Promise<FrfResult> {
  return (await postFrf(`${sessionId}/compute`, frfBody(excitations, responses, p), signal)).json()
}

// ── MDOF modal analysis (#50) ──────────────────────────────────────────────────

/** A pole of the stabilization diagram: lambda = lambda_re + j lambda_im (rad/s), fn and zeta from it. */
export interface ModalPole {
  fn_hz: number; zeta: number; lambda_re: number; lambda_im: number; order?: number
  /** Suggested poles only (#238): orders where the pole was stable, orders where it was seen, share of the FRFs it explains */
  orders_stable?: number; orders_seen?: number; contribution?: number
  /** Participation vector [re, im] per reference (several references): the fit ties the residues to it (#248) */
  participation?: [number, number][]
  /** Suggested pole explaining little of the FRFs but most of what a strong neighbour leaves (#244) */
  weak?: boolean
}

export interface ModalOrder {
  order: number; fn_hz: number[]; zeta: number[]; lambda_re: number[]; lambda_im: number[]; code: string[]
  participation?: [number, number][][]
}

export interface ModalStab {
  orders: ModalOrder[]
  suggested: ModalPole[]
  max_order: number
  n_inputs: number
  n_outputs: number
  freqs: number[]
  indicator_db: number[]
  /** CMIF (#263): the singular values of the FRF matrix per line, in dB, largest first (up to 4; empty with one reference) */
  cmif_db?: number[][]
  /** frequencies where the CMIF shows more modes than the suggestion */
  cmif_extra_hz?: number[]
  rows: string[]
  refs: string[]
  exp_decay_rate: number
  lines_used: number
  warnings: string[]
  /** the automatic band and order (#252): null when off or when the indicator has no clear peak */
  auto?: { fmax_hz: number; cut: boolean; peaks: number; order: number; order_used: number; order_asked: number } | null
}

export interface ModalMode {
  fn_hz: number; zeta: number; lambda_re: number; lambda_im: number; mpc: number
  shape_mag: number[]; shape_phase_deg: number[]; shape_re: number[]; shape_im: number[]
  participation: [number, number][]
  /** Share of the FRFs this mode's term explains around its frequency (1 = all), and its own warnings (#237, #238) */
  contribution?: number
  warnings?: string[]
}

export interface ModalFit {
  modes: ModalMode[]
  automac: number[][]
  rows: string[]
  refs: string[]
  nodes: string[]
  freqs: number[]
  curves: { row: string; ref: string; measured_db: number[]; synth_db: number[]; error_pct: number; error_modes_pct?: number | null }[]
  warnings: string[]
}

export interface ModalRequest { maxOrder: number; poles: ModalPole[]; auto?: boolean }

export async function modalStabilization(
  sessionId: string, excitations: string[], responses: string[], p: FrfParams, maxOrder: number, signal?: AbortSignal,
  auto = true,
): Promise<ModalStab> {
  return (await postFrf(`${sessionId}/modal`, frfBody(excitations, responses, p, { maxOrder, poles: [], auto }), signal)).json()
}

export async function modalFit(
  sessionId: string, excitations: string[], responses: string[], p: FrfParams, req: ModalRequest, signal?: AbortSignal,
): Promise<ModalFit> {
  return (await postFrf(`${sessionId}/modal/fit`, frfBody(excitations, responses, p, req), signal)).json()
}

/** UFF file: dataset 58 per FRF of the matrix and dataset 55 per chosen mode. */
export async function modalUff(
  sessionId: string, excitations: string[], responses: string[], p: FrfParams, req: ModalRequest,
): Promise<Blob> {
  return (await postFrf(`${sessionId}/export/uff`, frfBody(excitations, responses, p, req))).blob()
}
