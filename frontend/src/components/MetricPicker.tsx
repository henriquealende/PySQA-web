import { useEffect, useRef, type ReactNode } from 'react'
import { AlertTriangle, History, LayoutGrid } from 'lucide-react'
import { useStore } from '../store/useStore'
import { useLimits } from '../api/limitsApi'
import { useT } from '../i18n'
import { misfits } from '../hooks/useFits'
import { METRIC_GROUPS, metricsOf, type CatalogFilter, type RealMetric } from '../utils/metricCatalog'
import MetricOptions from './MetricOptions'
import ChannelNotice from './ChannelNotice'
import FitHint from './FitHint'

const fmt = (x: number) => String(Math.round(x * 10) / 10)

/** A row of choices: one line that scrolls sideways on a phone (the chosen one is brought into view), wrapped from sm up. */
export function ChipRow({ label, active, children }: { label: string; active: string; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = row.current, on = el?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (el && on) el.scrollTo({ left: on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2 })      // the row only, never the page
  }, [active])
  return <div ref={row} role="group" aria-label={label} className="chip-row">{children}</div>
}

/** The files whose length the server does not accept for a metric: the seconds that fit in the selected file, or null when all of it does. */
function useFitsOf() {
  const table = useLimits()
  const { files, selectedId, precision, sections } = useStore()
  const file = files.find((f) => f.audio_id === selectedId)
  return (key: RealMetric): number | null => {
    if (!file) return null
    return misfits(table, key, precision, [{ file, section: sections[file.audio_id] ?? null }])[0]?.fitsS ?? null
  }
}

interface Props { filter: CatalogFilter; onFilter: (f: CatalogFilter) => void; recent: RealMetric[] }

/** The controls of the Metrics tab, above the chart: the groups, the metrics of the chosen group, and the options of the metric on screen. */
export function MetricPicker({ filter, onFilter, recent }: Props) {
  const t = useT()
  const { metricKey, setMetricKey, files, selectedId, compareIds } = useStore()
  const fitsOf = useFitsOf()
  const file = files.find((f) => f.audio_id === selectedId)
  const shown = files.filter((f) => f.audio_id === selectedId || compareIds.includes(f.audio_id))
  const items = metricsOf(filter, recent)
  const anyPressed = (items as string[]).includes(metricKey)
  const groups: { id: CatalogFilter; icon?: ReactNode }[] = [
    { id: 'all', icon: <LayoutGrid size={13} aria-hidden="true" /> },
    ...(recent.length ? [{ id: 'recent' as const, icon: <History size={13} aria-hidden="true" /> }] : []),
    ...METRIC_GROUPS.map((g) => ({ id: g.id })),
  ]
  return (
    <div className="flex flex-col gap-2" data-testid="metric-picker">
      <ChipRow label={t('mc.groups')} active={filter}>
        {groups.map(({ id, icon }) => (
          <button key={id} type="button" className="chip-btn" aria-pressed={filter === id} data-testid={`mg-${id}`}
            onClick={() => { onFilter(id); if (id === 'all' || !(metricsOf(id, recent) as string[]).includes(metricKey)) setMetricKey('none') }}>
            {icon}{t(`mc.g.${id}`)}
          </button>
        ))}
      </ChipRow>
      <div className="flex flex-col gap-2 empty:hidden sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4">
      {metricKey !== 'none' && filter !== 'all' && (
        <ChipRow label={t('pp.page.metric')} active={metricKey}>
          {items.map((key, i) => {
            const max = fitsOf(key)
            return (
              <button key={key} type="button" className="chip-btn chip-btn-sub" aria-pressed={metricKey === key} data-testid={`metric-${key}`}
                data-shortcut={metricKey === key || (!anyPressed && i === 0) ? 'metric' : undefined}
                title={max != null ? t('mc.fits', { x: fmt(max) }) : undefined}
                onClick={() => setMetricKey(key)}>
                {max != null && <AlertTriangle size={12} aria-hidden="true" />}
                {t(filter === 'recent' ? `mc.${key}.full` : `mc.${key}.n`)}
              </button>
            )
          })}
        </ChipRow>
      )}
      {metricKey !== 'none' && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 empty:hidden">
          <MetricOptions metric={metricKey} binaural={shown.some((f) => f.channels > 1)} />
          <FitHint />
        </div>
      )}
      </div>
      {metricKey !== 'none' && file && file.channels > 1 && <ChannelNotice audioId={file.audio_id} />}
    </div>
  )
}

/** With no metric chosen: every metric of the filter with one line on what it tells, and how much of the file fits when not all of it does. */
export function MetricCatalog({ filter, recent }: Pick<Props, 'filter' | 'recent'>) {
  const t = useT()
  const setMetricKey = useStore((s) => s.setMetricKey)
  const fitsOf = useFitsOf()
  const blocks = filter === 'all' ? METRIC_GROUPS.map((g) => ({ id: g.id as CatalogFilter, items: g.items })) : [{ id: filter, items: metricsOf(filter, recent) }]
  const first = blocks[0]?.items[0]
  return (
    <div className="sm:h-full sm:overflow-y-auto p-1 pb-3" data-testid="metric-catalog">
      <p className="mb-3 text-sm text-fg-soft">{t('mc.pick')}</p>
      <div className="space-y-4">
        {blocks.map((b) => (
          <section key={b.id} aria-label={t(`mc.g.${b.id}`)}>
            <h2 className="eyebrow mb-1.5">{t(`mc.g.${b.id}`)}</h2>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
              {b.items.map((key) => {
                const max = fitsOf(key)
                return (
                  <button key={key} type="button" onClick={() => setMetricKey(key)} data-testid={`card-${key}`} data-shortcut={key === first ? 'metric' : undefined}
                    className="flex flex-col items-start gap-0.5 rounded-lg border border-border bg-surface px-3 py-2 text-left transition-colors hover:border-teal/50 hover:bg-panel focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal">
                    <span className="text-xs font-semibold text-fg">{t(`mc.${key}.full`)}</span>
                    <span className="text-xs leading-snug text-muted">{t(`mc.${key}.d`)}</span>
                    {max != null && (
                      <span className="mt-0.5 flex items-center gap-1 text-[11px] text-amber-300"><AlertTriangle size={11} aria-hidden="true" />{t('mc.fits', { x: fmt(max) })}</span>
                    )}
                  </button>
                )
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
