/**
 * The sensor library (#401): microphones, accelerometers and hammers with their sensitivity and the date of their calibration.
 * The pure part; tested by `dev-tests/test_sensors.js`.
 *
 * A sensor is only a source of numbers: choosing one fills the same fields as typing and goes through the same path. What a
 * file or channel keeps is a copy (a `SensorSnapshot`), so editing or deleting the sensor never changes anything calibrated.
 * Everything read back (server, project file, CSV, browser storage) is checked here and never trusted. The server has the same
 * rules (`backend/accounts/sensors.py`).
 */

export type SensorKind = 'microphone' | 'accelerometer' | 'hammer' | 'other'
/** The units a sensitivity is kept in. mV/g is accepted on input and converted. */
export type SensorUnit = 'mV/Pa' | 'mV/(m/s2)' | 'mV/N'
export type InputUnit = SensorUnit | 'mV/g'
/** What a channel measures. */
export type Quantity = 'pressure' | 'acceleration' | 'force'

export const SENSOR_KINDS: SensorKind[] = ['microphone', 'accelerometer', 'hammer', 'other']
export const SENSOR_UNITS: SensorUnit[] = ['mV/Pa', 'mV/(m/s2)', 'mV/N']
export const STANDARD_G = 9.80665
export const MAX_SENSORS = 200
export const MAX_NAME = 80
export const MAX_FIELD = 80
export const MAX_VALIDITY_MONTHS = 600
export const SOON_DAYS = 30

const UNIT_OF: Record<Quantity, SensorUnit> = { pressure: 'mV/Pa', acceleration: 'mV/(m/s2)', force: 'mV/N' }
const KIND_UNIT: Partial<Record<SensorKind, SensorUnit>> = { microphone: 'mV/Pa', accelerometer: 'mV/(m/s2)', hammer: 'mV/N' }
export const unitOfQuantity = (q: Quantity): SensorUnit => UNIT_OF[q]
/** The unit a kind of sensor must have (`other` takes any). */
export const unitOfKind = (k: SensorKind): SensorUnit | null => KIND_UNIT[k] ?? null
export const unitText = (u: SensorUnit): string => (u === 'mV/(m/s2)' ? 'mV/(m/s²)' : u)

/** The range a sensitivity may have. A microphone's is the range `/calibrate` accepts. */
export const sensitivityRange = (u: SensorUnit): [number, number] => (u === 'mV/Pa' ? [1e-3, 1e5] : [1e-4, 1e5])
export const FS_RANGE: [number, number] = [1e-3, 1e3]

export const fromInputUnit = (value: number, unit: InputUnit): { value: number; unit: SensorUnit } =>
  unit === 'mV/g' ? { value: value / STANDARD_G, unit: 'mV/(m/s2)' } : { value, unit }

export interface SensorSnapshot {
  name: string
  kind: SensorKind
  maker: string
  model: string
  serial: string
  sensitivity: number
  unit: SensorUnit
  fsVoltage: number
  /** 'YYYY-MM-DD' or '' when not said. */
  calibratedOn: string
  validityMonths: number | null
}
export interface Sensor extends SensorSnapshot { id: string }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g
export const cleanText = (v: unknown, max = MAX_FIELD): string =>
  typeof v === 'string' ? v.replace(CONTROL, ' ').trim().slice(0, max).trim() : ''

const inRange = (v: unknown, [lo, hi]: [number, number]): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi

// ── dates: calendar dates only, never a time zone ──
export function parseDate(s: unknown): { y: number; m: number; d: number } | null {
  const got = typeof s === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) : null
  if (!got) return null
  const [y, m, d] = [Number(got[1]), Number(got[2]), Number(got[3])]
  return y >= 1900 && y <= 2999 && m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m) ? { y, m, d } : null
}
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const pad = (n: number) => String(n).padStart(2, '0')
/** The person's own calendar day. */
export const todayText = (now = new Date()): string => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`

/** `months` after the date; a day the target month does not have becomes its last day (31 January + 1 month = 28 or 29 February). */
export function addMonths(date: string, months: number): string {
  const p = parseDate(date)
  if (!p) return ''
  const total = p.y * 12 + (p.m - 1) + months
  const y = Math.floor(total / 12), m = (total % 12) + 1
  return `${y}-${pad(m)}-${pad(Math.min(p.d, daysIn(y, m)))}`
}
const dayNumber = (date: string): number => {
  const p = parseDate(date)!
  return Math.round(Date.UTC(p.y, p.m - 1, p.d) / 86_400_000)
}

export interface Expiry { state: 'none' | 'ok' | 'soon' | 'expired'; date: string; days: number }
/** The calibration is valid up to and including the expiry date; 'soon' = it ends within 30 days. */
export function expiryOf(s: Pick<SensorSnapshot, 'calibratedOn' | 'validityMonths'>, today = todayText()): Expiry {
  if (!parseDate(s.calibratedOn) || !s.validityMonths || !parseDate(today)) return { state: 'none', date: '', days: 0 }
  const date = addMonths(s.calibratedOn, s.validityMonths)
  if (!parseDate(date)) return { state: 'none', date: '', days: 0 }
  const days = dayNumber(date) - dayNumber(today)
  return { state: days < 0 ? 'expired' : days <= SOON_DAYS ? 'soon' : 'ok', date, days }
}
/** A date-only value in the person's language, without moving it across a time zone. */
export function dateText(date: string, locale: string): string {
  const p = parseDate(date)
  return p ? new Date(Date.UTC(p.y, p.m - 1, p.d)).toLocaleDateString(locale, { timeZone: 'UTC' }) : ''
}

// ── reading ──
/** A snapshot from anywhere, or null when it is not a valid one. */
export function parseSnapshot(v: unknown): SensorSnapshot | null {
  if (!isObj(v)) return null
  const name = cleanText(v.name, MAX_NAME)
  const kind = SENSOR_KINDS.find((k) => k === v.kind)
  const unit = SENSOR_UNITS.find((u) => u === v.unit)
  if (!name || !kind || !unit || (KIND_UNIT[kind] && KIND_UNIT[kind] !== unit)) return null
  if (!inRange(v.sensitivity, sensitivityRange(unit)) || !inRange(v.fsVoltage, FS_RANGE)) return null
  const months = v.validityMonths
  return {
    name, kind, maker: cleanText(v.maker), model: cleanText(v.model), serial: cleanText(v.serial),
    sensitivity: v.sensitivity, unit, fsVoltage: v.fsVoltage,
    calibratedOn: parseDate(v.calibratedOn) ? (v.calibratedOn as string) : '',
    validityMonths: typeof months === 'number' && Number.isInteger(months) && months >= 1 && months <= MAX_VALIDITY_MONTHS ? months : null,
  }
}
export function parseSensor(v: unknown): Sensor | null {
  const snap = parseSnapshot(v)
  const id = isObj(v) && typeof v.id === 'string' && /^[A-Za-z0-9_-]{4,64}$/.test(v.id) ? v.id : ''
  return snap && id ? { id, ...snap } : null
}
export const snapshotOf = (s: SensorSnapshot): SensorSnapshot => ({
  name: s.name, kind: s.kind, maker: s.maker, model: s.model, serial: s.serial, sensitivity: s.sensitivity, unit: s.unit,
  fsVoltage: s.fsVoltage, calibratedOn: s.calibratedOn, validityMonths: s.validityMonths,
})
export const newSensorId = (): string => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`

// ── the account's item ──
export const SENSORS_FORMAT = 'pysqa-sensors'
export const sensorsPayload = (list: Sensor[]): Record<string, unknown> => ({ format: SENSORS_FORMAT, version: 1, sensors: list })
/** The sensors of the account's item; an entry that is not valid is left out. Null when the item is not a list of sensors. */
export function readSensors(payload: unknown): Sensor[] | null {
  if (!isObj(payload) || payload.format !== SENSORS_FORMAT || payload.version !== 1 || !Array.isArray(payload.sensors)) return null
  const seen = new Set<string>()
  return payload.sensors.slice(0, MAX_SENSORS).map(parseSensor).filter((s): s is Sensor => !!s && !seen.has(s.id) && !!seen.add(s.id))
}

// ── which sensor fits which channel ──
/** A sensor is offered where its unit fits, whatever its kind says (a microphone never calibrates a force or an acceleration). */
export const fits = (s: Pick<SensorSnapshot, 'unit'>, quantities: Quantity[]): boolean => quantities.some((q) => UNIT_OF[q] === s.unit)
/**
 * The quantities a System Analysis channel may be: an input is a force; a response is what "The response is" says
 * (velocity and displacement have no sensor unit here; "not said" may be an accelerometer or a microphone).
 */
export function channelQuantities(role: 'input' | 'output', responseType: 'none' | 'acceleration' | 'velocity' | 'displacement'): Quantity[] {
  if (role === 'input') return ['force']
  return responseType === 'acceleration' ? ['acceleration'] : responseType === 'none' ? ['acceleration', 'pressure'] : []
}

// ── System Analysis channels ──
/** The calibration of a time record in volts, as `/api/frf` takes it (snake case on purpose). */
export interface ChannelCalibration { sensitivity: number; unit: SensorUnit; fs_voltage: number }
/** What to send: only the chosen channels, and only a unit that fits their role now. */
export function usableCalibration(
  all: Record<string, ChannelCalibration> | undefined, excitations: string[], responses: string[],
  responseType: 'none' | 'acceleration' | 'velocity' | 'displacement',
): Record<string, ChannelCalibration> {
  const out: Record<string, ChannelCalibration> = {}
  const add = (id: string, role: 'input' | 'output') => {
    const c = all?.[id]
    if (c && c.sensitivity >= sensitivityRange(c.unit)[0] && c.sensitivity <= sensitivityRange(c.unit)[1] && c.fs_voltage >= FS_RANGE[0]
      && c.fs_voltage <= FS_RANGE[1] && channelQuantities(role, responseType).some((q) => UNIT_OF[q] === c.unit)) out[id] = c
  }
  excitations.forEach((id) => add(id, 'input'))
  responses.filter((id) => !excitations.includes(id)).forEach((id) => add(id, 'output'))
  return out
}
/** Units a channel name may carry ("Força (N)") that say the record is already physical. The server has the same list. */
export const PHYSICAL_UNITS = [
  'N', 'mN', 'kN', 'MN', 'lbf', 'kgf', 'g', 'mg', 'gn', 'm/s²', 'm/s2', 'm/s^2', 'mm/s²', 'mm/s2', 'ft/s²', 'ft/s2', 'in/s²', 'in/s2',
  'm/s', 'mm/s', 'in/s', 'm', 'mm', 'cm', 'µm', 'um', 'Pa', 'mPa', 'µPa', 'uPa', 'hPa', 'kPa', 'MPa',
]
/** The name ends with a physical unit in parentheses or brackets. "Ponto (1)" and "Acel (V)" do not. */
export function nameHasPhysicalUnit(name: string): boolean {
  const m = /(?:\(([^()[\]]*)\)|\[([^()[\]]*)\])\s*$/.exec(name)
  return !!m && PHYSICAL_UNITS.includes((m[1] ?? m[2]).trim())
}
/** A channel in volts (or a WAV's full scale): one already in physical units, by its unit or its name, is not scaled again. */
export const canCalibrate = (c: { kind: string; unit: string; name?: string }): boolean =>
  c.kind === 'time' && ['', 'V'].includes(c.unit.trim()) && !nameHasPhysicalUnit(c.name ?? '')
/** The sensor of a channel, while the channel's calibration is still the sensor's own. */
export const channelSensorOf = (cal: ChannelCalibration | undefined, sensor: SensorSnapshot | undefined): SensorSnapshot | null =>
  cal && sensor && cal.sensitivity === sensor.sensitivity && cal.unit === sensor.unit && cal.fs_voltage === sensor.fsVoltage ? sensor : null

// ── what a calibrated file keeps ──
export interface FileCalibration { sensitivityMvPa: number; fsVoltage: number }
/**
 * A sensor used to calibrate a file: its copy and the calibration the file got from it. `channel` (from 0) only for a
 * multichannel recording, where each channel may have had its own microphone.
 */
export interface SensorUse { sensor: SensorSnapshot; file: FileCalibration; channel?: number }

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b))
/** The uses that still say what the file has: with another calibration (typed, measured, cleared) none of them holds. */
export function currentUses(uses: SensorUse[] | undefined, sensitivityMvPa: number | null | undefined, fsVoltage = 1): SensorUse[] {
  if (!uses || sensitivityMvPa == null) return []
  return uses.filter((u) => near(u.file.sensitivityMvPa, sensitivityMvPa) && near(u.file.fsVoltage, fsVoltage))
}
/** The use of a sensor chosen for a calibration, or none when the values are not the sensor's own. */
export function useOfChoice(sensor: SensorSnapshot | null, sensitivityMvPa: number, fsVoltage: number): SensorUse[] {
  return sensor && sensor.unit === 'mV/Pa' && sensor.sensitivity === sensitivityMvPa && sensor.fsVoltage === fsVoltage
    ? [{ sensor: snapshotOf(sensor), file: { sensitivityMvPa, fsVoltage } }] : []
}
/**
 * The sensor behind a microphone calibration of Data Acquisition (kept as Pa at full scale), or null: the sensor's own
 * values must give that number, else it was measured or typed differently.
 */
export function sensorOfMic(calibrationPa: number | null | undefined, sensor: unknown): SensorSnapshot | null {
  const s = parseSnapshot(sensor)
  return s && s.unit === 'mV/Pa' && calibrationPa != null && near(calibrationPa, (s.fsVoltage * 1000) / s.sensitivity) ? s : null
}

export function parseUses(v: unknown): SensorUse[] {
  if (!Array.isArray(v)) return []
  return v.slice(0, 16).flatMap((u): SensorUse[] => {
    if (!isObj(u) || !isObj(u.file)) return []
    const sensor = parseSnapshot(u.sensor)
    const { sensitivityMvPa: s, fsVoltage: f } = u.file
    if (!sensor || sensor.unit !== 'mV/Pa' || typeof s !== 'number' || !(s > 0) || !Number.isFinite(s) || typeof f !== 'number' || !(f > 0) || !Number.isFinite(f)) return []
    const ch = u.channel
    return [{ sensor, file: { sensitivityMvPa: s, fsVoltage: f }, ...(typeof ch === 'number' && Number.isInteger(ch) && ch >= 0 && ch < 64 ? { channel: ch } : {}) }]
  })
}

// ── writing it out ──
export interface SensorWords {
  kind: (k: SensorKind) => string
  serial: string
  calibratedOn: string
  validity: (months: number) => string
}
/** One line for the metadata of an export. It starts with the kind, never with a text the person typed (no formula in a cell). */
export function sensorLine(s: SensorSnapshot, w: SensorWords): string {
  const made = [s.maker, s.model].filter(Boolean).join(' ')
  return [
    `${w.kind(s.kind)}: ${s.name}`, made, s.serial ? `${w.serial} ${s.serial}` : '',
    `${Number(s.sensitivity.toPrecision(6))} ${unitText(s.unit)}`,
    s.calibratedOn ? `${w.calibratedOn} ${s.calibratedOn}` : '', s.validityMonths ? w.validity(s.validityMonths) : '',
  ].filter(Boolean).join('; ')
}

// ── CSV ──
export const CSV_COLUMNS = ['name', 'kind', 'maker', 'model', 'serial', 'sensitivity', 'unit', 'fs_voltage', 'calibration_date', 'validity_months'] as const
export const MAX_CSV_BYTES = 256 * 1024
/** A cell a spreadsheet would run as a formula is written with a leading apostrophe. */
const FORMULA = /^[=+\-@\t\r]/
const cell = (v: string): string => {
  const safe = FORMULA.test(v) ? `'${v}` : v
  return /[",;\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}
export function sensorsCsv(list: SensorSnapshot[]): string {
  const rows = list.map((s) => [s.name, s.kind, s.maker, s.model, s.serial, String(s.sensitivity), unitText(s.unit).replace('²', '2'), String(s.fsVoltage), s.calibratedOn, s.validityMonths ? String(s.validityMonths) : ''])
  return [[...CSV_COLUMNS], ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

/** Rows of cells of a CSV with `sep`, quotes as in RFC 4180. */
export function csvRows(text: string, sep: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], value = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { value += '"'; i++ }
      else if (c === '"') quoted = false
      else value += c
    } else if (c === '"' && value === '') quoted = true
    else if (c === sep) { row.push(value); value = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(value); rows.push(row); row = []; value = ''
    } else value += c
  }
  if (value !== '' || row.length) { row.push(value); rows.push(row) }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

const UNIT_NAMES: Record<string, InputUnit> = {
  'mv/pa': 'mV/Pa', 'mv/n': 'mV/N', 'mv/g': 'mV/g', 'mv/(m/s2)': 'mV/(m/s2)', 'mv/(m/s^2)': 'mV/(m/s2)', 'mv/m/s2': 'mV/(m/s2)', 'mv/m/s^2': 'mV/(m/s2)',
}
export interface CsvRead { sensors: SensorSnapshot[]; rejected: number[]; error?: 'header' | 'size' }
/** The sensors of a CSV (the one of the export, or with `;` and decimal commas). `rejected` = line numbers left out, from 1. */
export function parseSensorsCsv(text: string): CsvRead {
  if (text.length > MAX_CSV_BYTES) return { sensors: [], rejected: [], error: 'size' }
  const clean = text.replace(/^\ufeff/, '')
  const first = clean.split(/\r?\n/, 1)[0] ?? ''
  const sep = first.split(';').length > first.split(',').length ? ';' : ','
  const rows = csvRows(clean, sep)
  const head = (rows[0] ?? []).map((h) => h.trim().toLowerCase())
  if (!['name', 'kind', 'sensitivity', 'unit'].every((h) => head.includes(h))) return { sensors: [], rejected: [], error: 'header' }
  const out: CsvRead = { sensors: [], rejected: [] }
  rows.slice(1).forEach((r, i) => {
    const get = (name: string) => {
      const v = (r[head.indexOf(name)] ?? '').trim()
      return v.startsWith("'") && FORMULA.test(v.slice(1)) ? v.slice(1) : v
    }
    const number = (v: string) => (v === '' ? NaN : Number(sep === ';' ? v.replace(',', '.') : v))
    const given = UNIT_NAMES[get('unit').toLowerCase().replace(/\s+/g, '').replace('²', '2')]
    const value = given ? fromInputUnit(number(get('sensitivity')), given) : null
    const fs = get('fs_voltage'), months = get('validity_months'), date = get('calibration_date')
    const snap = value && out.sensors.length < MAX_SENSORS && (!date || parseDate(date)) && (!months || Number.isInteger(number(months)))
      ? parseSnapshot({
        name: get('name'), kind: get('kind').toLowerCase(), maker: get('maker'), model: get('model'), serial: get('serial'),
        sensitivity: value.value, unit: value.unit, fsVoltage: fs ? number(fs) : 1, calibratedOn: date,
        validityMonths: months ? number(months) : null,
      }) : null
    if (snap && (!months || snap.validityMonths != null)) out.sensors.push(snap)
    else out.rejected.push(i + 2)
  })
  return out
}
/** An imported list joined to the one there: a row with the same kind, name and serial replaces that sensor, the others are added. */
export function mergeSensors(list: Sensor[], incoming: SensorSnapshot[], newId: () => string = newSensorId): { list: Sensor[]; added: number; updated: number; left: number } {
  const out = [...list]
  let added = 0, updated = 0, left = 0
  const key = (s: SensorSnapshot) => `${s.kind}\n${s.name}\n${s.serial}`
  for (const s of incoming) {
    const i = out.findIndex((o) => key(o) === key(s))
    if (i >= 0) { out[i] = { ...s, id: out[i].id }; updated++ }
    else if (out.length < MAX_SENSORS) { out.push({ ...s, id: newId() }); added++ }
    else left++
  }
  return { list: out, added, updated, left }
}
