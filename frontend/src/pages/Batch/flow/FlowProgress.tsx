import { useState } from 'react'
import clsx from 'clsx'
import { useT } from '../../../i18n'
import type { FlowResult } from '../../../utils/batchFlow'
import type { FlowProgress as Progress } from './useFlowRun'
import { fileStyle } from './FlowResults'
import { useThemeColor } from '../../../hooks/useThemeColor'

/** The grid file × analysis: waiting, running, done or failed (a failed cell says why when tapped). */
export default function FlowProgress({ progress, result, busy, jobs, files }: {
  progress: Progress; result: FlowResult | null; busy: boolean
  jobs: { id: string; label: string }[]; files: { audio_id: string; name: string }[]
}) {
  const t = useT()
  const tc = useThemeColor()
  const [why, setWhy] = useState<string | null>(null)
  const state = (job: string, file: string) => {
    const p = progress.cells[job]?.[file]
    if (p) return p
    const c = result?.cells[job]?.[file]
    return c ? (c.ok ? 'ok' : 'fail') : undefined
  }
  return (
    <div className="flex flex-col gap-2" data-testid="flow-progress">
      <p className="eyebrow">{t('flow.progress')}</p>
      {busy && <p className="text-[11px] text-teal" aria-live="polite">{progress.done} / {progress.total} · {progress.current}</p>}
      <div className="overflow-x-auto">
        <table className="text-xs">
          <thead><tr><th />{jobs.map(j => <th key={j.id} className="px-1 pb-1 font-normal text-muted text-[11px] max-w-[72px] truncate" title={j.label}>{j.label}</th>)}</tr></thead>
          <tbody>
            {files.map((f, i) => (
              <tr key={f.audio_id}>
                <td className="pr-2 py-0.5 whitespace-nowrap text-fg-soft"><b style={{ color: tc(fileStyle(i).color) }}>{fileStyle(i).letter}</b> <span className="inline-block max-w-[120px] truncate align-bottom">{f.name}</span></td>
                {jobs.map(j => {
                  const s = state(j.id, f.audio_id)
                  const cell = result?.cells[j.id]?.[f.audio_id]
                  const err = cell && !cell.ok ? cell.error : null
                  return (
                    <td key={j.id} className="px-1 text-center">
                      <button type="button" disabled={!err} onClick={() => setWhy(err && t('flow.cellError', { file: f.name, reason: err }))}
                        title={err ?? undefined} aria-label={`${f.name} · ${j.label}`}
                        className={clsx('inline-block w-5 h-3 rounded', s === 'ok' ? 'bg-teal' : s === 'fail' ? 'bg-orange' : s === 'run' ? 'bg-amber animate-pulse' : 'bg-border')} />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {why && <p className="text-[11px] text-orange break-words" role="status">{why}</p>}
      <p className="text-[11px] text-muted">{t('flow.progressNote')}</p>
    </div>
  )
}
