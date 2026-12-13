import { useMemo, useState } from 'react'
import Plot from '../../../components/Plot'
import { BASE_LAYOUT, PLOT_CONFIG, C_TEAL, C_ORANGE } from '../../../components/plot/common'
import { useT } from '../../../i18n'
import { correlationMatrix, correlationTest, formatP, bonferroniAlpha, MIN_FILES_CORRELATION, type CorrMethod } from '../../../utils/stats'
import { ChartProps, usableColumns, valueOf } from './shared'

/** Pearson / Spearman correlation of every pair of computed columns, as a heatmap with the values written in the cells. */
export default function CorrelationCard({ rows, columns }: ChartProps) {
  const t = useT()
  const [method, setMethod] = useState<CorrMethod>('pearson')
  const usable = usableColumns(rows, columns)
  const m = useMemo(() => correlationMatrix(usable.map(c => rows.map(r => valueOf(r, c.key))), method), [rows, usable.map(c => c.key).join('|'), method])   // eslint-disable-line react-hooks/exhaustive-deps
  if (usable.length < 2) return <p className="text-xs text-muted py-6 text-center">{t('batch.chart.needTwo')}</p>

  const labels = usable.map(c => c.short)
  const minN = Math.min(...m.n.flat())
  const nFiles = rows.length
  // A cell is faded when its p-value is 0.05 or more (the diagonal and cells without a test stay solid).
  const faded = m.p.map(line => line.map(p => p != null && p >= 0.05))
  const annotations = m.r.flatMap((line, i) => line.map((v, j) => ({
    x: labels[j], y: labels[i], xref: 'x' as const, yref: 'y' as const, showarrow: false,
    text: v == null ? '—' : v.toFixed(2).replace('-', '−'),
    font: { size: usable.length > 8 ? 10 : 12, color: faded[i][j] ? 'rgba(226,232,240,0.45)' : v != null && Math.abs(v) > 0.55 ? '#0f1923' : '#e2e8f0' },
  })))
  const hover = m.r.map((line, i) => line.map((v, j) => {
    const tst = i === j ? null : correlationTest(v, m.n[i][j], method)
    const parts = [`n = ${m.n[i][j]}`]
    if (tst) parts.push(t('batch.corr.hoverP', { p: formatP(tst.p) }))
    if (tst?.ci) parts.push(t('batch.corr.hoverCi', { lo: tst.ci[0].toFixed(2), hi: tst.ci[1].toFixed(2) }))
    return parts.join('<br>')
  }))
  const pairsTested = (usable.length * (usable.length - 1)) / 2
  const colorbar = { thickness: 12, len: 0.9, tickvals: [-1, -0.5, 0, 0.5, 1], tickfont: { size: 11 } } as any
  const heat = (keepFaded: boolean) => m.r.map((l, i) => l.map((v, j) => (v != null && faded[i][j] === keepFaded ? v : null)))
  const anyFaded = faded.some(l => l.some(Boolean))
  const h = Math.max(340, 70 + usable.length * 56)

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <div className="seg" role="group" aria-label={t('batch.corr.method')}>
          {(['pearson', 'spearman'] as CorrMethod[]).map(k => (
            <button key={k} onClick={() => setMethod(k)} aria-pressed={method === k}>{t('batch.corr.' + k)}</button>
          ))}
        </div>
        <span className="text-[11px] text-muted">{t('batch.corr.nFiles', { n: nFiles })}</span>
      </div>
      {nFiles < MIN_FILES_CORRELATION && (
        <p className="text-[11px] text-amber-300 bg-amber-400/10 border border-amber-400/30 rounded px-3 py-2" role="alert">{t('batch.corr.fewFiles', { n: nFiles, min: MIN_FILES_CORRELATION })}</p>
      )}
      <div style={{ height: h }} data-testid="batch-corr">
        <Plot
          data={[
            { z: heat(false), x: labels, y: labels, type: 'heatmap', zmin: -1, zmax: 1, xgap: 2, ygap: 2, customdata: hover as any,
              colorscale: [[0, C_ORANGE], [0.5, '#1c2a38'], [1, C_TEAL]] as any, colorbar,
              hovertemplate: `%{y} × %{x}<br>${t('batch.corr.' + method)}: %{z:.3f}<br>%{customdata}<extra></extra>` } as Plotly.Data,
            { z: heat(true), x: labels, y: labels, type: 'heatmap', zmin: -1, zmax: 1, xgap: 2, ygap: 2, customdata: hover as any, opacity: 0.3, showscale: false,
              colorscale: [[0, C_ORANGE], [0.5, '#1c2a38'], [1, C_TEAL]] as any,
              hovertemplate: `%{y} × %{x}<br>${t('batch.corr.' + method)}: %{z:.3f}<br>%{customdata}<extra></extra>` } as Plotly.Data,
          ]}
          layout={{ ...BASE_LAYOUT, hovermode: 'closest', annotations, margin: { l: 96, r: 16, t: 12, b: 88 },
            xaxis: { ...BASE_LAYOUT.xaxis, type: 'category', tickangle: -35, automargin: true, showgrid: false, tickfont: { size: 11 } },
            yaxis: { ...BASE_LAYOUT.yaxis, type: 'category', autorange: 'reversed', automargin: true, showgrid: false, tickfont: { size: 11 } } }}
          config={{ ...PLOT_CONFIG, displayModeBar: 'hover' }} useResizeHandler style={{ width: '100%', height: '100%' }} />
      </div>
      <p className="text-[11px] text-muted flex items-start gap-2" data-testid="batch-corr-legend">
        <span className="mt-0.5 inline-block w-3 h-3 shrink-0 rounded-sm bg-teal/30 border border-teal/40" aria-hidden />
        <span>{t('batch.corr.faded')}{anyFaded ? '' : ' ' + t('batch.corr.noneFaded')}</span>
      </p>
      {pairsTested >= 3 && <p className="text-[11px] text-muted">{t('batch.corr.bonferroni', { m: pairsTested, e: (pairsTested * 0.05).toFixed(1), a: bonferroniAlpha(pairsTested).toFixed(4) })}</p>}
      {minN < nFiles && <p className="text-[11px] text-muted">{t('batch.corr.pairwise')}</p>}
      <p className="text-[11px] text-muted">{t('batch.corr.note')}</p>
    </div>
  )
}
