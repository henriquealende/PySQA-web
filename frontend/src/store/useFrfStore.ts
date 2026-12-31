import { create } from 'zustand'
import { useStore } from './useStore'
import { toast } from './useToast'
import { t } from '../i18n'
import { newClientId } from '../api/http'
import { AccountRequiredError, messageOf } from '../api/errors'
import { askForAccount } from '../api/accountGate'
import { useGate } from './useGate'
import {
  computeFrf, FrfChannel, FrfExpiredError, FrfParams, FrfResult, loadFrfFiles, removeFrfFile,
  modalFit, modalStabilization, modalUff, ModalFit, ModalPole, ModalStab,
} from '../api/frfApi'
import { togglePole } from '../utils/modal'
import type { ChannelCalibration, SensorSnapshot } from '../utils/sensors'

export const DEFAULT_PARAMS: FrfParams = {
  estimator: 'H1',
  averaging: 'welch',
  nperseg: 4096,
  overlap: 50,
  window: 'hann',
  detrend: 'constant',
  response_type: 'acceleration',
  show_as: 'acceleration',
  fmin: 0,
  fmax: null,
  unwrap: false,
  impact: { trigger_pct: 20, pretrigger_pct: 5, force_ms: 8, exp_end_pct: 1 },
  modes: { enabled: true, prominence_db: 6, min_sep_hz: null, max_modes: 12, method: 'both' },
  calibration: {},
}

interface LoadedFile { id: string; name: string; file: File }

/** The chart on screen (kept here, not in the page, so a learning path can see and set it, #137). */
export type FrfPageView = 'bode' | 'complex' | 'nyquist' | 'modes' | 'mdof'

interface FrfState {
  files: LoadedFile[]
  channels: FrfChannel[]
  /** Inputs (forces). One is the usual case; several make a multi-reference (MIMO H1) estimate. */
  excitations: string[]
  responses: string[]
  params: FrfParams
  csvFs: string
  result: FrfResult | null
  /** By channel id: copy of the sensor of the account that filled its calibration (#401). */
  channelSensors: Record<string, SensorSnapshot>
  busy: boolean
  loading: boolean
  error: string
  /** MDOF modal analysis (#50): the stabilization diagram, the poles chosen in it and their fit. */
  modal: { maxOrder: number; auto: boolean; stab: ModalStab | null; picked: ModalPole[]; fit: ModalFit | null; busy: boolean; fitting: boolean; error: string; locked?: boolean }
  view: FrfPageView

  setView: (v: FrfPageView) => void
  /** Chooses the inputs and responses at once (examples and learning paths). */
  select: (excitations: string[], responses: string[]) => void
  addFiles: (list: File[]) => Promise<void>
  removeFile: (id: string) => void
  toggleExcitation: (id: string) => void
  toggleResponse: (id: string) => void
  setParams: (p: Partial<FrfParams>) => void
  setImpact: (p: Partial<FrfParams['impact']>) => void
  /** The calibration of one channel, and the sensor it came from; null removes both. */
  setChannelCalibration: (id: string, cal: ChannelCalibration | null, sensor?: SensorSnapshot | null) => void
  setModes: (p: Partial<FrfParams['modes']>) => void
  setCsvFs: (v: string) => void
  compute: () => Promise<void>
  setMaxOrder: (n: number) => void
  setModalAuto: (on: boolean) => void
  runStabilization: () => Promise<void>
  pickPole: (p: ModalPole, add?: boolean) => void
  setPicked: (p: ModalPole[]) => void
  runFit: () => Promise<void>
  exportUff: () => Promise<Blob>
}

const MODAL0 = { maxOrder: 32, auto: true, stab: null, picked: [], fit: null, busy: false, fitting: false, error: '' }

let ctrl: AbortController | null = null
let mctrl: AbortController | null = null
let fctrl: AbortController | null = null

/** Runs a request; when the server lost the records, puts them back from the files kept in this browser and asks again. */
async function withReload<R>(run: () => Promise<R>): Promise<R> {
  try {
    return await run()
  } catch (e) {
    if (!(e instanceof FrfExpiredError)) throw e
    const s = useFrfStore.getState()
    const fs = parseFloat(s.csvFs)
    await loadFrfFiles(useStore.getState().sessionId, s.files.map((f) => ({ id: f.id, file: f.file })), fs > 0 ? fs : undefined)
    return run()
  }
}

export const useFrfStore = create<FrfState>((set, get) => ({
  files: [], channels: [], excitations: [], responses: [], params: DEFAULT_PARAMS,
  csvFs: '', result: null, channelSensors: {}, busy: false, loading: false, error: '', modal: MODAL0, view: 'bode',

  setView: (view) => set({ view }),
  select: (excitations, responses) => set({ excitations, responses: responses.filter((r) => !excitations.includes(r)) }),

  addFiles: async (list) => {
    const sessionId = useStore.getState().sessionId
    const items = list.map((file) => ({ id: newClientId(), name: file.name, file }))
    set({ loading: true, error: '' })
    try {
      const fs = parseFloat(get().csvFs)
      const { channels, errors } = await loadFrfFiles(sessionId, items, fs > 0 ? fs : undefined)
      errors.forEach((e) => toast.error(`${e.file}: ${e.error}`))
      const okFiles = items.filter((it) => channels.some((c) => c.id.startsWith(it.id + '_')))
      set((s) => {
        const allCh = [...s.channels, ...channels]
        const time = allCh.filter((c) => c.kind === 'time')
        let { excitations, responses } = s
        // The common case of one force and one response record needs no clicking
        if (!excitations.length && responses.length === 0 && time.length === 2) {
          excitations = [time[0].id]
          responses = [time[1].id]
        }
        const frfs = channels.filter((c) => c.kind === 'frf').map((c) => c.id)
        return {
          files: [...s.files, ...okFiles], channels: allCh, excitations,
          responses: [...new Set([...responses, ...frfs])],
        }
      })
      if (channels.length) toast.success(t(channels.length > 1 ? 'sa.store.channelsMany' : 'sa.store.channelsOne', { n: channels.length }))
    } catch (e: any) {
      toast.error(messageOf(e))
    } finally {
      set({ loading: false })
    }
  },

  removeFile: (id) => {
    void removeFrfFile(useStore.getState().sessionId, id)
    set((s) => {
      const gone = (cid: string) => cid.startsWith(id + '_')
      return {
        files: s.files.filter((f) => f.id !== id),
        channels: s.channels.filter((c) => !gone(c.id)),
        excitations: s.excitations.filter((e) => !gone(e)),
        responses: s.responses.filter((r) => !gone(r)),
        result: null,
        params: { ...s.params, calibration: Object.fromEntries(Object.entries(s.params.calibration).filter(([k]) => !gone(k))) },
        channelSensors: Object.fromEntries(Object.entries(s.channelSensors).filter(([k]) => !gone(k))),
        modal: { ...s.modal, stab: null, fit: null, picked: [] },
      }
    })
  },

  toggleExcitation: (id) => set((s) => (s.excitations.includes(id)
    ? { excitations: s.excitations.filter((e) => e !== id) }
    : { excitations: [...s.excitations, id], responses: s.responses.filter((r) => r !== id) })),
  toggleResponse: (id) => set((s) => ({
    responses: s.responses.includes(id) ? s.responses.filter((r) => r !== id) : [...s.responses, id],
    excitations: s.excitations.filter((e) => e !== id),
  })),
  setParams: (p) => set((s) => ({ params: { ...s.params, ...p } })),
  setChannelCalibration: (id, cal, sensor) => set((s) => {
    const calibration = { ...s.params.calibration }, channelSensors = { ...s.channelSensors }
    if (cal) calibration[id] = cal
    else delete calibration[id]
    if (cal && sensor) channelSensors[id] = sensor
    else if (!cal || sensor === null) delete channelSensors[id]
    return { params: { ...s.params, calibration }, channelSensors }
  }),
  setImpact: (p) => set((s) => ({ params: { ...s.params, impact: { ...s.params.impact, ...p } } })),
  setModes: (p) => set((s) => ({ params: { ...s.params, modes: { ...s.params.modes, ...p } } })),
  setCsvFs: (v) => set({ csvFs: v }),

  compute: async () => {
    const { excitations, responses, params } = get()
    ctrl?.abort()
    const mine = new AbortController()
    ctrl = mine
    const sessionId = useStore.getState().sessionId
    set({ busy: true, error: '' })
    try {
      const result: FrfResult = await withReload(() => computeFrf(sessionId, excitations, responses, params, mine.signal))
      if (mine.signal.aborted) return
      set({ result, busy: false })
    } catch (e: any) {
      if (e?.name === 'AbortError') return
      set({ busy: false, error: messageOf(e), result: null })
    } finally {
      if (ctrl === mine) ctrl = null
    }
  },

  setMaxOrder: (n) => set((s) => ({ modal: { ...s.modal, maxOrder: Math.max(4, Math.min(80, Math.round(n))) } })),
  setModalAuto: (on) => set((s) => ({ modal: { ...s.modal, auto: on } })),

  runStabilization: async () => {
    const { excitations, responses, params, modal } = get()
    mctrl?.abort()
    const mine = new AbortController()
    mctrl = mine
    const sessionId = useStore.getState().sessionId
    set((s) => ({ modal: { ...s.modal, busy: true, error: '', locked: false } }))
    try {
      const stab = await withReload(() => modalStabilization(sessionId, excitations, responses, params, modal.maxOrder, mine.signal, modal.auto))
      if (mine.signal.aborted) return
      // a new diagram starts from the poles it suggests; the fit follows them
      // back from signing in (#383): the poles chosen before leaving stay chosen
      const back = useGate.getState().pending
      const picked = back?.tool === 'modal' && back.picked?.length ? back.picked : stab.suggested
      if (back?.tool === 'modal') useGate.setState({ pending: back.do === 'uff' ? { tool: 'modal', do: 'uff' } : null })
      set((s) => ({ modal: { ...s.modal, stab, picked, fit: null, busy: false } }))
    } catch (e: any) {
      if (e?.name === 'AbortError') return
      const locked = e instanceof AccountRequiredError
      set((s) => ({ modal: { ...s.modal, busy: false, stab: null, fit: null, locked, error: locked ? '' : messageOf(e) } }))
      if (locked) void askForAccount('modal', { auto: `modal:${excitations}:${responses}`, resume: { do: 'fit' } })
    } finally {
      if (mctrl === mine) mctrl = null
    }
  },

  pickPole: (p, add) => set((s) => ({ modal: { ...s.modal, picked: togglePole(s.modal.picked, p, undefined, add) } })),
  setPicked: (p) => set((s) => ({ modal: { ...s.modal, picked: p } })),

  runFit: async () => {
    const { excitations, responses, params, modal } = get()
    fctrl?.abort()
    if (!modal.picked.length) { set((s) => ({ modal: { ...s.modal, fit: null } })); return }
    const mine = new AbortController()
    fctrl = mine
    const sessionId = useStore.getState().sessionId
    set((s) => ({ modal: { ...s.modal, fitting: true, error: '', locked: false } }))
    try {
      const fit = await withReload(() => modalFit(sessionId, excitations, responses, params, { maxOrder: modal.maxOrder, poles: modal.picked, auto: modal.auto }, mine.signal))
      if (mine.signal.aborted) return
      set((s) => ({ modal: { ...s.modal, fit, fitting: false } }))
    } catch (e: any) {
      if (e?.name === 'AbortError') return
      const locked = e instanceof AccountRequiredError
      set((s) => ({ modal: { ...s.modal, fitting: false, fit: null, locked, error: locked ? '' : messageOf(e) } }))
      if (locked) void askForAccount('modal', { auto: `modal:${excitations}:${responses}`, resume: { do: 'fit', picked: modal.picked } })
    } finally {
      if (fctrl === mine) fctrl = null
    }
  },

  exportUff: async () => {
    const { excitations, responses, params, modal } = get()
    const sessionId = useStore.getState().sessionId
    return withReload(() => modalUff(sessionId, excitations, responses, params, { maxOrder: modal.maxOrder, poles: modal.picked, auto: modal.auto }))
  },
}))
