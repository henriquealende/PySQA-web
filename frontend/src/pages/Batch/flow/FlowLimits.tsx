import Card from '../../../components/ui/Card'
import Chip from '../../../components/ui/Chip'
import InfoTip from '../../../components/ui/InfoTip'
import { useT } from '../../../i18n'
import { useStore } from '../../../store/useStore'
import { setId } from '../../../utils/targetSets'
import { flowCharts, type FlowResult } from '../../../utils/batchFlow'
import { xUnit, type FlowBatch } from '../../../utils/flowBatch'
import { fileStyle, limitDefinition, limitName, refNote, refText, valueRule, verdictWhy } from './labels'

const num = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : String(Number(v.toPrecision(3))))

/** The verdict of each file over every limit (#200) and of each limit block (#189): how many files pass, and for each file
 *  that fails, by how much and where; the files no limit could decide say why (#198). */
export default function FlowLimits({ result, batch }: { result: FlowResult; batch: FlowBatch }) {
  const t = useT()
  const targets = useStore(s => s.batchTargets)
  if (!batch.limits.length) return null
  const charts = flowCharts(result)
  const index = Object.fromEntries(result.files.map((f, i) => [f.audio_id, i]))
  const nameOf = (id: string) => `${fileStyle(index[id]).letter} · ${result.files[index[id]]?.name ?? id}`
  const v = Object.values(batch.verdicts)
  const vFail = v.filter(x => x.pass === false), vNone = v.filter(x => x.pass == null)
  return (
    <Card title={t('flow.lim.title')}>
      <div className="flex flex-col gap-3 px-3 pb-3 text-xs" data-testid="flow-limits">
        <div className="flex flex-col gap-1 rounded-lg border border-border bg-fg/5 px-2.5 py-2" data-testid="flow-verdicts">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-fg">{t('flow.verdict')}</span>
            <Chip tone="ok" testId="flow-verdict-pass">{t('flow.lim.nPass', { n: v.filter(x => x.pass === true).length })}</Chip>
            <Chip tone={vFail.length ? 'fail' : 'neutral'} testId="flow-verdict-fail">{t('flow.lim.nFail', { n: vFail.length })}</Chip>
            {vNone.length > 0 && <Chip tone="warn" testId="flow-verdict-none">{t('flow.lim.nOpen', { n: vNone.length })}</Chip>}
            <InfoTip label={t('flow.verdict')}>{t('flow.verdictTip')}</InfoTip>
          </div>
          {[...vFail, ...vNone].map(x => <p key={x.audio_id} className="text-fg-soft"><span className={x.pass === false ? 'text-red-400' : 'text-amber-400'}>{x.pass === false ? '✗' : '?'}</span> {nameOf(x.audio_id)}: {verdictWhy(t, result, batch, x.audio_id)}</p>)}
        </div>
        {targets && targets.limits.length > 0 && batch.limits.some(l => l.block.params.set_id === setId(targets)) && (
          <p className="text-amber-400" data-testid="flow-set-table">{t('tg.tableToo', { name: targets.name })}</p>
        )}
        {batch.limits.map(l => {
          const chart = charts.find(c => c.id === l.chartId)
          const unitOf = (u: string) => (/^dB/.test(u) ? 'dB' : u)
          const unit = unitOf(l.value ? l.value.unit : chart?.unit ?? '')
          const xu = xUnit(chart?.x_label ?? '')
          const pass = l.files.filter(f => f.pass === true).length
          const fail = l.files.filter(f => f.pass === false)
          const none = l.files.filter(f => f.pass == null && f.reason !== 'scope')
          const uncovered = l.files.filter(f => (f.uncovered ?? 0) > 0)
          return (
            <div key={l.block.id} className="flex flex-col gap-1" data-testid="flow-limit">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-fg">{limitName(t, result, l, batch.limits)}</span>
                <span className="text-muted">{l.value ? valueRule(t, l.block.params, l.value.label) + (l.value.unit ? ` ${l.value.unit}` : '') : ''}</span>
                {l.problem ? <Chip tone="warn">{t('flow.lim.problem.' + l.problem)}</Chip> : <>
                  <Chip tone="ok" testId="flow-limit-pass">{t('flow.lim.nPass', { n: pass })}</Chip>
                  <Chip tone={fail.length ? 'fail' : 'neutral'} testId="flow-limit-fail">{t('flow.lim.nFail', { n: fail.length })}</Chip>
                  {none.length > 0 && <Chip>{t('flow.lim.nNone', { n: none.length })}</Chip>}
                </>}
                <InfoTip label={t('flow.lim.defTip')}>{limitDefinition(t, result, l)}</InfoTip>
              </div>
              {l.problem === 'ambiguousGolden' && <p className="text-amber-400" data-testid="flow-golden-ambiguous">{t('flow.lim.goldenMany', { names: (l.matches ?? []).join(', ') })}</p>}
              {l.scope && <p className="text-muted" data-testid="flow-limit-scope">{t('flow.lim.scope', { g: l.scope.join(', ') })}</p>}
              {l.goldens ? <p className="text-muted">{t('flow.lim.goldens', { files: l.goldens.map(nameOf).join(', ') })}</p>
                : l.ref && l.block.params.limit_mode === 'golden' && <p className="text-muted">{t('flow.lim.golden', { file: nameOf(l.ref) })}</p>}
              {l.fewSigma != null && <p className="text-amber-400" data-testid="flow-limit-fewsigma">{t('flow.lim.fewSigma', { n: l.fewSigma })}</p>}
              {l.block.params.limit_mode === 'mean' && !l.problem && (
                <p className="text-muted" data-testid="flow-limit-loo">{refText(t, l.block.params)}: {refNote(t, l)}</p>
              )}
              {l.problem === 'smallRef' && (
                <p className="text-amber-400" data-testid="flow-limit-smallref">{t('flow.lim.smallRefN', { n: l.refN ?? 0, m: l.minRef ?? 5 })}</p>
              )}
              {fail.length > 0 && (
                <ul className="flex flex-col gap-0.5 text-fg-soft">
                  {fail.map(f => (
                    <li key={f.audio_id}><span className="text-red-400">✗</span> {nameOf(f.audio_id)}: {
                      f.reason === 'warn' ? t('flow.lim.reason.warn')
                      : f.reason === 'outside' ? t('flow.lim.reason.outside', { n: f.uncovered ?? 0 })
                      : l.value ? t('flow.lim.overValue', { value: f.value == null ? '—' : num(f.value), v: num(Math.abs(f.margin ?? 0)), unit })
                      : t('flow.lim.over', { v: Math.abs(f.margin ?? 0).toFixed(2), unit, x: f.x_worst == null ? '—' : num(f.x_worst), xu })}</li>
                  ))}
                </ul>
              )}
              {none.length > 0 && !l.problem && (
                <p className="text-muted" data-testid="flow-limit-open">{none.map(f => `${nameOf(f.audio_id)}: ${t('flow.lim.reason.' + (f.reason ?? 'none'), { n: f.cover ?? 0, m: Number(l.block.params.min_cover ?? 95), u: String(l.block.params.unit ?? '') })}${
                  f.raw_margin != null ? ` (${t('flow.lim.rawMargin', { v: num(f.raw_margin), unit })})` : ''}`).join(' · ')}</p>
              )}
              {uncovered.length > 0 && !l.block.params.outside_fail && (
                <p className="text-amber-400" data-testid="flow-limit-uncovered">{t('flow.lim.uncovered', { n: uncovered.length, x0: num(l.line?.x[0] ?? 0), x1: num(l.line?.x[l.line.x.length - 1] ?? 0), xu })}</p>
              )}
            </div>
          )
        })}
      </div>
    </Card>
  )
}
