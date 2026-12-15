// The history of processing steps of this tab (#57): see utils/undoStack.ts. Not saved: a reload starts a new history.
import { create } from 'zustand'
import { EMPTY, push, prune, type UndoEntry, type UndoState } from '../utils/undoStack'

interface UndoStore extends UndoState {
  busy: boolean
  seq: number
  record: (e: Omit<UndoEntry, 'seq'>) => void
  replace: (s: UndoState) => void
  prune: (live: Set<string>) => void
  setBusy: (busy: boolean) => void
  reset: () => void
}

export const useUndo = create<UndoStore>((set) => ({
  ...EMPTY,
  busy: false,
  seq: 0,
  record: (e) => set((s) => ({ ...push(s, { ...e, seq: s.seq + 1 }), seq: s.seq + 1 })),
  replace: (n) => set({ done: n.done, undone: n.undone }),
  prune: (live) => set((s) => {
    const n = prune(s, live)
    return n === s ? s : { done: n.done, undone: n.undone }
  }),
  setBusy: (busy) => set({ busy }),
  reset: () => set({ ...EMPTY }),
}))
