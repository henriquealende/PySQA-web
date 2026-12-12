import { useMemo, useState } from 'react'
import Plot from '../../../components/Plot'
import { BASE_LAYOUT, PLOT_CONFIG, C_TEAL, C_ORANGE } from '../../../components/plot/common'
import { useT } from '../../../i18n'
import { correlationMatrix, MIN_FILES_CORRELATION, type CorrMethod } from '../../../utils/stats'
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
  const annotations = m.r.flatMap((line, i) => line.map((v, j) => ({
    x: labels[j], y: labels[i], xref: 'x' as const, yref: 'y' as const, showarrow: false,
    text: v == null ? '—' : v.toFixed(2).replace('-', '−'),
    font: { size: usable.length > 8 ? 9 : 11, color: v != null && Math.abs(v) > 0.55 ? '#0f1923' : '#e2e8f0' },
  })))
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
          data={[{ z: m.r.map(l => l.map(v => v ?? null)), x: labels, y: labels, type: 'heatmap', zmin: -1, zmax: 1, xgap: 2, ygap: 2,
            customdata: m.n as any, colorscale: [[0, C_ORANGE], [0.5, '#1c2a38'], [1, C_TEAL]] as any,
            colorbar: { thickness: 12, len: 0.9, tickvals: [-1, -0.5, 0, 0.5, 1], tickfont: { size: 10 } } as any,
            hovertemplate: `%{y} × %{x}<br>${t('batch.corr.' + method)}: %{z:.3f}<br>n = %{customdata}<extra></extra>` } as Plotly.Data]}
          layout={{ ...BASE_LAYOUT, hovermode: 'closest', annotations, margin: { l: 96, r: 16, t: 12, b: 88 },
            xaxis: { ...BASE_LAYOUT.xaxis, type: 'category', tickangle: -35, automargin: true, showgrid: false, tickfont: { size: 10 } },
            yaxis: { ...BASE_LAYOUT.yaxis, type: 'category', autorange: 'reversed', automargin: true, showgrid: false, tickfont: { size: 10 } } }}
          config={{ ...PLOT_CONFIG, displayModeBar: 'hover' }} useResizeHandler style={{ width: '100%', height: '100%' }} />
      </div>
      {minN < nFiles && <p className="text-[11px] text-muted">{t('batch.corr.pairwise')}</p>}
      <p className="text-[11px] text-muted">{t('batch.corr.note')}</p>
    </div>
  )
}
