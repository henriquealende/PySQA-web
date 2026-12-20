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
  setFlow: (flow) => {
    try { localStorage.setItem(KEY, JSON.stringify({ format: 'pysqa-batch-flow', version: 1, flow })) } catch { /* full or blocked */ }
    set({ flow })
  },
  setResult: (result) => set({ result }),
  setView: (view) => set({ view }),
  setToTable: (toTable) => set({ toTable }),
}))
