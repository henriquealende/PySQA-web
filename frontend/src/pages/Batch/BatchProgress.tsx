import { Loader2 } from 'lucide-react'
import { useT } from '../../i18n'
import type { BatchProgressState } from './useBatchRun'

export default function BatchProgress({ progress, onCancel }: { progress: BatchProgressState; onCancel: () => void }) {
  const t = useT()
  const { step, total, label, startedAt, etaTotal } = progress
  const elapsed = (Date.now() - startedAt) / 1000
  const pct = total > 0 ? Math.round((step / total) * 100) : 0
  return (
    <div className="flex flex-col gap-2 py-3 px-4 bg-panel rounded-lg border border-border">
      <div className="flex items-center gap-2 text-xs text-muted">
        <Loader2 size={13} className="animate-spin text-teal shrink-0" />
        <span className="truncate flex-1">{label}</span>
        <span className="tabular-nums text-[11px] shrink-0 text-teal font-semibold">{step}/{total}</span>
      </div>
      <div className="w-full h-2 bg-dark rounded-full overflow-hidden border border-border/50">
        <div className="h-full rounded-full transition-all duration-200 ease-out"
          style={{ width: `${pct}%`, background: 'linear-gradient(90deg, rgb(var(--c-teal)), rgb(var(--c-teal) / 0.7))' }} />
      </div>
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-muted/70 tabular-nums flex-1">
          {Math.round(elapsed)} s{etaTotal ? t('pp.batch.etaOf', { n: Math.round(etaTotal) }) : ''}
        </span>
        <span className="text-[11px] text-muted/70 tabular-nums">{pct}%</span>
        <button onClick={onCancel}
          className="px-3 py-0.5 text-xs text-muted hover:text-fg border border-border rounded transition-colors">
          {t('pp.batch.cancel')}
        </button>
      </div>
    </div>
  )
}
