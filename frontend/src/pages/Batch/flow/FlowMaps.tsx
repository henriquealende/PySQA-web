import { useMemo, useState } from 'react'
import clsx from 'clsx'
import Plot from '../../../components/Plot'
import Card from '../../../components/ui/Card'
import InfoTip from '../../../components/ui/InfoTip'
import { PLOT_CONFIG } from '../../../components/plot/common'
import { useT } from '../../../i18n'
import { useStore } from '../../../store/useStore'
import { flowMaps, type FlowMapSet, type FlowResult } from '../../../utils/batchFlow'
import { fileStyle } from './labels'
import { mapLayout, mapTraces } from './mapFigure'

/** The 2D maps of the order analyses, one file at a time with the same colour range for the whole batch. */
export default function FlowMaps({ result }: { result: FlowResult }) {
  const t = useT()
  const sets = useMemo(() => flowMaps(result), [result])
  const cmap = useStore(s => (s as any).orderParams?.cmap as string | undefined)
  const [pick, setPick] = useState<string | null>(null)
  const [file, setFile] = useState(0)
  const index = useMemo(() => Object.fromEntries(result.files.map((f, i) => [f.audio_id, i])), [result])
  if (!sets.length) return null
  const set = sets.find(s => s.id === pick) ?? sets[0]
  const fi = Math.min(file, set.files.length - 1)
  const job = result.jobs.find(j => j.id === set.jobId)
  const title = (s: FlowMapSet) => `${result.jobs.find(j => j.id === s.jobId)?.label ?? ''} · ${t(s.key === 'freq_map' ? 'flow.map.freq' : 'flow.map.order')}`
  return (
    <Card title={<span className="flex items-center gap-1.5">{t('flow.map.title')}<InfoTip label={t('flow.map.title')}>{t('flow.map.tip')}</InfoTip></span>}
      right={sets.length > 1 ? (
        <select value={set.id} onChange={e => setPick(e.target.value)} aria-label={t('flow.map.pick')} title={t('flow.map.pick')} data-testid="flow-map-pick"
          className="bg-panel border border-border rounded px-1 py-0.5 text-[11px] text-fg max-w-[220px]">
          {sets.map(s => <option key={s.id} value={s.id}>{title(s)}</option>)}
        </select>
      ) : <span className="text-[11px] text-muted">{title(set)}</span>}>
      <div className="flex flex-wrap gap-1.5 px-3 pb-2" role="tablist" aria-label={t('flow.map.file')} data-testid="flow-map-files">
        {set.files.map((f, i) => {
          const st = fileStyle(index[f.audio_id])
          return (
            <button key={f.audio_id} type="button" role="tab" aria-selected={i === fi} onClick={() => setFile(i)}
              className={clsx('rounded-full border px-2.5 py-0.5 text-[11px]', i === fi ? 'border-teal text-fg bg-teal/10' : 'border-border text-muted hover:text-fg')}>
              <b>{st.letter}</b> · {f.name}
            </button>
          )
        })}
      </div>
      <div className="relative h-[340px] sm:h-[420px] px-1 pb-1" data-testid="flow-map">
        <Plot data={mapTraces(set, fi, cmap, t('flow.map.orderLine'))} layout={mapLayout(set, t)} config={PLOT_CONFIG} useResizeHandler style={{ width: '100%', height: '100%' }} />
      </div>
      {job && <p className="px-3 pb-2 text-[11px] text-muted">{t('flow.map.scale', { dyn: 80, unit: set.unit })}</p>}
    </Card>
  )
}
