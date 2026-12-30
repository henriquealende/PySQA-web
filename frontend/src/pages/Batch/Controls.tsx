import { useCallback, useState, type ReactNode } from 'react'
import { Plus, Pencil, X } from 'lucide-react'
import clsx from 'clsx'
import { useStore } from '../../store/useStore'
import type { MetricKey, FieldType } from '../../types'
import TonalityPrecisionSelect from '../../components/TonalityPrecision'
import BinauralToggle from '../../components/BinauralToggle'
import { BINAURAL_METRICS } from '../../utils/channelState'
import { useT } from '../../i18n'
import { newModelId } from '../../utils/batchModels'
import ModelEditor from './ModelEditor'
import ItemsDialog from '../../components/account/ItemsDialog'
import { useSignedIn } from '../../components/account/AccountItemsButton'
import ColumnPicker from './ColumnPicker'
import { applyPreset } from './columnGroups'
import { ANNOYANCE_MODELS, BATCH_METRICS } from './config'

/** Batch set-up: one row with the chosen columns (metrics, annoyance models, own models) and "+ Add column", which opens the picker; a second
 *  row with the options, the field type and `actions` (Compute, Export...). */
export default function Controls({ busy, actions }: { busy: boolean; actions: ReactNode }) {
  const t = useT()
  const { fieldType, setFieldType, batchMetrics: selected, batchAnnoyance: annoyance, batchModels: models, setBatchMetrics, setBatchAnnoyance, setBatchModels } = useStore()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const signedIn = useSignedIn()
  const [accountModels, setAccountModels] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  const editing = editingId ? models.find(x => x.id === editingId) : null
  const labelOf = (k: MetricKey) => BATCH_METRICS.find(x => x.key === k)?.label ?? k
  const setModelOn = (id: string, on: boolean) => setBatchModels(models.map(x => x.id === id ? { ...x, on } : x))
  const newModel = () => {
    const id = newModelId()
    setBatchModels([...models, { id, name: t('pp.batch.modelDefaultName', { n: models.length + 1 }), unit: '', intercept: 0, weights: {}, on: true }])
    setOpen(false); setEditingId(id)
  }
  const onModels = models.filter(m => m.on)
  const empty = !selected.length && !annoyance.length && !onModels.length

  const chip = 'inline-flex items-stretch rounded-full border text-xs overflow-hidden'
  const xBtn = (label: string, onClick: () => void) => (
    <button type="button" onClick={onClick} disabled={busy} aria-label={t('bp.remove', { name: label })} title={t('bp.remove', { name: label })}
      className="pl-1 pr-2 opacity-70 hover:opacity-100 disabled:opacity-30"><X size={12} /></button>
  )

  return (
    <>
      {/* Row 1: the columns of the table */}
      <div className="relative">
        <div className="flex flex-wrap items-center gap-2" data-testid="batch-columns">
          <span className="eyebrow shrink-0 whitespace-nowrap">{t('bp.columns')}</span>
          {selected.map(k => (
            <span key={k} className={clsx(chip, 'border-teal bg-teal/15 text-teal')} data-testid={`chip-${k}`}>
              <span className="pl-3 pr-1 py-1 font-medium">{labelOf(k)}</span>
              {xBtn(labelOf(k), () => setBatchMetrics(selected.filter(x => x !== k)))}
            </span>
          ))}
          {ANNOYANCE_MODELS.filter(a => annoyance.includes(a.key)).map(a => (
            <span key={a.key} className={clsx(chip, 'border-amber-500 bg-amber-500/15 text-amber-400')} title={t(a.tipKey)} data-testid={`chip-ann-${a.key}`}>
              <span className="pl-3 pr-1 py-1 font-medium">{t(a.fullKey)}</span>
              {xBtn(t(a.fullKey), () => setBatchAnnoyance(annoyance.filter(x => x !== a.key)))}
            </span>
          ))}
          {onModels.map(m => (
            <span key={m.id} className={clsx(chip, 'border-dashed border-amber-500 bg-amber-500/10 text-amber-400')}>
              <span className="pl-3 pr-1 py-1 font-medium">{m.name || t('pp.batch.modelUnnamed')}</span>
              <button type="button" onClick={() => setEditingId(editingId === m.id ? null : m.id)} aria-label={t('pp.batch.modelEdit')} title={t('pp.batch.modelEdit')}
                className="px-1 opacity-70 hover:opacity-100"><Pencil size={11} /></button>
              {xBtn(m.name, () => setModelOn(m.id, false))}
            </span>
          ))}
          {empty && <span className="text-xs text-muted">{t('bp.empty')}</span>}
          <button type="button" onClick={() => setOpen(o => !o)} disabled={busy} aria-expanded={open} aria-haspopup="dialog" data-picker-toggle data-testid="add-column"
            className="flex items-center gap-1 px-3 py-1 text-xs font-semibold rounded-md border border-dashed border-teal text-teal bg-teal/5 hover:bg-teal/15 transition-colors disabled:opacity-40">
            <Plus size={13} /> {t('bp.add')}
          </button>
        </div>

        {open && !busy && (
          <ColumnPicker
            metrics={selected} annoyance={annoyance} models={models}
            onMetrics={setBatchMetrics} onAnnoyance={setBatchAnnoyance}
            onPreset={id => { const r = applyPreset(selected, annoyance, id); setBatchMetrics(r.metrics); setBatchAnnoyance(r.annoyance) }}
            onToggleModel={id => setModelOn(id, !models.find(m => m.id === id)?.on)}
            onEditModel={id => { setOpen(false); setEditingId(id) }}
            onNewModel={newModel}
            onAccountModels={signedIn ? () => { setOpen(false); setAccountModels(true) } : undefined}
            onClear={() => { setBatchMetrics([]); setBatchAnnoyance([]); setBatchModels(models.map(m => ({ ...m, on: false }))) }}
            onClose={close}
          />
        )}
      </div>

      {/* Row 2: options, field type and actions */}
      <div className="flex flex-wrap items-center gap-2">
        {selected.includes('tonality_ecma') && <TonalityPrecisionSelect compact disabled={busy} />}
        {selected.some(k => BINAURAL_METRICS.includes(k)) && <BinauralToggle compact disabled={busy} />}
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
        <div className="flex-1" />
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      </div>

      {signedIn && accountModels && <ItemsDialog kind="batch_model" onClose={() => setAccountModels(false)} />}

      {editing && (
        <ModelEditor
          model={editing}
          labelOf={labelOf}
          shortOf={k => BATCH_METRICS.find(x => x.key === k)?.short ?? k}
          onChange={patch => setBatchModels(models.map(x => x.id === editing.id ? { ...x, ...patch } : x))}
          onDelete={() => { setBatchModels(models.filter(x => x.id !== editing.id)); setEditingId(null) }}
          onClose={() => setEditingId(null)}
        />
      )}
    </>
  )
}
