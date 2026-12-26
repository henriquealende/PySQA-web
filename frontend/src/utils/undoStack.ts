// Undo / redo of processing steps (#57): pure part, tested by dev-tests/test_undo.js.
// A step is what one processing action made: one derived file (filter, window, weighting, loudness, order filter) or several
// (order split). Undo deletes the files; redo asks the server for them again with the same ids and bodies, which gives the same
// data bit for bit (the same mechanism as the session recovery), so results and Batch rows keyed by the id stay valid.

export interface StepFile {
  audioId: string
  name: string
  path: string                          // the endpoint that remakes it (an order-split part is remade as its order-filter step)
  body: Record<string, unknown>
  parents: string[]
}

/** What the files looked like in the app when they were undone, put back on redo. */
export interface FileSnapshot { cal: number | null; fsv: number | null; channels: { metric: number; view: number[] } | null }

export interface UndoEntry {
  seq: number
  kind: StepKind
  detail: string                        // numbers of the step (cut-off, curve, orders...), language-neutral
  sourceId: string                      // the file it was made from
  sourceName: string
  files: StepFile[]
  selectedBefore: string | null         // the file on screen before the step: shown again by undo
  selectedAfter: string | null          // the file on screen after it (null: the step did not change it)
  snapshot?: Record<string, FileSnapshot>
}

export interface UndoState { done: UndoEntry[]; undone: UndoEntry[] }

export const EMPTY: UndoState = { done: [], undone: [] }
export const MAX_STEPS = 30

export type StepKind = 'filter' | 'window' | 'fade' | 'weighting' | 'loudness' | 'orderFilter' | 'orderSplit' | 'other'

/** A new step: it goes on top and clears what could be redone (as in any editor). The oldest steps fall off past MAX_STEPS. */
export function push(s: UndoState, e: UndoEntry): UndoState {
  return { done: [...s.done, e].slice(-MAX_STEPS), undone: [] }
}

export function canUndo(s: UndoState): boolean { return s.done.length > 0 }
export function canRedo(s: UndoState): boolean { return s.undone.length > 0 }

/** The step undo works on and the state once it is done (the step moves to the redo list, with its snapshot). */
export function afterUndo(s: UndoState, snapshot: Record<string, FileSnapshot>): { entry: UndoEntry | null; state: UndoState } {
  const entry = s.done[s.done.length - 1]
  if (!entry) return { entry: null, state: s }
  return { entry, state: { done: s.done.slice(0, -1), undone: [...s.undone, { ...entry, snapshot }] } }
}

export function afterRedo(s: UndoState): { entry: UndoEntry | null; state: UndoState } {
  const entry = s.undone[s.undone.length - 1]
  if (!entry) return { entry: null, state: s }
  const { snapshot: _drop, ...clean } = entry
  return { entry, state: { done: [...s.done, clean], undone: s.undone.slice(0, -1) } }
}

/**
 * Keep the history true to the file list: a done step whose files were removed by hand can no longer be undone, and an undone
 * step whose source (or another parent) is gone can no longer be redone. Steps above a dropped one in the same list depend on
 * nothing of it, so they stay.
 */
export function prune(s: UndoState, live: Set<string>): UndoState {
  const done = s.done.filter((e) => e.files.every((f) => live.has(f.audioId)))
  const undone = s.undone.filter((e) => e.files.every((f) => f.parents.every((p) => live.has(p) || madeByUndone(s.undone, p))))
  return done.length === s.done.length && undone.length === s.undone.length ? s : { done, undone }
}
const madeByUndone = (list: UndoEntry[], id: string) => list.some((e) => e.files.some((f) => f.audioId === id))

const num = (v: unknown) => (typeof v === 'number' ? (Math.abs(v) >= 100 ? v.toFixed(0) : String(+v.toPrecision(3))) : String(v))

/** The kind of a step and its numbers, from the endpoint and the body sent. */
export function describe(path: string, body: Record<string, unknown>, nFiles = 1): { kind: StepKind; detail: string } {
  const end = path.split('/').pop() ?? ''
  switch (end) {
    case 'filter': {
      const c = body.cutoff
      const hz = Array.isArray(c) ? `${num(c[0])}–${num(c[1])} Hz` : c != null ? `${num(c)} Hz` : body.fundamental != null ? `f0 ${num(body.fundamental)} Hz` : ''
      return { kind: 'filter', detail: [body.filter_type, hz].filter(Boolean).join(' ') }
    }
    case 'window': return { kind: 'window', detail: String(body.window_type ?? '') }
    case 'fade': return { kind: 'fade', detail: `${num(body.fade_in_ms)} / ${num(body.fade_out_ms)} ms` }
    case 'weighting': return { kind: 'weighting', detail: String(body.curve ?? '') }
    case 'loudness_adj': return { kind: 'loudness', detail: '' }
    case 'order-filter': return { kind: nFiles > 1 ? 'orderSplit' : 'orderFilter', detail: `${body.vk_orders ?? ''}` }
    case 'order-split': return { kind: 'orderSplit', detail: `${body.vk_orders ?? ''}` }
    default: return { kind: 'other', detail: '' }
  }
}
