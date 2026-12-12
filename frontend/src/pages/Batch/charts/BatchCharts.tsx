import { useState } from 'react'
import { BarChart3, ScatterChart, Grid3x3 } from 'lucide-react'
import { useT } from '../../../i18n'
import type { ChartProps } from './shared'
import BarCard from './BarCard'
import ScatterCard from './ScatterCard'
import CorrelationCard from './CorrelationCard'

type Tab = 'bars' | 'scatter' | 'corr'
const TABS: { key: Tab; Icon: typeof BarChart3 }[] = [
  { key: 'bars', Icon: BarChart3 }, { key: 'scatter', Icon: ScatterChart }, { key: 'corr', Icon: Grid3x3 },
]

/** The Charts area under the table (loaded on demand: it brings Plotly). */
export default function BatchCharts(props: ChartProps) {
  const t = useT()
  const [tab, setTab] = useState<Tab>('bars')
  return (
    <section className="rounded-lg border border-border bg-surface/40 p-3 flex flex-col gap-3 shrink-0" aria-label={t('batch.charts')}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xs font-semibold text-muted uppercase tracking-wider">{t('batch.charts')}</h2>
        <div className="seg" role="group" aria-label={t('batch.charts')}>
          {TABS.map(({ key, Icon }) => (
            <button key={key} onClick={() => setTab(key)} aria-pressed={tab === key}><Icon size={13} aria-hidden="true" /> {t('batch.tab.' + key)}</button>
          ))}
        </div>
      </div>
      {tab === 'bars' && <BarCard {...props} />}
      {tab === 'scatter' && <ScatterCard {...props} />}
      {tab === 'corr' && <CorrelationCard {...props} />}
    </section>
  )
}
