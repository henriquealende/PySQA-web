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

/** Open the folded block of the side panel that holds the metric selector (and, on a phone, the panel itself), then focus the selector. */
export function focusMetricSelector(openPanel: () => void): void {
  openPanel()
  window.dispatchEvent(new CustomEvent('pysqa:open-section', { detail: 'analysis' }))
  const tryFocus = (left: number) => {
    const el = document.querySelector<HTMLSelectElement>('[data-shortcut="metric"]')
    if (el && !el.disabled) { el.focus(); el.scrollIntoView?.({ block: 'nearest' }) }
    else if (left > 0) requestAnimationFrame(() => tryFocus(left - 1))
  }
  requestAnimationFrame(() => tryFocus(6))
}

/**
 * The keyboard shortcuts of Post-Processing (see utils/shortcuts.ts for the rules and the list). Everything is read from the store when the
 * key is pressed, so the handler is installed once. `openHelp` shows the shortcut list; `openPanel` opens the side panel on a phone.
 */
export function useShortcuts(openHelp: () => void, openPanel: () => void) {
  const help = useRef(openHelp), panel = useRef(openPanel)
  help.current = openHelp
  panel.current = openPanel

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
          focusMetricSelector(() => { if (window.matchMedia('(max-width: 639px)').matches) panel.current() })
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
