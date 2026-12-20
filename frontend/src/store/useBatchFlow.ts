import { create } from 'zustand'
import { defaultFlow, parseFlow, type BatchFlow, type FlowResult } from '../utils/batchFlow'

// The processing flow of the Batch page (#174): the chain being edited (kept in this browser, localStorage `pysqa.batchFlow`),
// the last run (this tab only, like batchResult) and which part of the page is shown (table of metrics or flow).
const KEY = 'pysqa.batchFlow'

function load(): BatchFlow {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return parseFlow(raw)
  } catch { /* storage blocked or an old/broken copy: start again */ }
  return defaultFlow()
}

export type BatchView = 'table' | 'flow'

interface FlowState {
  flow: BatchFlow
  result: FlowResult | null
  view: BatchView
  toTable: boolean                       // the single values of the flow become columns of the Batch table
  groupEdits: Record<string, string>     // groups chosen by hand per file (#188; '' = no group), over the rule of the flow; saved in the project
  setGroupEdit: (audioId: string, group: string | null) => void
  setGroupEdits: (g: Record<string, string>) => void
  setFlow: (f: BatchFlow) => void
  setResult: (r: FlowResult | null) => void
  setView: (v: BatchView) => void
  setToTable: (v: boolean) => void
}

export const useBatchFlow = create<FlowState>((set) => ({
  flow: load(),
  result: null,
  view: 'table',
  toTable: true,
  groupEdits: {},
  setGroupEdit: (audioId, group) => set(s => {
    const g = { ...s.groupEdits }
    if (group == null) delete g[audioId]; else g[audioId] = group.slice(0, 40)
    return { groupEdits: g }
  }),
  setGroupEdits: (groupEdits) => set({ groupEdits }),
  setFlow: (flow) => {
    try { localStorage.setItem(KEY, JSON.stringify({ format: 'pysqa-batch-flow', version: 1, flow })) } catch { /* full or blocked */ }
    set({ flow })
  },
  setResult: (result) => set({ result }),
  setView: (view) => set({ view }),
  setToTable: (toTable) => set({ toTable }),
}))
