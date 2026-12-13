import { useEffect, useMemo, useState } from 'react'
import Plot from '../../../components/Plot'
import Notice from '../../../components/Notice'
import { BASE_LAYOUT, PLOT_CONFIG, C_TEAL, C_ORANGE } from '../../../components/plot/common'
import { useT } from '../../../i18n'
import { linearFit, pairs, pearson, spearman, correlationTest, formatP, MIN_FILES_CORRELATION } from '../../../utils/stats'
import { ColumnSelect, ChartProps, axisTitle, fileName, usableColumns, valueOf, sig } from './shared'

/** "y = 1.23·x − 0.5" with the signs written out. */
export function equationText(slope: number, intercept: number): string {
  const b = Math.abs(intercept)
  return `y = ${sig(slope)}·x ${intercept < 0 ? '−' : '+'} ${sig(b)}`
}

/** Metric × metric: every point is a file (its name on hover), with an optional least-squares line, its equation, R² and the correlations. */
export default function ScatterCard({ rows, columns }: ChartProps) {
  const t = useT()
  const usable = usableColumns(rows, columns)
  const [xk, setXk] = useState(usable[0]?.key ?? '')
  const [yk, setYk] = useState(usable[1]?.key ?? usable[0]?.key ?? '')
  const [fit, setFit] = useState(true)
  const [names, setNames] = useState(false)
  useEffect(() => {
    const ks = usable.map(c => c.key)
    if (!ks.includes(xk)) setXk(ks[0] ?? '')
    if (!ks.includes(yk)) setYk(ks.find(k => k !== xk) ?? ks[0] ?? '')
  }, [usable.map(c => c.key).join('|')])   // eslint-disable-line react-hooks/exhaustive-deps
  const cx = usable.find(c => c.key === xk), cy = usable.find(c => c.key === yk)

  const pts = useMemo(() => rows.map(r => ({ name: fileName(r), x: cx ? valueOf(r, cx.key) : null, y: cy ? valueOf(r, cy.key) : null }))
    .filter((p): p is { name: string; x: number; y: number } => p.x != null && p.y != null), [rows, cx, cy])

  if (usable.length < 2 || !cx || !cy) return <p className="text-xs text-muted py-6 text-center">{t('batch.chart.needTwo')}</p>

  const xs = pts.map(p => p.x), ys = pts.map(p => p.y)
  const f = pts.length >= 2 ? linearFit(xs, ys) : null
  const r = pearson(xs, ys), rho = spearman(xs, ys)
  const [px] = pairs(xs, ys)
  const xmin = Math.min(...px), xmax = Math.max(...px)
  const tr = correlationTest(r, xs.length, 'pearson'), ts = correlationTest(rho, xs.length, 'spearman')
  const rText = r == null ? '—' : `${sig(r, 3)}${tr ? ` (p ${tr.p < 0.001 ? '' : '= '}${formatP(tr.p)}${tr.ci ? `, 95 % CI ${sig(tr.ci[0], 3)} ${t('batch.corr.to')} ${sig(tr.ci[1], 3)}` : ''})` : ''}`
  const rhoText = rho == null ? '—' : `${sig(rho, 3)}${ts ? ` (p ${ts.p < 0.001 ? '' : '= '}${formatP(ts.p)})` : ''}`
  const summary = f
    ? `${equationText(f.slope, f.intercept)} · R² = ${sig(f.r2, 3)} · r = ${rText} · ρ = ${rhoText} · n = ${f.n}`
    : ''

  const traces: Plotly.Data[] = [{
    x: xs, y: ys, text: pts.map(p => p.name), type: 'scatter', mode: names ? 'markers+text' : 'markers', name: t('batch.scatter.files'),
    textposition: 'top center', textfont: { size: 11, color: '#cbd5e1' },
    marker: { color: C_TEAL, size: 10, line: { color: '#0f1923', width: 1 } },
    hovertemplate: `<b>%{text}</b><br>${cx.short}: %{x:.4g}<br>${cy.short}: %{y:.4g}<extra></extra>`,
  } as Plotly.Data]
  if (fit && f) traces.push({
    x: [xmin, xmax], y: [f.slope * xmin + f.intercept, f.slope * xmax + f.intercept], type: 'scatter', mode: 'lines', name: t('batch.scatter.fit'),
    line: { color: C_ORANGE, width: 2, dash: 'dash' }, hoverinfo: 'skip',
  } as Plotly.Data)

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <ColumnSelect label="X" value={cx.key} columns={usable} onChange={setXk} />
        <ColumnSelect label="Y" value={cy.key} columns={usable} onChange={setYk} />
        <label className="flex items-center gap-1.5 text-[11px] text-muted cursor-pointer"><input type="checkbox" checked={fit} onChange={e => setFit(e.target.checked)} /> {t('batch.scatter.showFit')}</label>
        <label className="flex items-center gap-1.5 text-[11px] text-muted cursor-pointer"><input type="checkbox" checked={names} onChange={e => setNames(e.target.checked)} /> {t('batch.scatter.showNames')}</label>
      </div>
      <div className="h-[380px]" data-testid="batch-scatter">
        <Plot data={traces}
          layout={{ ...BASE_LAYOUT, hovermode: 'closest', showlegend: false,
            margin: { l: 62, r: 20, t: 16, b: 56 },
            xaxis: { ...BASE_LAYOUT.xaxis, title: { text: axisTitle(cx) }, automargin: true },
            yaxis: { ...BASE_LAYOUT.yaxis, title: { text: axisTitle(cy) }, automargin: true } }}
          config={{ ...PLOT_CONFIG, displayModeBar: 'hover' }} useResizeHandler style={{ width: '100%', height: '100%' }} />
      </div>
      {fit && f && <p className="text-xs text-white tabular-nums break-words" data-testid="batch-fit">{summary}</p>}
      {pts.length < 2 && <p className="text-[11px] text-amber-300">{t('batch.scatter.fewPoints')}</p>}
      {pts.length >= 2 && pts.length < MIN_FILES_CORRELATION && <Notice id="batch.scatterFew" signature={String(pts.length)}>{t('batch.corr.fewFiles', { n: pts.length, min: MIN_FILES_CORRELATION })}</Notice>}
      <p className="text-[11px] text-muted">{t('batch.scatter.note')}</p>
    </div>
  )
}
