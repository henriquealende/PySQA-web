/**
 * Which notices the user closed (issue #82). × closes a notice in this tab (sessionStorage); "Don't show again" hides an informative notice
 * in this browser for good (localStorage), until Settings > "Show hidden notices again". Keys come from noticeKey (utils/eventLog.ts).
 */
import { create } from 'zustand'

const CLOSED = 'pysqa.notices.closed'
const HIDDEN = 'pysqa.notices.hidden'

const load = (store: Storage | undefined, k: string): string[] => {
  try { const v = JSON.parse(store?.getItem(k) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(-300) : [] } catch { return [] }
}
const keep = (store: Storage | undefined, k: string, v: string[]) => { try { store?.setItem(k, JSON.stringify(v.slice(-300))) } catch { /* not remembered */ } }
const ss = typeof sessionStorage !== 'undefined' ? sessionStorage : undefined
const ls = typeof localStorage !== 'undefined' ? localStorage : undefined

interface NoticeState {
  closed: string[]
  hidden: string[]
  close: (key: string) => void
  hide: (id: string) => void
  showHiddenAgain: () => void
}

export const useNotices = create<NoticeState>((set, get) => ({
  closed: load(ss, CLOSED),
  hidden: load(ls, HIDDEN),
  close: (key) => { const closed = [...new Set([...get().closed, key])]; set({ closed }); keep(ss, CLOSED, closed) },
  hide: (id) => { const hidden = [...new Set([...get().hidden, id])]; set({ hidden }); keep(ls, HIDDEN, hidden) },
  showHiddenAgain: () => { set({ hidden: [], closed: [] }); keep(ls, HIDDEN, []); keep(ss, CLOSED, []) },
}))
