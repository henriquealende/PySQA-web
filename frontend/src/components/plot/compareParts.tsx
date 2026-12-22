import { useState } from 'react'
import { AlertTriangle, Loader2 } from 'lucide-react'
import clsx from 'clsx'
import { useT } from '../../i18n'
import type { CmpFile, CompareSet } from '../../hooks/useCompare'
import type { Slot } from '../../hooks/useMultiFetch'

/** Files whose curves are hidden by a click on their chip in the legend. */
export function useHiddenFiles(): [Set<string>, (id: string) => void] {
  const [hidden, setHidden] = useState<Set<string>>(() => new Set())
  const toggle = (id: string) => setHidden((h) => { const n = new Set(h); if (n.has(id)) n.delete(id); else n.add(id); return n })
  return [hidden, toggle]
}

/**
 * Legend of a comparison, drawn above the chart (not over it): one chip per file with its colour, letter and name, in a single row that
 * scrolls sideways when the files do not fit (a phone). A click hides or shows that file's curves. The chip of a file still being loaded
 * has a spinner. Optionally a switch for the delta mode ("Δ vs A") sits at the end.
 */
export function CompareLegend({ cmp, hidden, onToggle, loading, delta }: {
  cmp: CompareSet
  hidden: Set<string>
  onToggle: (id: string) => void
  loading?: Set<string>
  delta?: { on: boolean; onChange: (v: boolean) => void; title: string }
}) {
  const t = useT()
  if (!cmp.multi) return null
  return (
    <div className="flex items-center gap-2 px-2 shrink-0 text-[11px]" data-testid="compare-legend">
      <ul className="flex flex-1 min-w-0 items-center gap-1.5 overflow-x-auto pb-0.5" aria-label={t('cmp.legend')}>
        {cmp.list.map((f) => {
          const off = hidden.has(f.id)
          return (
            <li key={f.id} className="shrink-0">
              <button onClick={() => onToggle(f.id)} aria-pressed={!off} title={t(off ? 'cmp.show' : 'cmp.hide', { name: f.name })}
                className={clsx('flex items-center gap-1.5 rounded-full border px-2 py-0.5 transition-opacity', off && 'opacity-40')}
                style={{ borderColor: f.color + '80', background: f.color + '18', color: f.color }}>
                <span className="inline-block h-0 w-4 shrink-0 border-t-2" style={{ borderColor: f.color, borderStyle: f.dash === 'dash' ? 'dashed' : 'solid' }} aria-hidden="true" />
                <span className="font-semibold">{f.letter}</span>
                <span className="max-w-[9rem] truncate text-fg">{f.short}</span>
                {loading?.has(f.id) && <Loader2 size={10} className="animate-spin" aria-hidden="true" />}
              </button>
            </li>
          )
        })}
      </ul>
      {delta && (
        <button onClick={() => delta.onChange(!delta.on)} aria-pressed={delta.on} title={delta.title} data-testid="delta-toggle"
          className={clsx('shrink-0 rounded border px-2 py-0.5 font-semibold transition-colors', delta.on ? 'border-teal bg-teal text-dark' : 'border-border text-muted hover:text-fg')}>
          Δ vs A
        </button>
      )}
    </div>
  )
}

/** Compared files that could not be loaded, one line each (the others are drawn anyway). */
export function FileErrors({ cmp, slots }: { cmp: CompareSet; slots: Record<string, Slot<unknown>> }) {
  const bad = cmp.list.filter((f) => slots[f.id]?.status === 'error')
  if (!bad.length) return null
  return (
    <div className="px-2 shrink-0 space-y-0.5">
      {bad.map((f) => (
        <p key={f.id} className="flex items-start gap-1.5 text-[11px] text-red-400"><AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span><strong style={{ color: f.color }}>{f.letter} · {f.short}</strong>: {(slots[f.id] as { error: string }).error}</span></p>
      ))}
    </div>
  )
}

/** Warns when files with and without a microphone calibration are drawn on the same level axis. */
export function MixedUnitsNote({ show, delta = false }: { show: boolean; delta?: boolean }) {
  const t = useT()
  if (!show) return null
  return (
    <p className="flex items-start gap-1.5 px-2 text-[11px] text-amber-300 shrink-0" data-testid="mixed-units">
      <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden="true" />{t(delta ? 'cmp.mixedDelta' : 'cmp.mixedUnits')}
    </p>
  )
}

/** Style of a file's curve: the old single-file colour when nothing is compared, the file's own colour and dash otherwise. */
export const lineOf = (cmp: CompareSet, f: CmpFile, single: string, width = 1.2) => ({
  color: cmp.multi ? f.color : single, width, ...(cmp.multi && f.dash === 'dash' ? { dash: 'dash' as const } : {}),
})
