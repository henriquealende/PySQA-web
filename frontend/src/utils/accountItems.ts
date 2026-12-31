/**
 * What an account keeps besides the profile (#384): Batch models, processing flows and preferences. The pure part: the format
 * of each payload, reading what the server answers with the same parsers as the files (never trusted), telling whether two
 * copies are the same, and what is worth offering to take to the account. The API is `backend/accounts/contract.py`.
 * Tested by `dev-tests/test_account_items.js`.
 */
import { parseModel } from './analysisConfig'
import { defaultFlow, parseFlow, serializeFlow, type BatchFlow } from './batchFlow'
import { modelNeeds } from './batchModels'
import type { BatchModel } from '../types'

export type ItemKind = 'batch_model' | 'batch_flow' | 'preferences' | 'sensors' | 'targets'
export interface ItemSummary { id: string; kind: ItemKind; name: string; revision: number; updated_at: string }
export interface Item extends ItemSummary { payload: Record<string, unknown> }

export const PREFERENCES_NAME = 'default'
export const MAX_ITEM_NAME = 120
export const MAX_MODEL_NAME = 40        // the model's own limit (parseModel)
export const MAX_MODELS = 20            // models of one set-up
export const MODEL_FORMAT = 'pysqa-batch-model'
export const PREFS_FORMAT = 'pysqa-preferences'

export interface SyncedPrefs { theme: 'system' | 'dark' | 'light'; language: 'pt' | 'en'; startPage: 'home' | 'post-processing' }

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)

// ── the server's answers ──
export function parseSummary(v: unknown): ItemSummary | null {
  if (!isObj(v) || typeof v.id !== 'string' || !/^[0-9a-fA-F-]{36}$/.test(v.id) || typeof v.name !== 'string') return null
  if (!['batch_model', 'batch_flow', 'preferences', 'sensors', 'targets'].includes(v.kind) || !Number.isInteger(v.revision)) return null
  return { id: v.id, kind: v.kind as ItemKind, name: v.name.slice(0, MAX_ITEM_NAME), revision: v.revision, updated_at: typeof v.updated_at === 'string' ? v.updated_at : '' }
}
export function parseItemList(body: unknown): ItemSummary[] | null {
  if (!isObj(body) || !Array.isArray(body.items)) return null
  return body.items.map(parseSummary).filter((i): i is ItemSummary => !!i)
}
export function parseItem(body: unknown): Item | null {
  const head = parseSummary(body)
  return head && isObj(body) && isObj(body.payload) ? { ...head, payload: body.payload } : null
}

// ── payloads ──
export const modelPayload = (m: BatchModel): Record<string, unknown> => ({ format: MODEL_FORMAT, version: 1, model: m })
/** The model of a saved item, under the item's name (a rename in the account changes only that); null when it is not one. */
export function readModel(payload: unknown, name: string): BatchModel | null {
  if (!isObj(payload) || payload.format !== MODEL_FORMAT || payload.version !== 1) return null
  const m = parseModel(payload.model)
  return m && { ...m, name: name.slice(0, MAX_MODEL_NAME) }
}

/** A flow is kept exactly as the file of *Save flow*. */
export const flowPayload = (f: BatchFlow): Record<string, unknown> => JSON.parse(serializeFlow(f))
/** Throws like `parseFlow` (`flow.err.*`). */
export function readFlow(payload: unknown): BatchFlow {
  if (!isObj(payload) || payload.format === undefined) throw new Error('flow.err.format')
  return parseFlow(payload)
}

export const prefsPayload = (p: SyncedPrefs): Record<string, unknown> => ({ format: PREFS_FORMAT, version: 1, theme: p.theme, language: p.language, startPage: p.startPage })
/** The preferences of a saved item; a value this version does not know is left out. Null when there is none. */
export function readPrefs(payload: unknown): Partial<SyncedPrefs> | null {
  if (!isObj(payload) || payload.format !== PREFS_FORMAT || payload.version !== 1) return null
  const out: Partial<SyncedPrefs> = {}
  if (['system', 'dark', 'light'].includes(payload.theme)) out.theme = payload.theme
  if (['pt', 'en'].includes(payload.language)) out.language = payload.language
  if (['home', 'post-processing'].includes(payload.startPage)) out.startPage = payload.startPage
  return Object.keys(out).length ? out : null
}

// ── sameness ──
/** JSON with sorted keys: the database gives the keys back in its own order. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  if (isObj(v)) return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`
  return JSON.stringify(v) ?? 'null'
}
/** A model without what is only of this screen (its id and whether its column is on). */
export const sameModel = (a: BatchModel, b: BatchModel): boolean => {
  const content = (m: BatchModel) => canonical({ ...parseModel(m), id: undefined, on: undefined, name: m.name.trim() })
  return content(a) === content(b)
}
const cleanFlow = (f: BatchFlow): BatchFlow => parseFlow(serializeFlow(f))
export const sameFlow = (a: BatchFlow, b: BatchFlow): boolean => canonical(cleanFlow(a)) === canonical(cleanFlow(b))
export const samePrefs = (mine: SyncedPrefs, theirs: Partial<SyncedPrefs>): boolean =>
  (Object.keys(theirs) as (keyof SyncedPrefs)[]).every((k) => theirs[k] === mine[k])

/** The example flow a new browser starts with (its block ids are random): nothing of the person's. */
export function isDefaultFlow(f: BatchFlow): boolean {
  const noIds = (x: BatchFlow) => canonical({ ...x, trunk: x.trunk.map((b) => ({ ...b, id: '' })), branches: x.branches.map((b) => ({ ...b, id: '', blocks: b.blocks.map((k) => ({ ...k, id: '' })) })) })
  return noIds(cleanFlow(f)) === noIds(cleanFlow(defaultFlow()))
}

/** Does the flow hold names of files (the golden part of a limit, the groups by name)? They go to the account with it. */
export const flowNamesFiles = (f: BatchFlow): boolean =>
  !!f.groups?.trim() || f.branches.some((br) => br.blocks.some((b) => b.type === 'limit' && !!String(b.params.golden ?? '').trim()))

// ── taking what is in the browser to the account ──
export const worthModel = (m: BatchModel): boolean => modelNeeds(m).length > 0 || m.intercept !== 0
export const worthPrefs = (p: SyncedPrefs): boolean => p.theme !== 'system' || p.language !== 'pt' || p.startPage !== 'home'

/** `name`, or `name (2)`, `name (3)` ... the first one not taken, within `max` characters. */
export function freeName(name: string, taken: ReadonlySet<string>, max = MAX_ITEM_NAME): string {
  const base = name.trim().slice(0, max)
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) {
    const end = ` (${n})`
    const next = base.slice(0, max - end.length).trimEnd() + end
    if (!taken.has(next)) return next
  }
}

export interface LocalWork { models: BatchModel[]; flow: BatchFlow; prefs: SyncedPrefs }
export interface OfferRow {
  key: string
  kind: ItemKind
  name: string
  payload: Record<string, unknown>
  /** The item of the account with this name and another content: the person chooses. */
  remote?: Item
}

/** The names under which something of the browser may already be in the account: their payloads are needed to compare. */
export function offerNames(local: LocalWork, flowName: string, unnamed: string): { kind: ItemKind; name: string }[] {
  return localRows(local, flowName, unnamed).map((r) => ({ kind: r.kind, name: r.name }))
}

function localRows(local: LocalWork, flowName: string, unnamed: string): OfferRow[] {
  const rows: OfferRow[] = []
  const names = new Set<string>()
  local.models.filter(worthModel).forEach((m, i) => {
    const name = freeName(m.name.trim() || unnamed, names, MAX_MODEL_NAME)
    names.add(name)
    rows.push({ key: `model-${i}`, kind: 'batch_model', name, payload: modelPayload({ ...m, name }) })
  })
  if (!isDefaultFlow(local.flow)) rows.push({ key: 'flow', kind: 'batch_flow', name: flowName, payload: flowPayload(local.flow) })
  if (worthPrefs(local.prefs)) rows.push({ key: 'prefs', kind: 'preferences', name: PREFERENCES_NAME, payload: prefsPayload(local.prefs) })
  return rows
}

/** What to offer: what is worth taking and not already there. `remote` holds the account's items with the names of `offerNames`. */
export function offerRows(local: LocalWork, remote: Item[], flowName: string, unnamed: string): OfferRow[] {
  return localRows(local, flowName, unnamed).flatMap((row) => {
    const there = remote.find((i) => i.kind === row.kind && i.name === row.name)
    if (!there) return [row]
    let same = false
    try {
      if (row.kind === 'batch_model') { const m = readModel(there.payload, there.name); same = !!m && sameModel(m, readModel(row.payload, row.name)!) }
      else if (row.kind === 'batch_flow') same = sameFlow(readFlow(there.payload), local.flow)
      else { const p = readPrefs(there.payload); same = !!p && samePrefs(local.prefs, p) }
    } catch { /* unreadable here (a newer format): a different content */ }
    return same ? [] : [{ ...row, remote: there }]
  })
}

/** Accounts this browser already asked, by creation time (no name or e-mail is kept). */
export function parseAsked(raw: string | null): string[] {
  try {
    const v: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(-20) : []
  } catch { return [] }
}
