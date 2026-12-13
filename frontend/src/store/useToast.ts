import { create } from 'zustand'
import { logEvent } from './useEventLog'

export type ToastType = 'success' | 'error' | 'info'

export interface Toast {
  id: string
  type: ToastType
  message: string
}

interface ToastState {
  toasts: Toast[]
  add: (type: ToastType, message: string) => void
  remove: (id: string) => void
}

export const useToast = create<ToastState>((set) => ({
  toasts: [],
  add: (type, message) => {
    const id = crypto.randomUUID()
    logEvent(type === 'error' ? 'error' : 'info', message)     // a toast fades after 4 s; the log keeps it (issue #82)
    set((s) => ({ toasts: [...s.toasts, { id, type, message }] }))
    // Auto-dismiss after 4s
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
    }, 4000)
  },
  remove: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}))

// Convenience helpers
export const toast = {
  success: (msg: string) => useToast.getState().add('success', msg),
  error:   (msg: string) => useToast.getState().add('error',   msg),
  info:    (msg: string) => useToast.getState().add('info',    msg),
}
