/**
 * Learning paths (#118): which trail is running, on which step, and what each trail's student has done and answered
 * (localStorage `pysqa.trails`; nothing goes to the server). Pure rules in `utils/trails.ts`.
 */
import { create } from 'zustand'
import { emptyProgress, parseMemory, resumeStep, trailById, type TrailId, type TrailMemory, type TrailProgress } from '../utils/trails'

const KEY = 'pysqa.trails'

function read(): TrailMemory {
  try { return parseMemory(localStorage.getItem(KEY)) } catch { return { active: null, step: 0, progress: {} } }
}

function write(m: TrailMemory) {
  try { localStorage.setItem(KEY, JSON.stringify(m)) } catch { /* not remembered: the trail starts again next visit */ }
}

interface TrailsState extends TrailMemory {
  /** The panel folded to a small bar (this tab only). */
  folded: boolean
  /** Starts a trail where it stopped (or from the start with `fresh`). */
  start: (id: TrailId, fresh?: boolean) => void
  /** Closes the panel; the progress stays. */
  close: () => void
  go: (step: number) => void
  /** The task of a step was seen done (kept even when the screen changes afterwards). */
  achieve: (id: TrailId, stepId: string) => void
  answer: (id: TrailId, stepId: string, question: number, option: number) => void
  setFolded: (folded: boolean) => void
  /** Forget every trail's progress. */
  reset: () => void
}

const memory = (s: TrailsState): TrailMemory => ({ active: s.active, step: s.step, progress: s.progress })

export const useTrails = create<TrailsState>((set, get) => {
  const save = (patch: Partial<TrailMemory>) => {
    const m = { ...memory(get()), ...patch }
    write(m)
    set(m)
  }
  const progressOf = (id: TrailId): TrailProgress => get().progress[id] ?? emptyProgress()
  return {
    ...read(),
    folded: false,
    start: (id, fresh = false) => {
      const trail = trailById(id)
      if (!trail) return
      const p = fresh ? emptyProgress() : progressOf(id)
      const at = resumeStep(trail, p)
      save({ active: id, step: at >= trail.steps.length ? 0 : at, progress: { ...get().progress, [id]: p } })
      set({ folded: false })
    },
    close: () => save({ active: null, step: 0 }),
    go: (step) => {
      const trail = trailById(get().active)
      if (trail) save({ step: Math.min(Math.max(step, 0), trail.steps.length) })
    },
    achieve: (id, stepId) => {
      const p = progressOf(id)
      if (p.achieved.includes(stepId)) return
      save({ progress: { ...get().progress, [id]: { ...p, achieved: [...p.achieved, stepId] } } })
    },
    answer: (id, stepId, question, option) => {
      const p = progressOf(id)
      const a = [...(p.answers[stepId] ?? [])]
      if ((a[question] ?? -1) >= 0) return            // the first answer counts
      a[question] = option
      for (let i = 0; i < a.length; i++) if (a[i] === undefined) a[i] = -1
      save({ progress: { ...get().progress, [id]: { ...p, answers: { ...p.answers, [stepId]: a } } } })
    },
    setFolded: (folded) => set({ folded }),
    reset: () => save({ active: null, step: 0, progress: {} }),
  }
})
