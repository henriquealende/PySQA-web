/**
 * The project file (.pysqa, issue #53): the analysis set-up, the results already calculated and the files, so that opening it
 * puts the screen back as it was without calculating again. A ZIP archive (stored, no compression) with:
 *
 *   project.json       what is below (ProjectJson)
 *   audio/<id>.<ext>   the original of each uploaded file, when the user chose to include the audio
 *
 * Files keep their ids: a processed file is made again from its parent by the same request (as the browser's recovery copy does),
 * the cached results and the Batch rows stay attached to the right file, and opening the project twice does not duplicate anything.
 * Without the audio, the project names each original (name and size) and the user points to them when opening it.
 *
 * Pure: building and reading the archive and checking everything in it (a project can come from anyone, so nothing is trusted:
 * ids must be plain identifiers, a processed file can only be remade by a processing or auralization endpoint). Tested by
 * dev-tests/test_project.js; the browser part is api/project.ts.
 */
import { crc32 } from './xlsxLite'
import { currentUses, parseUses, type SensorUse } from './sensors'
import { parseConfig, ConfigError, CONFIG_APP, type AnalysisConfig } from './analysisConfig'
import { parseFlow, parseFlowResult, type BatchFlow, type FlowResult } from './batchFlow'
import type { BatchResult, EnvelopeParams, SpectrogramParams, SpectrumParams } from '../types'

export const PROJECT_FORMAT = 1
export const PROJECT_KIND = 'project'
export const PROJECT_EXT = '.pysqa'
export const PROJECT_JSON = 'project.json'
const MAX_FILES = 200
const MAX_RESULTS = 2000

/** One file of the session, as the browser's recovery copy describes it (api/recovery.ts), without the session. */
export interface ProjectFile {
  audioId: string
  name: string
  kind: 'upload' | 'derived'
  seq: number
  parents: string[]
  path?: string                          // derived: the endpoint that makes it
  body?: Record<string, unknown>         // derived: the request, without session_id and new_audio_id
  calibration: { sensitivityMvPa: number; fsVoltage: number } | null
  sensors?: SensorUse[]                  // copies of the sensors of that calibration (#401); absent in older files
  channels?: { metric: number; view: number[] } | null
  role?: 'calibrator'
  deleted?: boolean                      // removed from the list but the base of another file
  size?: number                          // upload: size of the original in bytes
  entry?: string | null                  // upload: its path in the archive (null: not included)
}

/** A metric result the screen had calculated: `detail` is the cache key of api/audioApi.ts fetchMetric (metric|field|section|...). */
export interface ProjectResult { audioId: string; detail: string; result: Record<string, unknown> }

export interface ProjectJson {
  app: typeof CONFIG_APP
  kind: typeof PROJECT_KIND
  format: number
  saved_at: string
  app_version: string
  name: string
  config: AnalysisConfig
  /** Which file is A (by id: names can repeat); the comparison of the config is by name. */
  selected: string | null
  compare: string[]
  files: ProjectFile[]
  results: ProjectResult[]
  /** `flow`: the Batch processing flow (#176) and, with results, its last run. Absent in files before 0.7. */
  batch: { result: BatchResult | null; jury: unknown | null; flow?: BatchFlow | null; flowResult?: FlowResult | null; flowGroups?: Record<string, string> }
}

export type ProjectErrorCode = 'notZip' | 'notPysqa' | 'newer' | 'damaged'
export class ProjectError extends Error {
  constructor(public code: ProjectErrorCode) { super(code) }
}

// ─── ZIP ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A stored ZIP as a list of parts (headers and the data as they are), so a large project is never copied into one array.
 * 32-bit sizes: up to 4 GB in all, far above what a browser session holds.
 */
export function zipParts(entries: { name: string; data: Uint8Array }[]): Uint8Array[] {
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0
  for (const e of entries) {
    const name = enc.encode(e.name)
    const crc = crc32(e.data)
    const local = new Uint8Array(30 + name.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true)
    lv.setUint16(12, 0x21, true)
    lv.setUint32(14, crc, true); lv.setUint32(18, e.data.length, true); lv.setUint32(22, e.data.length, true)
    lv.setUint16(26, name.length, true)
    local.set(name, 30)
    const central = new Uint8Array(46 + name.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true)
    cv.setUint16(14, 0x21, true)
    cv.setUint32(16, crc, true); cv.setUint32(20, e.data.length, true); cv.setUint32(24, e.data.length, true)
    cv.setUint16(28, name.length, true); cv.setUint32(42, offset, true)
    central.set(name, 46)
    parts.push(local, e.data)
    centrals.push(central)
    offset += local.length + e.data.length
  }
  const cdSize = centrals.reduce((s, c) => s + c.length, 0)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true)
  ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true)
  return [...parts, ...centrals, end]
}

/** The entries of a stored ZIP (what zipParts writes). Compressed entries and bad checksums are refused. */
export function unzipStored(buf: Uint8Array): Map<string, Uint8Array> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new ProjectError('notZip')
  const count = dv.getUint16(eocd + 10, true)
  let p = dv.getUint32(eocd + 16, true)
  const dec = new TextDecoder()
  const out = new Map<string, Uint8Array>()
  for (let k = 0; k < count; k++) {
    if (p + 46 > buf.length || dv.getUint32(p, true) !== 0x02014b50) throw new ProjectError('damaged')
    const method = dv.getUint16(p + 10, true)
    const crc = dv.getUint32(p + 16, true)
    const size = dv.getUint32(p + 20, true)
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true)
    const local = dv.getUint32(p + 42, true)
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen))
    p += 46 + nameLen + extraLen + commentLen
    if (method !== 0) throw new ProjectError('damaged')
    if (local + 30 > buf.length || dv.getUint32(local, true) !== 0x04034b50) throw new ProjectError('damaged')
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true)
    if (start + size > buf.length) throw new ProjectError('damaged')
    const data = buf.subarray(start, start + size)
    if (crc32(data) !== crc) throw new ProjectError('damaged')
    out.set(name, data)
  }
  return out
}

// ─── Checking what a project says ────────────────────────────────────────────────────────────────────────────────────

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
const SAFE_ID = /^[A-Za-z0-9_-]{8,64}$/
/** The endpoints that make a processed file: filters, windows, gain ... and the auralization. Nothing else may be called. */
const DERIVED_PATH = /^\/api\/(processing|auralization)\/[a-z0-9_-]+(\/[a-z0-9_-]+)?$/
/** fetchMetric's cache key: metric | field | section | fast | channel | binaural. */
const DETAIL = /^[a-z0-9_]+\|(free|diffuse)\|(\d+(\.\d+)?(e-?\d+)?-\d+(\.\d+)?(e-?\d+)?)?(\|fast)?(\|c\d{1,4})?(\|bin)?$/
export const isResultDetail = (d: unknown): d is string => typeof d === 'string' && d.length < 200 && DETAIL.test(d)
const posNum = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)

/** The archive path of a file's original. */
export function audioEntryName(audioId: string, name: string): string {
  const ext = (name.match(/\.([A-Za-z0-9]{1,5})$/)?.[1] ?? 'wav').toLowerCase()
  return `audio/${audioId}.${ext}`
}

function cleanFile(f: unknown, known: Set<string>): ProjectFile | null {
  if (!isObj(f) || !SAFE_ID.test(f.audioId) || typeof f.name !== 'string' || !f.name || f.name.length > 255) return null
  if (f.kind !== 'upload' && f.kind !== 'derived') return null
  const parents = Array.isArray(f.parents) ? f.parents.filter((p: unknown): p is string => typeof p === 'string' && known.has(p)) : []
  const cal = isObj(f.calibration) && posNum(f.calibration.sensitivityMvPa) && posNum(f.calibration.fsVoltage)
    ? { sensitivityMvPa: f.calibration.sensitivityMvPa as number, fsVoltage: f.calibration.fsVoltage as number } : null
  const ch = isObj(f.channels) && Number.isInteger(f.channels.metric) && f.channels.metric >= 0 && Array.isArray(f.channels.view)
    ? { metric: f.channels.metric as number, view: (f.channels.view as unknown[]).filter((x): x is number => Number.isInteger(x) && (x as number) >= 0).slice(0, 2) } : null
  const sensors = currentUses(parseUses(f.sensors), cal?.sensitivityMvPa, cal?.fsVoltage)
  const out: ProjectFile = {
    ...(sensors.length ? { sensors } : {}),
    audioId: f.audioId, name: f.name, kind: f.kind, seq: Number.isFinite(f.seq) ? f.seq : 0, parents, calibration: cal,
    ...(ch && ch.view.length ? { channels: ch } : {}),
    ...(f.role === 'calibrator' ? { role: 'calibrator' as const } : {}),
    ...(f.deleted === true ? { deleted: true } : {}),
  }
  if (f.kind === 'derived') {
    if (typeof f.path !== 'string' || !DERIVED_PATH.test(f.path) || !isObj(f.body) || !parents.length) return null
    out.path = f.path
    out.body = f.body
  } else {
    out.size = posNum(f.size) ?? undefined
    out.entry = typeof f.entry === 'string' && f.entry === audioEntryName(f.audioId, f.name) ? f.entry : null
  }
  return out
}

/** Reads project.json and keeps only what is valid. Throws a ProjectError when it is not a project of this app or is newer. */
export function parseProject(text: string, current: { spectrogram: SpectrogramParams; spectrum: SpectrumParams; envelope: EnvelopeParams }): ProjectJson {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new ProjectError('notPysqa') }
  if (!isObj(raw) || raw.app !== CONFIG_APP || raw.kind !== PROJECT_KIND) throw new ProjectError('notPysqa')
  if (typeof raw.format !== 'number' || raw.format > PROJECT_FORMAT) throw new ProjectError('newer')
  let config: AnalysisConfig
  try { config = parseConfig(JSON.stringify(raw.config ?? null), current) } catch (e) {
    throw new ProjectError(e instanceof ConfigError && e.code === 'newer' ? 'newer' : 'notPysqa')
  }

  // Files in creation order, each after the files it is made from: a parent that is not in the project drops the file
  const list = (Array.isArray(raw.files) ? raw.files : []).slice(0, MAX_FILES)
    .filter(isObj).sort((a: any, b: any) => (Number(a.seq) || 0) - (Number(b.seq) || 0))
  const files: ProjectFile[] = []
  const known = new Set<string>()
  for (const f of list) {
    if (known.has(f.audioId)) continue
    const parentsOk = !Array.isArray(f.parents) || f.parents.every((p: unknown) => typeof p === 'string' && known.has(p))
    const clean = parentsOk ? cleanFile(f, known) : null
    if (clean) { files.push(clean); known.add(clean.audioId) }
  }

  const results: ProjectResult[] = (Array.isArray(raw.results) ? raw.results : []).slice(0, MAX_RESULTS)
    .filter((r: unknown): r is ProjectResult => isObj(r) && known.has(r.audioId) && isResultDetail(r.detail) && isObj(r.result) && !('error' in r.result))
    .map((r: ProjectResult) => ({ audioId: r.audioId, detail: r.detail, result: r.result }))

  const b = isObj(raw.batch) ? raw.batch : {}
  const br = isObj(b.result) && Array.isArray(b.result.rows) && Array.isArray(b.result.keys)
    ? { rows: b.result.rows.filter((r: unknown) => isObj(r) && known.has(r.audio_id) && typeof r.name === 'string'),
        keys: b.result.keys.filter((k: unknown) => typeof k === 'string'),
        skipped: Array.isArray(b.result.skipped) ? b.result.skipped.filter(isObj) : [] } as BatchResult
    : null
  const jury = isObj(b.jury) && isObj(b.jury.map) ? b.jury : null
  let flow: BatchFlow | null = null
  if (b.flow != null) { try { flow = parseFlow(b.flow) } catch { flow = null } }
  const flowResult = b.flowResult != null ? parseFlowResult(b.flowResult, known) : null
  // the groups chosen by hand in the flow's results (#188): known files only, short text
  const flowGroups: Record<string, string> = {}
  if (isObj(b.flowGroups)) for (const [id, g] of Object.entries(b.flowGroups)) if (known.has(id) && typeof g === 'string') flowGroups[id] = g.slice(0, 40)

  const analysis = (id: unknown): id is string => typeof id === 'string' && files.some((f) => f.audioId === id && !f.deleted && f.role !== 'calibrator')
  const selected = analysis(raw.selected) ? raw.selected : null
  const compare = Array.isArray(raw.compare) ? [...new Set(raw.compare.filter(analysis))].filter((id) => id !== selected).slice(0, 7) : []

  return {
    app: CONFIG_APP, kind: PROJECT_KIND, format: raw.format,
    saved_at: typeof raw.saved_at === 'string' ? raw.saved_at : '',
    app_version: typeof raw.app_version === 'string' ? raw.app_version.slice(0, 32) : '',
    name: typeof raw.name === 'string' ? raw.name.slice(0, 120) : '',
    config, selected, compare, files, results,
    batch: { result: br && br.rows.length ? br : null, jury, flow, flowResult, flowGroups },
  }
}

/** The uploaded originals a project needs and does not carry: the user must point to them. */
export function missingOriginals(p: ProjectJson, entries: Set<string>): ProjectFile[] {
  return p.files.filter((f) => f.kind === 'upload' && !(f.entry && entries.has(f.entry)))
}

/**
 * Pairs the files the user chose with the originals the project needs: same name (case ignored), and the same size when the
 * project knows it. Returns the id of each needed file that was found.
 */
export function matchOriginals(needed: ProjectFile[], chosen: { name: string; size: number }[]): Map<string, number> {
  const out = new Map<string, number>()
  const used = new Set<number>()
  for (const f of needed) {
    const i = chosen.findIndex((c, k) => !used.has(k) && c.name.toLowerCase() === f.name.toLowerCase() && (f.size == null || c.size === f.size))
    if (i >= 0) { out.set(f.audioId, i); used.add(i) }
  }
  return out
}

/** File name of a project: letters, digits and dashes, never empty. */
export function projectFileName(name: string): string {
  const base = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)
  return `${base || 'pysqa-project'}${PROJECT_EXT}`
}
