/**
 * The state of the account tools (#383): the question on screen, what to continue after signing in, and the files that wait
 * for an account to be rebuilt.
 */
import { create } from 'zustand'
import type { GatedTool } from '../utils/accountGate'
import type { ModalPole } from '../api/frfApi'

export interface Resume { tool: GatedTool; do: 'run' | 'fit' | 'uff' | 'chart' | 'extract' | 'remove' | 'split' | 'redo' | 'new' | 'edit' | 'copy'; picked?: ModalPole[]; shorten?: boolean; testId?: string }

interface GateState {
  ask: { tool: GatedTool; resume?: Resume } | null
  pending: Resume | null        // the person is back and signed in: the page that owns the tool takes it
  locked: string[]              // names of files that could not be rebuilt without an account
  lock: (names: string[]) => void
  closeAsk: () => void
}

export const useGate = create<GateState>((set) => ({
  ask: null, pending: null, locked: [],
  lock: (names) => { if (names.length) set((s) => ({ locked: [...new Set([...s.locked, ...names])] })) },
  closeAsk: () => set({ ask: null }),
}))
