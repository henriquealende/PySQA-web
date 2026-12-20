import Card from '../../../components/ui/Card'
import Chip from '../../../components/ui/Chip'
import { useT } from '../../../i18n'
import { flowCharts, type FlowResult } from '../../../utils/batchFlow'
import { xUnit, type FlowBatch } from '../../../utils/flowBatch'
import { blockSummary, fileStyle, limitName } from './labels'

/** The verdict of each limit block (#189): how many files pass, and for each file that fails, by how much and where. */
export default function FlowLimits({ result, batch }: { result: FlowResult; batch: FlowBatch }) {
  const t = useT()
  if (!batch.limits.length) return null
  const charts = flowCharts(result)
  const index = Object.fromEntries(result.files.map((f, i) => [f.audio_id, i]))
  const nameOf = (id: string) => `${fileStyle(index[id]).letter} · ${result.files[index[id]]?.name ?? id}`
  return (
    <Card title={t('flow.lim.title')}>
      <div className="flex flex-col gap-3 px-3 pb-3 text-xs" data-testid="flow-limits">
        {batch.limits.map(l => {
          const chart = charts.find(c => c.id === l.chartId)
          const unit = /^dB/.test(chart?.unit ?? '') ? 'dB' : (chart?.unit ?? '')
          const xu = xUnit(chart?.x_label ?? '')
          const pass = l.files.filter(f => f.pass === true).length
          const fail = l.files.filter(f => f.pass === false)
          const none = l.files.filter(f => f.pass == null)
          return (
            <div key={l.block.id} className="flex flex-col gap-1" data-testid="flow-limit">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-fg">{limitName(t, result, l, batch.limits)}</span>
                <span className="text-muted">{blockSummary(t, l.block)}</span>
                {l.problem ? <Chip tone="warn">{t('flow.lim.problem.' + l.problem)}</Chip> : <>
                  <Chip tone="ok" testId="flow-limit-pass">{t('flow.lim.nPass', { n: pass })}</Chip>
                  <Chip tone={fail.length ? 'fail' : 'neutral'} testId="flow-limit-fail">{t('flow.lim.nFail', { n: fail.length })}</Chip>
                  {none.length > 0 && <Chip>{t('flow.lim.nNone', { n: none.length })}</Chip>}
                </>}
              </div>
              {l.ref && l.block.params.limit_mode === 'golden' && <p className="text-muted">{t('flow.lim.golden', { file: nameOf(l.ref) })}</p>}
              {fail.length > 0 && (
                <ul className="flex flex-col gap-0.5 text-fg-soft">
                  {fail.map(f => (
                    <li key={f.audio_id}><span className="text-red-400">✗</span> {nameOf(f.audio_id)}: {t('flow.lim.over', { v: Math.abs(f.margin ?? 0).toFixed(2), unit, x: f.x_worst == null ? '—' : f.x_worst >= 100 ? f.x_worst.toFixed(0) : f.x_worst.toPrecision(3), xu })}</li>
                  ))}
                </ul>
              )}
              {none.length > 0 && !l.problem && (
                <p className="text-muted">{none.map(f => `${nameOf(f.audio_id)}: ${t('flow.lim.reason.' + (f.reason ?? 'none'))}`).join(' · ')}</p>
              )}
            </div>
          )
        })}
      </div>
    </Card>
  )
}
