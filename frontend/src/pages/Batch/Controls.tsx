import { useState, type ReactNode } from 'react'
import { Plus, Pencil } from 'lucide-react'
import clsx from 'clsx'
import { useStore } from '../../store/useStore'
import type { MetricKey, FieldType } from '../../types'
import TonalityPrecisionSelect from '../../components/TonalityPrecision'
import BinauralToggle from '../../components/BinauralToggle'
import { BINAURAL_METRICS } from '../../utils/channelState'
import { useT } from '../../i18n'
import { newModelId } from '../../utils/batchModels'
import ModelEditor from './ModelEditor'
import { ANNOYANCE_MODELS, BATCH_METRICS } from './config'

/** Metrics, annoyance models, field type and the user's own models. `actions` (Compute, Export...) sit at the end of the second row. */
export default function Controls({ busy, actions }: { busy: boolean; actions: ReactNode }) {
  const t = useT()
  const { fieldType, setFieldType, batchMetrics: selected, batchAnnoyance: annoyance, batchModels: models, setBatchMetrics, setBatchAnnoyance, setBatchModels } = useStore()
  const [editingId, setEditingId] = useState<string | null>(null)

  const toggle = (k: MetricKey) => setBatchMetrics(selected.includes(k) ? selected.filter(x => x !== k) : [...selected, k])
  const toggleAnn = (k: string) => setBatchAnnoyance(annoyance.includes(k) ? annoyance.filter(x => x !== k) : [...annoyance, k])
  const editing = editingId ? models.find(x => x.id === editingId) : null

  return (
    <>
      {/* Row 1: metrics */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-muted uppercase tracking-wider shrink-0 whitespace-nowrap">{t('pp.batch.metrics')}</span>
        {BATCH_METRICS.map(({ key, label }) => (
          <button key={key} onClick={() => toggle(key)} disabled={busy} aria-pressed={selected.includes(key)}
            className={clsx('px-2.5 py-1 text-xs rounded border transition-colors disabled:opacity-40',
              selected.includes(key) ? 'bg-teal/20 border-teal text-teal font-medium' : 'bg-panel border-border text-muted hover:text-white')}>
            {label}
          </button>
        ))}
      </div>

      {/* Row 2: annoyance + field type + actions */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-muted uppercase tracking-wider shrink-0 whitespace-nowrap">{t('pp.batch.annoyance')}</span>
        {ANNOYANCE_MODELS.map(({ key, fullKey, tipKey }) => (
          <button key={key} onClick={() => toggleAnn(key)} disabled={busy} title={t(tipKey)} aria-pressed={annoyance.includes(key)}
            className={clsx('px-2.5 py-1 text-xs rounded border transition-colors disabled:opacity-40',
              annoyance.includes(key) ? 'bg-amber-500/20 border-amber-500 text-amber-400 font-medium' : 'bg-panel border-border text-muted hover:text-white')}>
            {t(fullKey)}
          </button>
        ))}

        <div className="flex-1" />

        <div className="flex items-center gap-2">
          <span className="text-[11px] text-muted">{t('pp.batch.field')}</span>
          <div className="seg" role="group" aria-label={t('pp.batch.field')}>
            {(['free', 'diffuse'] as FieldType[]).map(ft => (
              <button key={ft} onClick={() => setFieldType(ft)} disabled={busy} aria-pressed={fieldType === ft}>
                {ft === 'free' ? t('pp.batch.free') : t('pp.batch.diffuse')}
              </button>
            ))}
          </div>
        </div>

        {selected.includes('tonality_ecma') && <TonalityPrecisionSelect compact disabled={busy} />}
        {selected.some(k => BINAURAL_METRICS.includes(k)) && <BinauralToggle compact disabled={busy} />}

        {actions}
      </div>

      {/* Row 3: user-defined models */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-muted uppercase tracking-wider shrink-0 whitespace-nowrap">{t('pp.batch.models')}</span>
        {models.map(m => (
          <span key={m.id} className={clsx('inline-flex items-stretch rounded border text-xs overflow-hidden',
            m.on ? 'border-amber-500 bg-amber-500/20 text-amber-400' : 'border-border bg-panel text-muted')}>
            <button onClick={() => setBatchModels(models.map(x => x.id === m.id ? { ...x, on: !x.on } : x))} disabled={busy}
              aria-pressed={m.on} title={t('pp.batch.modelToggle')}
              className={clsx('px-2.5 py-1 transition-colors disabled:opacity-40', m.on ? 'font-medium' : 'hover:text-white')}>
              {m.name || t('pp.batch.modelUnnamed')}
            </button>
            <button onClick={() => setEditingId(editingId === m.id ? null : m.id)}
              aria-label={t('pp.batch.modelEdit')} title={t('pp.batch.modelEdit')}
              className="px-1.5 border-l border-current/30 hover:text-white transition-colors"><Pencil size={11} /></button>
          </span>
        ))}
        <button onClick={() => {
            const id = newModelId()
            setBatchModels([...models, { id, name: t('pp.batch.modelDefaultName', { n: models.length + 1 }), unit: '', intercept: 0, weights: {}, on: true }])
            setEditingId(id)
          }}
          disabled={busy || models.length >= 20}
          className="flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-dashed border-border text-muted hover:text-white transition-colors disabled:opacity-40">
          <Plus size={12} /> {t('pp.batch.modelNew')}
        </button>
      </div>
      {editing && (
        <ModelEditor
          model={editing}
          labelOf={k => BATCH_METRICS.find(x => x.key === k)?.label ?? k}
          shortOf={k => BATCH_METRICS.find(x => x.key === k)?.short ?? k}
          onChange={patch => setBatchModels(models.map(x => x.id === editing.id ? { ...x, ...patch } : x))}
          onDelete={() => { setBatchModels(models.filter(x => x.id !== editing.id)); setEditingId(null) }}
          onClose={() => setEditingId(null)}
        />
      )}
    </>
  )
}
