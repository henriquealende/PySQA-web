import { useEffect, useRef, useState } from 'react'
import { useStore } from '../../../store/useStore'
import { useBatchFlow } from '../../../store/useBatchFlow'
import { useBusyWhile } from '../../../store/useBusy'
import { logEvent } from '../../../store/useEventLog'
import { newClientId } from '../../../api/http'
import { isAbort } from '../../../api/audioApi'
import { AccountRequiredError, messageOf } from '../../../api/errors'
import { askForAccount } from '../../../api/accountGate'
import { runFlowJob } from '../../../api/flowApi'
import { metricChannel } from '../../../utils/channelState'
import { flowJobs, jobRequest, type FlowCell, type FlowResult } from '../../../utils/batchFlow'
import { useT } from '../../../i18n'
import type { AudioFile, Section } from '../../../types'
import { AUDIO_EXT_RE } from '../../../utils/audioFormats'
import { blockName, blockSummary, jobLabel } from './labels'

export interface FlowProgress { done: number; total: number; current: string; cells: Record<string, Record<string, 'run' | 'ok' | 'fail'>> }

/** Runs the flow: for each file, each analysis in order (so the chain of a file is processed once, then reused from the
 *  server's cache by the next analyses of the same branch). Cancel stops at the next request and aborts the one on its way. */
export function useFlowRun() {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<FlowProgress>({ done: 0, total: 0, current: '', cells: {} })
  const ctrl = useRef<AbortController | null>(null)
  useEffect(() => () => ctrl.current?.abort(), [])
  useBusyWhile(busy, t('busy.flow'), { blocking: false })

  const cancel = () => ctrl.current?.abort()

  /** `sectionFor` (#183): a section for one cell instead of the file's (the first stretch that fits); undefined = left out, with `skipText`. */
  const run = async (files: AudioFile[], sectionOf: (f: AudioFile) => Section | null,
    sectionFor?: (f: AudioFile, jobId: string) => Section | null | undefined | 'file', skipText = '') => {
    const { flow, setResult } = useBatchFlow.getState()
    const { sessionId, fieldType, precision } = useStore.getState()
    const jobs = flowJobs(flow)
    if (!jobs.length || !files.length) return
    const c = new AbortController()
    ctrl.current = c
    setBusy(true)
    const started = Date.now()
    const result: FlowResult = {
      jobs: jobs.map(j => ({ id: j.id, branchIndex: j.branchIndex, type: j.analysis.type, label: jobLabel(flow.branches[j.branchIndex]?.name, blockName(t, j.analysis)), steps: j.steps.map(s => `${blockName(t, s)} (${blockSummary(t, s)})`) })),
      files: files.map(f => ({ audio_id: f.audio_id, name: f.name.replace(AUDIO_EXT_RE, '') })),
      cells: {}, ranAt: started, flow,
    }
    const cells: FlowProgress['cells'] = {}
    const total = jobs.length * files.length
    let done = 0
    setProgress({ done, total, current: '', cells })
    try {
      for (const f of files) {
        for (const j of jobs) {
          if (c.signal.aborted) throw new DOMException('cancelled', 'AbortError')
          const jobLabel = result.jobs.find(x => x.id === j.id)!.label
          ;(cells[j.id] ??= {})[f.audio_id] = 'run'
          setProgress({ done, total, current: t('flow.progressNow', { file: f.name.replace(AUDIO_EXT_RE, ''), job: jobLabel }), cells: { ...cells } })
          const own = sectionFor ? sectionFor(f, j.id) : 'file'
          if (own === undefined) {
            ;(result.cells[j.id] ??= {})[f.audio_id] = { ok: false, error: skipText }
            cells[j.id][f.audio_id] = 'fail'
            done += 1
            setProgress({ done, total, current: '', cells: { ...cells } })
            continue
          }
          const sec = own === 'file' ? sectionOf(f) : own
          const body = jobRequest(j, { channel: metricChannel(f.audio_id), tacho: flow.tacho, section: sec ? [sec[0], sec[1]] : null, fieldType, precision })
          let cell: FlowCell
          try {
            const answer = await runFlowJob(sessionId, f.audio_id, body, { signal: c.signal, job: newClientId() })
            // the first stretch that fits (#183) is said on the cell, so the table, Excel and the report can mark it (#206)
            if (own !== 'file' && own) answer.fitted = [own[0], own[1]]
            cell = { ok: true, answer }
          } catch (e) {
            if (isAbort(e) || e instanceof AccountRequiredError) throw e      // the same answer would come for every file
            cell = { ok: false, error: messageOf(e) }
          }
          ;(result.cells[j.id] ??= {})[f.audio_id] = cell
          cells[j.id][f.audio_id] = cell.ok ? 'ok' : 'fail'
          done += 1
          setProgress({ done, total, current: '', cells: { ...cells } })
        }
      }
      setResult({ ...result })
      const s = ((Date.now() - started) / 1000).toFixed(1)
      logEvent('calc', t('flow.ran', { files: files.length, jobs: jobs.length, s }))
      return true
    } catch (e) {
      if (isAbort(e)) {
        logEvent('info', t('flow.cancelled'))
        if (Object.keys(result.cells).length) setResult({ ...result })      // what finished stays on screen
      } else if (e instanceof AccountRequiredError) {
        if (Object.keys(result.cells).length) setResult({ ...result })
        setProgress({ done, total, current: '', cells: {} })
        void askForAccount('flow', { resume: { do: 'run' } })
        return false
      } else throw e
    } finally {
      setBusy(false)
      ctrl.current = null
    }
  }
  return { busy, progress, run, cancel }
}
