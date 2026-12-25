/**
 * The Audio Preparation chain as a file (#31): the room, the head position, the noise, the headphone and the level, saved
 * as JSON and opened again later (also kept in this browser, so a reload does not lose it). Pure: tested by
 * `dev-tests/test_aural_chain.js`, whose ranges are read from the server's schema (`routers/auralization.py`).
 *
 * Files the user uploaded (a SOFA set, a room response, a headphone curve) live only in the server's memory: the chain names
 * them, and opening it reuses a file of the same name and kind if this session has one; otherwise that block falls back to
 * its default and the name is reported as missing. The built-in head, the headphone library and a synthetic room (made
 * again from its parameters) always come back.
 */

export const AURAL_CHAIN_FORMAT = 'pysqa-aural-chain'
export const AURAL_CHAIN_VERSION = 1
export const SPHERE = 'builtin:sphere'
export const BANDS = ['125', '250', '500', '1000', '2000', '4000'] as const

type EnvType = 'none' | 'rir' | 'brir'
type NoiseType = 'none' | 'white' | 'pink' | 'brown'
type HpMode = 'off' | 'compensate' | 'simulate'
type LvMode = 'off' | 'spl' | 'source'

export interface Synth { volume_m3: number; distance_m: number; rt60: Record<string, number> }

/** What the page holds (the store's fields, with asset ids of this session). */
export interface ChainState {
  hrtf: { enabled: boolean; asset: string; azimuth: number; elevation: number; distance_m: number }
  env: { type: EnvType; asset: string | null; reverb_gain_db: number }
  noise: { type: NoiseType; snr_db: number }
  headphone: { mode: HpMode; asset: string | null; max_boost_db: number }
  level: { mode: LvMode; target_db_spl: number; fs_db_spl: number; weighting: 'A' | 'Z' }
  synth: Synth
  synthAssetId: string | null
  synthUsed: Synth | null          // what the room in use was made from (the form may have changed since, #351)
  scene: string | null
}
export interface AssetRef { asset_id: string; kind: 'hrtf' | 'rir' | 'headphone'; name: string }

/** The portable chain: uploaded files by name, the synthetic room by its parameters. */
export interface PortableChain {
  scene: string | null
  hrtf: { enabled: boolean; set: { builtin: string } | { file: string }; azimuth: number; elevation: number; distance_m: number }
  environment: { type: EnvType; room: null | { synthetic: Synth } | { file: string }; reverb_gain_db: number }
  noise: { type: NoiseType; snr_db: number }
  headphone: { mode: HpMode; response: null | { library: string } | { file: string }; max_boost_db: number }
  level: { mode: LvMode; target_db_spl: number; fs_db_spl: number; weighting: 'A' | 'Z' }
}
export interface ChainFile { format: string; version: number; saved: string; app?: string; chain: PortableChain }

/** Ranges of the server's schema (Field ge/le in routers/auralization.py): a value outside is clamped, never refused. */
export const RANGES = {
  azimuth: [-180, 180], elevation: [-90, 90], distance_m: [0.1, 100], reverb_gain_db: [-40, 20], snr_db: [-20, 60],
  max_boost_db: [0, 24], target_db_spl: [0, 140], fs_db_spl: [40, 160], volume_m3: [0.5, 5000], synth_distance_m: [0.1, 50],
  rt60: [0.02, 6],
} as const

const DEFAULT: PortableChain = {
  scene: null,
  hrtf: { enabled: true, set: { builtin: SPHERE }, azimuth: 0, elevation: 0, distance_m: 1 },
  environment: { type: 'none', room: null, reverb_gain_db: 0 },
  noise: { type: 'none', snr_db: 15 },
  headphone: { mode: 'off', response: null, max_boost_db: 12 },
  level: { mode: 'off', target_db_spl: 60, fs_db_spl: 100, weighting: 'A' },
}

// ── state → file ────────────────────────────────────────────────────────────────────────────────────────────────────

export function toPortable(s: ChainState, assets: AssetRef[]): PortableChain {
  const name = (id: string | null) => assets.find((a) => a.asset_id === id)?.name ?? null
  const hrtfName = s.hrtf.asset === SPHERE ? null : name(s.hrtf.asset)
  let room: PortableChain['environment']['room'] = null
  if (s.env.type !== 'none' && s.env.asset) {
    if (s.env.asset === s.synthAssetId) {
      const used = s.synthUsed ?? s.synth
      room = { synthetic: { ...used, rt60: { ...used.rt60 } } }
    }
    else if (name(s.env.asset)) room = { file: name(s.env.asset)! }
  }
  let response: PortableChain['headphone']['response'] = null
  if (s.headphone.asset?.startsWith('lib:')) response = { library: s.headphone.asset }
  else if (s.headphone.asset && name(s.headphone.asset)) response = { file: name(s.headphone.asset)! }
  return {
    scene: s.scene,
    hrtf: { enabled: s.hrtf.enabled, set: hrtfName ? { file: hrtfName } : { builtin: SPHERE }, azimuth: s.hrtf.azimuth, elevation: s.hrtf.elevation, distance_m: s.hrtf.distance_m },
    environment: { type: room ? s.env.type : 'none', room, reverb_gain_db: s.env.reverb_gain_db },
    noise: { ...s.noise },
    headphone: { mode: response ? s.headphone.mode : 'off', response, max_boost_db: s.headphone.max_boost_db },
    level: { ...s.level },
  }
}

export function chainFile(c: PortableChain, saved: Date, app?: string): ChainFile {
  return { format: AURAL_CHAIN_FORMAT, version: AURAL_CHAIN_VERSION, saved: saved.toISOString(), ...(app ? { app } : {}), chain: c }
}

/** A file name for the download: pysqa-cadeia-2026-12-15.json */
export const chainFileName = (d: Date): string => `pysqa-cadeia-${d.toISOString().slice(0, 10)}.json`

// ── file → chain (checked) ──────────────────────────────────────────────────────────────────────────────────────────

export type ParseError = 'json' | 'format' | 'newer'

const num = (v: unknown, [lo, hi]: readonly [number, number], dflt: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt
const oneOf = <T extends string>(v: unknown, list: readonly T[], dflt: T): T => (list.includes(v as T) ? (v as T) : dflt)
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() && v.length <= 200 ? v : null)
const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {})

function synthOf(v: unknown): Synth | null {
  const o = obj(v)
  const rt60: Record<string, number> = {}
  for (const b of BANDS) {
    const x = obj(o.rt60)[b]
    if (typeof x === 'number' && Number.isFinite(x)) rt60[b] = num(x, RANGES.rt60, 0.5)
  }
  if (!Object.keys(rt60).length) return null
  return { volume_m3: num(o.volume_m3, RANGES.volume_m3, 30), distance_m: num(o.distance_m, RANGES.synth_distance_m, 2), rt60 }
}

/** Reads a chain file; every field is checked and clamped, anything unknown is dropped. */
export function parseChainFile(raw: string): { ok: true; chain: PortableChain; version: number } | { ok: false; error: ParseError } {
  let v: any
  try { v = JSON.parse(raw) } catch { return { ok: false, error: 'json' } }
  if (!v || typeof v !== 'object' || v.format !== AURAL_CHAIN_FORMAT || !Number.isInteger(v.version)) return { ok: false, error: 'format' }
  if (v.version > AURAL_CHAIN_VERSION) return { ok: false, error: 'newer' }
  const c = obj(v.chain), h = obj(c.hrtf), e = obj(c.environment), n = obj(c.noise), hp = obj(c.headphone), l = obj(c.level)
  const hset = obj(h.set)
  const room = obj(e.room)
  const synth = room.synthetic !== undefined ? synthOf(room.synthetic) : null
  const roomOut = synth ? { synthetic: synth } : text(room.file) ? { file: text(room.file)! } : null
  const resp = obj(hp.response)
  const lib = text(resp.library)
  const respOut = lib && lib.startsWith('lib:') ? { library: lib } : text(resp.file) ? { file: text(resp.file)! } : null
  const chain: PortableChain = {
    scene: text(c.scene),
    hrtf: {
      enabled: h.enabled !== false,        // files saved before the switch have no field: on
      set: text(hset.file) ? { file: text(hset.file)! } : { builtin: SPHERE },
      azimuth: num(h.azimuth, RANGES.azimuth, 0), elevation: num(h.elevation, RANGES.elevation, 0), distance_m: num(h.distance_m, RANGES.distance_m, 1),
    },
    environment: {
      type: roomOut ? oneOf(e.type, ['rir', 'brir'] as const, 'rir') : 'none',
      room: roomOut, reverb_gain_db: num(e.reverb_gain_db, RANGES.reverb_gain_db, 0),
    },
    noise: { type: oneOf(n.type, ['none', 'white', 'pink', 'brown'] as const, 'none'), snr_db: num(n.snr_db, RANGES.snr_db, 15) },
    headphone: {
      mode: respOut ? oneOf(hp.mode, ['off', 'compensate', 'simulate'] as const, 'off') : 'off',
      response: respOut, max_boost_db: num(hp.max_boost_db, RANGES.max_boost_db, 12),
    },
    level: {
      mode: oneOf(l.mode, ['off', 'spl', 'source'] as const, 'off'), target_db_spl: num(l.target_db_spl, RANGES.target_db_spl, 60),
      fs_db_spl: num(l.fs_db_spl, RANGES.fs_db_spl, 100), weighting: oneOf(l.weighting, ['A', 'Z'] as const, 'A'),
    },
  }
  if (chain.environment.room && 'synthetic' in chain.environment.room) chain.environment.type = 'rir'   // a synthetic room is a room response
  return { ok: true, chain, version: v.version }
}

// ── chain → state of this session ───────────────────────────────────────────────────────────────────────────────────

export interface Resolved {
  hrtf: ChainState['hrtf']
  env: ChainState['env']              // asset null while a synthetic room still has to be made
  noise: ChainState['noise']
  headphone: ChainState['headphone']
  level: ChainState['level']
  synth: Synth | null                 // make this synthetic room and use it as the environment
  scene: string | null
  missing: string[]                   // uploaded files the chain names that this session does not have
}

/** The chain on this session's files: a named file is matched by name and kind; what is missing falls back to the default. */
export function resolveChain(c: PortableChain, assets: AssetRef[]): Resolved {
  const missing: string[] = []
  const find = (kind: AssetRef['kind'], fileName: string) => {
    const a = assets.find((x) => x.kind === kind && x.name === fileName)
    if (!a) missing.push(fileName)
    return a?.asset_id ?? null
  }
  const hrtfId = 'file' in c.hrtf.set ? find('hrtf', c.hrtf.set.file) ?? SPHERE : SPHERE
  let env: Resolved['env'] = { type: 'none', asset: null, reverb_gain_db: c.environment.reverb_gain_db }
  let synth: Synth | null = null
  const room = c.environment.room
  if (room && 'synthetic' in room) { synth = room.synthetic; env = { ...env, type: 'rir' } }
  else if (room && 'file' in room) {
    const id = find('rir', room.file)
    if (id) env = { ...env, type: c.environment.type, asset: id }
  }
  let hp: Resolved['headphone'] = { mode: 'off', asset: null, max_boost_db: c.headphone.max_boost_db }
  const r = c.headphone.response
  if (r && 'library' in r) hp = { ...hp, mode: c.headphone.mode, asset: r.library }
  else if (r && 'file' in r) {
    const id = find('headphone', r.file)
    if (id) hp = { ...hp, mode: c.headphone.mode, asset: id }
  }
  return {
    hrtf: { enabled: c.hrtf.enabled, asset: hrtfId, azimuth: c.hrtf.azimuth, elevation: c.hrtf.elevation, distance_m: c.hrtf.distance_m },
    env, noise: { ...c.noise }, headphone: hp, level: { ...c.level }, synth,
    scene: synth || room === null ? c.scene : null,     // a scene is a synthetic room; with a file room it no longer applies
    missing,
  }
}

/** True when the chain does nothing (nothing worth remembering). */
export function isDefault(c: PortableChain): boolean {
  return JSON.stringify(c) === JSON.stringify(DEFAULT)
}

export const DEFAULT_CHAIN: PortableChain = DEFAULT
