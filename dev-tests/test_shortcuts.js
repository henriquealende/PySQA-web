// Keyboard shortcuts of Post-Processing: which action a key press means (pure functions of utils/shortcuts.ts). Run: node dev-tests/test_shortcuts.js
const { loadTs, check, done } = require('./ts_load')
const { actionFor, nextView, neighbourId, VIEW_CYCLE, SHORTCUT_GROUPS, isTyping } = loadTs('utils/shortcuts.ts')

const key = (k, extra = {}) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false, ...extra })
const body = { tag: 'BODY', editable: false, role: null, inInteractive: false }
const input = { tag: 'INPUT', editable: false, role: null, inInteractive: false }
const button = { tag: 'BUTTON', editable: false, role: null, inInteractive: true }
const act = (k, target = body, modal = false, extra = {}) => actionFor(key(k, extra), target, modal)

// The keys and what they do
check('Space plays / pauses', act(' ') === 'playPause')
check('left / right choose the previous / next file', act('ArrowLeft') === 'prevFile' && act('ArrowRight') === 'nextFile')
check('V, M and C (either case)', act('v') === 'cycleView' && act('V') === 'cycleView' && act('m') === 'focusMetric' && act('c') === 'toggleDelta' && act('C') === 'toggleDelta')
check('Esc clears the section', act('Escape') === 'clearSection')
check('? opens the help (typed with Shift)', act('?', body, false, { shiftKey: true }) === 'help')

// Not ours: typing, dialogs, modifiers, the listening keys, repeats
for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) {
  check(`ignored while typing in ${tag}`, ['v', ' ', 'ArrowLeft', 'Escape', '?', 'c', 'm'].every(k => act(k, { tag, editable: false, role: null, inInteractive: false }) === null))
}
check('ignored in a contentEditable element', act('v', { tag: 'DIV', editable: true, role: null, inInteractive: false }) === null && isTyping({ tag: 'DIV', editable: true, role: null, inInteractive: false }))
check('ignored while a dialog is open (it closes on Esc by itself)', ['v', ' ', 'ArrowLeft', 'Escape', '?', 'c', 'm'].every(k => act(k, body, true) === null))
check('Ctrl / Alt / Cmd combinations are the browser\'s (Ctrl+C, Ctrl+V, Cmd+M ...)', ['c', 'v', 'm', ' ', 'ArrowLeft', '?', 'Escape'].every(k => act(k, body, false, { ctrlKey: true }) === null && act(k, body, false, { metaKey: true }) === null && act(k, body, false, { altKey: true }) === null))
check('Space on a focused button presses the button, it does not play', act(' ', button) === null && act('v', button) === 'cycleView' && act('ArrowRight', button) === 'nextFile')
check('a key held down does not repeat Space / V / M / C', ['v', 'm', 'c', ' '].every(k => act(k, body, false, { repeat: true }) === null))
check('Shift+V, Shift+C and Shift+arrows are not ours', act('V', body, false, { shiftKey: true }) === null && act('C', body, false, { shiftKey: true }) === null && act('ArrowLeft', body, false, { shiftKey: true }) === null)
check('IME composition is left alone', act('v', body, false, { isComposing: true }) === null)
check('the listening keys (A, B, 1-8) are free for the player', ['a', 'A', 'b', 'B', '1', '2', '3', '4', '5', '6', '7', '8'].every(k => act(k) === null))
// Undo / redo of processing steps (#57)
check('Ctrl+Z / Cmd+Z undo', act('z', body, false, { ctrlKey: true }) === 'undo' && act('Z', body, false, { metaKey: true }) === 'undo')
check('Ctrl+Shift+Z / Cmd+Shift+Z / Ctrl+Y redo', act('Z', body, false, { ctrlKey: true, shiftKey: true }) === 'redo' && act('z', body, false, { metaKey: true, shiftKey: true }) === 'redo' && act('y', body, false, { ctrlKey: true }) === 'redo')
check('Ctrl+Z while typing is the field\'s own undo; in a dialog nothing', act('z', input, false, { ctrlKey: true }) === null && act('z', body, true, { ctrlKey: true }) === null)
check('Alt+Z, Ctrl+Alt+Z and a plain Z are not undo', act('z', body, false, { altKey: true }) === null && act('z', body, false, { ctrlKey: true, altKey: true }) === null && act('z') === null)
check('other keys do nothing', ['x', 'Enter', 'Tab', 'ArrowUp', 'ArrowDown', 'F1', 'p', 'h'].every(k => act(k) === null))

// View cycle
check('V cycles Time & Frequency -> Spectrogram -> 1/3 octave -> Envelope -> Orders -> Time & Frequency', JSON.stringify(VIEW_CYCLE.map((v, i) => nextView(v, false))) === JSON.stringify(['spectrogram', 'octave', 'envelope', 'orders', 'normal']))
check('with a metric open V goes to the Spectrogram (the metric counts as the Time & Frequency slot)', nextView('normal', true) === 'spectrogram' && nextView('envelope', true) === 'spectrogram')

// Files
const ids = ['a', 'b', 'c']
check('previous / next file', neighbourId(ids, 'b', -1) === 'a' && neighbourId(ids, 'b', 1) === 'c')
check('no wrap-around at the ends', neighbourId(ids, 'a', -1) === null && neighbourId(ids, 'c', 1) === null)
check('no file selected: the first one; no files: nothing', neighbourId(ids, null, 1) === 'a' && neighbourId(ids, 'zzz', -1) === 'a' && neighbourId([], 'a', 1) === null)

// The list shown to the user covers every action and lists the listening keys of the player
const labels = SHORTCUT_GROUPS.flatMap(g => g.items.map(i => i.label))
check('help lists every shortcut with distinct labels', labels.length === new Set(labels).size && ['sc.playPause', 'sc.prevNext', 'sc.view', 'sc.metric', 'sc.delta', 'sc.escape', 'sc.help', 'sc.listenAB', 'sc.listenN'].every(l => labels.includes(l)))
done()
