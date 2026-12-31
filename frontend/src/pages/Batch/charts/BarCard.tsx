import { useEffect, useState } from 'react'
import Plot from '../../../components/Plot'
import { BASE_LAYOUT, PLOT_CONFIG, C_TEAL, C_AMBER } from '../../../components/plot/common'
import { useT } from '../../../i18n'
import Chip from '../../../components/ui/Chip'
import InfoTip from '../../../components/ui/InfoTip'
import { useStore } from '../../../store/useStore'
import { judge } from '../../../utils/batchLimits'
import { guardRow } from '../../../utils/targetSets'
import { defaultBatchStat } from '../../../types'
import { ColumnSelect, ChartProps, C_FAIL, C_MISS, axisTitle, fileName, usableColumns, valueOf } from './shared'

/** One bar per file for the chosen column; with a limit set, bars that pass are teal and bars that fail are red with a hatch (not only a colour). */
export default function BarCard({ rows, columns }: ChartProps) {
  const t = useT()
  const limits = useStore(s => s.batchLimits)
  const targets = useStore(s => s.batchTargets)
  const stats = useStore(s => s.batchStats)
  const usable = usableColumns(rows, columns)
  const [key, setKey] = useState(usable[0]?.key ?? '')
  useEffect(() => { if (!usable.some(c => c.key === key)) setKey(usable[0]?.key ?? '') }, [usable.map(c => c.key).join('|')])   // eslint-disable-line react-hooks/exhaustive-deps
  const col = usable.find(c => c.key === key)
  if (!col) return <p className="text-xs text-muted py-6 text-center">{t('batch.chart.needValues')}</p>

  const lim = limits[col.key]
  const hasLim = !!lim && (lim.min != null || lim.max != null)
  // with a target set, a value that cannot be compared with its limit is not coloured pass or fail (#402)
  const have = new Set(columns.map(c => c.key))
  const verdicts = rows.map(r => judge(valueOf(guardRow(r, targets, have, k => stats[k] ?? defaultBatchStat(k), k => columns.find(c => c.key === k)?.unit ?? '').row, col.key), lim))
  const base = col.kind === 'metric' ? C_TEAL : col.kind === 'jury' ? '#ed693b' : C_AMBER
  const colours = verdicts.map(v => (v === 'fail' ? C_FAIL : v === 'missing' ? C_MISS : base))
  const names = rows.map(fileName)
  const many = rows.length > 8
  const shapes: any[] = []
  if (hasLim) {
    for (const v of [lim!.min, lim!.max]) if (v != null) shapes.push({ type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: v, y1: v, line: { color: C_FAIL, width: 1.5, dash: 'dash' } })
  }
  const nFail = verdicts.filter(v => v === 'fail').length
  const nPass = verdicts.filter(v => v === 'pass').length

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <ColumnSelect label={t('batch.chart.metric')} value={col.key} columns={usable} onChange={setKey} />
        {hasLim && (
          <span className="flex items-center gap-1.5" data-testid="bar-legend">
            <Chip tone="ok">{t(nPass === 1 ? 'batch.bar.passOne' : 'batch.bar.pass', { n: nPass })}</Chip>
            <Chip tone={nFail ? 'fail' : 'neutral'}>{t(nFail === 1 ? 'batch.bar.failOne' : 'batch.bar.fail', { n: nFail })}</Chip>
            <InfoTip label={t('batch.chart.metric')}>{t('batch.bar.limitLegend', { pass: nPass, fail: nFail })}</InfoTip>
          </span>
        )}
      </div>
      <div className="h-[380px]" data-testid="batch-bar" data-report-skip>
        <Plot
          data={[{ x: names, y: rows.map(r => valueOf(r, col.key)), type: 'bar', name: col.label,
            marker: { color: colours, pattern: { shape: verdicts.map(v => (v === 'fail' ? '/' : '')) as any, fgcolor: '#0f1923', size: 6, solidity: 0.35 } as any },
            customdata: verdicts.map(v => (v === 'pass' ? t('pp.batch.pass') : v === 'fail' ? t('pp.batch.fail') : '')) as any,
            hovertemplate: `<b>%{x}</b><br>${col.label}: %{y:.4g}${col.unit ? ' ' + col.unit : ''}${hasLim ? '<br>%{customdata}' : ''}<extra></extra>` }]}
          layout={{ ...BASE_LAYOUT, hovermode: 'closest', showlegend: false, shapes, bargap: 0.3,
            margin: { l: 62, r: 16, t: 16, b: many ? 96 : 56 },
            xaxis: { ...BASE_LAYOUT.xaxis, type: 'category', tickangle: many ? -45 : 0, automargin: true, tickfont: { size: 11 } },
            yaxis: { ...BASE_LAYOUT.yaxis, title: { text: axisTitle(col) }, rangemode: 'tozero', automargin: true } }}
          config={{ ...PLOT_CONFIG, displayModeBar: 'hover' }} useResizeHandler style={{ width: '100%', height: '100%' }} />
      </div>
    </div>
  )
}
