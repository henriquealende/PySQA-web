/**
 * Keyboard shortcuts of Post-Processing: the decision "which action does this key press mean?" is a pure function (tested by
 * dev-tests/test_shortcuts.js); hooks/useShortcuts.ts applies it to the app.
 *
 * Free keys only: no Ctrl/Alt/Meta combination (those are the browser's) except Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y (Cmd on a Mac), which undo
 * and redo processing steps (#57); nothing while typing in a field (there Ctrl+Z undoes the typing), nothing while a dialog is open
 * (except the dialog's own keys), and none of the keys the file player already listens to (A, B and 1-8).
 */
import type { ViewMode } from '../types'

export type ShortcutAction = 'playPause' | 'prevFile' | 'nextFile' | 'cycleView' | 'focusMetric' | 'toggleDelta' | 'clearSection' | 'help' | 'undo' | 'redo'

export interface KeyInfo { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; repeat: boolean; isComposing: boolean }
/** What the key press was aimed at. */
export interface TargetInfo {
  tag: string                 // upper case tag name
  editable: boolean           // contentEditable
  role: string | null
  inInteractive: boolean      // inside a button, link, menu item, slider...: Space and Enter belong to it
}

const TYPING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])
export const isTyping = (t: TargetInfo): boolean => t.editable || TYPING_TAGS.has(t.tag)

/** The action of a key press, or null when it is not ours (the browser or another handler gets it). */
export function actionFor(k: KeyInfo, target: TargetInfo, modalOpen: boolean): ShortcutAction | null {
  if (k.isComposing || k.altKey) return null
  if (isTyping(target)) return null
  if (modalOpen) return null                                    // a dialog owns the keyboard (it closes on Esc by itself)
  if (k.ctrlKey || k.metaKey) {
    if (k.ctrlKey && k.metaKey) return null
    const key = k.key.toLowerCase()
    if (key === 'z') return k.shiftKey ? 'redo' : 'undo'
    if (key === 'y' && !k.shiftKey) return 'redo'
    return null
  }
  switch (k.key) {
    case ' ': case 'Spacebar': return target.inInteractive || k.repeat || k.shiftKey ? null : 'playPause'     // on a focused button Space presses the button
    case 'ArrowLeft': return k.shiftKey ? null : 'prevFile'
    case 'ArrowRight': return k.shiftKey ? null : 'nextFile'
    case 'v': case 'V': return k.shiftKey || k.repeat ? null : 'cycleView'
    case 'm': case 'M': return k.shiftKey || k.repeat ? null : 'focusMetric'
    case 'c': case 'C': return k.shiftKey || k.repeat ? null : 'toggleDelta'
    case 'Escape': return 'clearSection'
    case '?': return 'help'                                     // typed with Shift on most keyboards: the character is what counts
    default: return null
  }
}

/** The views of Time & Frequency / Spectrogram / 1/3 octave / Envelope / Orders, in the order the V key goes through them. */
export const VIEW_CYCLE: ViewMode[] = ['normal', 'spectrogram', 'octave', 'envelope', 'orders']

/** The next view of the cycle; with a metric open the current view is "normal" (a metric replaces the Time & Frequency view). */
export function nextView(current: ViewMode, metricOpen: boolean): ViewMode {
  const from = metricOpen ? 'normal' : current
  return VIEW_CYCLE[(Math.max(0, VIEW_CYCLE.indexOf(from)) + 1) % VIEW_CYCLE.length]
}

/** The file before / after `current` in the list (no wrap-around: at the ends nothing changes). With no current file, the first one. */
export function neighbourId(ids: string[], current: string | null, dir: -1 | 1): string | null {
  if (!ids.length) return null
  const i = current ? ids.indexOf(current) : -1
  if (i < 0) return ids[0]
  const j = i + dir
  return j < 0 || j >= ids.length ? null : ids[j]
}

/** Every shortcut, grouped, for the help window and the Documentation: keys are displayed as typed; `label` is an i18n key. */
export const SHORTCUT_GROUPS: { title: string; items: { keys: string[]; label: string }[] }[] = [
  {
    title: 'sc.group.general',
    items: [
      { keys: ['Space'], label: 'sc.playPause' },
      { keys: ['←', '→'], label: 'sc.prevNext' },
      { keys: ['V'], label: 'sc.view' },
      { keys: ['M'], label: 'sc.metric' },
      { keys: ['C'], label: 'sc.delta' },
      { keys: ['Esc'], label: 'sc.escape' },
      { keys: ['?'], label: 'sc.help' },
      { keys: ['Ctrl', 'Z'], label: 'sc.undo' },
      { keys: ['Ctrl', 'Shift', 'Z'], label: 'sc.redo' },
    ],
  },
  {
    title: 'sc.group.listen',
    items: [
      { keys: ['A', 'B'], label: 'sc.listenAB' },
      { keys: ['1', '…', '8'], label: 'sc.listenN' },
    ],
  },
  {
    title: 'sc.group.fields',
    items: [
      { keys: ['Enter'], label: 'sc.fieldEnter' },
      { keys: ['Esc'], label: 'sc.fieldEsc' },
      { keys: ['↑', '↓'], label: 'sc.menuArrows' },
    ],
  },
]
