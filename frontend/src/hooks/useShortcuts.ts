import { useEffect, useRef } from 'react'
import { useStore } from '../store/useStore'
import { toast } from '../store/useToast'
import { t } from '../i18n'
import { audioControls } from './useAudioPlayer'
import { analysisFiles } from '../utils/fileRoles'
import { redo, undo } from '../api/undoActions'
import { actionFor, neighbourId, nextView, type TargetInfo } from '../utils/shortcuts'

const INTERACTIVE = 'button,a[href],summary,[role="button"],[role="menuitem"],[role="tab"],[role="switch"],[role="checkbox"],[role="slider"],[role="option"]'

function targetInfo(el: EventTarget | null): TargetInfo {
  const e = el as HTMLElement | null
  if (!e || !e.tagName) return { tag: '', editable: false, role: null, inInteractive: false }
  return { tag: e.tagName.toUpperCase(), editable: !!e.isContentEditable, role: e.getAttribute('role'), inInteractive: !!e.closest?.(INTERACTIVE) }
}

/** Open the Metrics tab and focus the metric on screen (or the first one to choose). */
export function focusMetricSelector(): void {
  useStore.getState().openMetrics()
  const tryFocus = (left: number) => {
    const el = document.querySelector<HTMLButtonElement>('[data-shortcut="metric"]')
    if (el && !el.disabled) { el.focus(); el.scrollIntoView?.({ block: 'nearest' }) }
    else if (left > 0) requestAnimationFrame(() => tryFocus(left - 1))
  }
  requestAnimationFrame(() => tryFocus(6))
}

/**
 * The keyboard shortcuts of Post-Processing (see utils/shortcuts.ts for the rules and the list). Everything is read from the store when the
 * key is pressed, so the handler is installed once. `openHelp` shows the shortcut list.
 */
export function useShortcuts(openHelp: () => void) {
  const help = useRef(openHelp)
  help.current = openHelp

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const action = actionFor(e, targetInfo(e.target), !!document.querySelector('[role="dialog"][aria-modal="true"]'))
      if (!action) return
      const s = useStore.getState()
      switch (action) {
        case 'playPause':
          if (!audioControls.current) return
          e.preventDefault()
          audioControls.current.toggle()
          return
        case 'prevFile':
        case 'nextFile': {
          const id = neighbourId(analysisFiles(s.files).map((f) => f.audio_id), s.selectedId, action === 'prevFile' ? -1 : 1)
          if (id) { e.preventDefault(); s.selectFile(id) }
          return
        }
        case 'cycleView': {
          if (!s.selectedId) return
          const next = nextView(s.viewMode, s.metricKey !== 'none')
          s.setViewMode(next)
          s.setMetricKey('none')                  // a view replaces the metric that was open (as the view buttons do)
          return
        }
        case 'focusMetric':
          if (!s.selectedId) return
          e.preventDefault()
          focusMetricSelector()
          return
        case 'toggleDelta':
          if (s.compareIds.length === 0) { if (s.selectedId) toast.info(t('sc.noCompare')); return }
          s.setDeltaMode(!s.deltaMode)
          return
        case 'clearSection':
          if (s.selectedId && s.sections[s.selectedId]) s.setSection(s.selectedId, null)
          return
        case 'help':
          e.preventDefault()
          help.current()
          return
        case 'undo':
        case 'redo': {
          if (!s.sessionId || e.repeat) return
          e.preventDefault()
          void (action === 'undo' ? undo(s.sessionId) : redo(s.sessionId))
          return
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
