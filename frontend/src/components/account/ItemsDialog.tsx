/**
 * Batch models or processing flows in the account (#384): save the one on screen and open a saved one. The browser stays the
 * default: nothing here replaces or removes anything without the person saying so.
 */
import { useState } from 'react'
import Modal from './Modal'
import SavedList, { itemField } from './SavedList'
import { useItemAction } from './useItemAction'
import { createItem, getItem, ItemError, listItems, updateItem } from '../../api/itemsApi'
import { downloadBlob } from '../../api/exportApi'
import { useStore } from '../../store/useStore'
import { useBatchFlow } from '../../store/useBatchFlow'
import { toast } from '../../store/useToast'
import { newModelId } from '../../utils/batchModels'
import { serializeFlow, type BatchFlow } from '../../utils/batchFlow'
import {
  flowNamesFiles, flowPayload, freeName, isDefaultFlow, MAX_ITEM_NAME, MAX_MODEL_NAME, MAX_MODELS, modelPayload, readFlow,
  readModel, sameFlow, sameModel, type ItemSummary,
} from '../../utils/accountItems'
import type { BatchModel } from '../../types'
import { useLocale, useT } from '../../i18n'

type Ask =
  | { what: 'saveOver'; there: ItemSummary; changed?: boolean }
  | { what: 'model'; model: BatchModel; local: BatchModel }
  | { what: 'flow'; flow: BatchFlow }

export default function ItemsDialog({ kind, model, onClose }: { kind: 'batch_model' | 'batch_flow'; model?: BatchModel; onClose: () => void }) {
  const t = useT()
  const locale = useLocale()
  const { busy, run } = useItemAction()
  const flow = useBatchFlow((s) => s.flow)
  const isFlow = kind === 'batch_flow'
  const canSave = isFlow || !!model
  const max = isFlow ? MAX_ITEM_NAME : MAX_MODEL_NAME
  const [name, setName] = useState(model?.name ?? '')
  const [ask, setAsk] = useState<Ask | null>(null)
  const [reload, setReload] = useState(0)

  const payload = () => (isFlow ? flowPayload(flow) : modelPayload({ ...model!, name: name.trim() }))
  const saved = () => { setAsk(null); setReload((n) => n + 1); toast.success(t('acc.items.saved')) }
  /** The item with this name, to ask about replacing it. */
  const askOver = async (changed?: boolean) => {
    const there = (await listItems(kind)).find((i) => i.name === name.trim())
    setAsk(there ? { what: 'saveOver', there, changed } : null)
  }
  const save = (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    void run(async () => {
      try { await createItem(kind, name.trim(), payload()); saved() } catch (err) {
        if (err instanceof ItemError && err.code === 'item_exists') await askOver()
        else throw err
      }
    })
  }
  const replace = (there: ItemSummary) => void run(async () => {
    try { await updateItem(there.id, there.revision, { payload: payload() }); saved() } catch (err) {
      if (err instanceof ItemError && (err.code === 'item_conflict' || err.code === 'item_not_found')) { setReload((n) => n + 1); await askOver(true) }
      else throw err
    }
  })
  const saveCopy = () => void run(async () => {
    const free = freeName(name, new Set((await listItems(kind)).map((i) => i.name)), max)
    await createItem(kind, free, isFlow ? flowPayload(flow) : modelPayload({ ...model!, name: free }))
    setName(free)
    saved()
  })

  // ── opening ──
  const useFlow = (next: BatchFlow) => { useBatchFlow.getState().setFlow(next); toast.success(t('flow.opened')); onClose() }
  const addModel = (next: BatchModel) => {
    const { batchModels, setBatchModels } = useStore.getState()
    if (batchModels.length >= MAX_MODELS) { toast.error(t('acc.items.tooManyModels', { n: MAX_MODELS })); return }
    const id = batchModels.some((m) => m.id === next.id) ? newModelId() : next.id
    setBatchModels([...batchModels, { ...next, id, on: true }])
    toast.success(t('acc.items.opened')); onClose()
  }
  const replaceModel = (next: BatchModel, local: BatchModel) => {
    const { batchModels, setBatchModels } = useStore.getState()
    setBatchModels(batchModels.map((m) => (m.id === local.id ? { ...next, id: local.id, on: true } : m)))
    toast.success(t('acc.items.opened')); onClose()
  }
  const open = (item: ItemSummary) => void run(async () => {
    const full = await getItem(item.id)
    if (isFlow) {
      const next = readFlow(full.payload)
      const now = useBatchFlow.getState().flow
      if (isDefaultFlow(now) || sameFlow(now, next)) useFlow(next)
      else setAsk({ what: 'flow', flow: next })
      return
    }
    const next = readModel(full.payload, full.name)
    if (!next) { toast.error(t('acc.items.unreadable')); return }
    const local = useStore.getState().batchModels.find((m) => m.name.trim() === next.name.trim())
    if (!local) addModel(next)
    else if (sameModel(local, next)) replaceModel(next, local)
    else setAsk({ what: 'model', model: next, local })
  })

  const back = <button type="button" className="btn btn-ghost" onClick={() => setAsk(null)}>{t('acc.items.cancel')}</button>
  return (
    <Modal title={t(isFlow ? 'acc.items.flows' : 'acc.items.models')} onClose={onClose} testId="items-dialog">
      {ask ? (
        <div className="flex flex-col gap-3" role="alert" data-testid="items-question">
          <p className="text-xs leading-relaxed text-fg break-words">
            {ask.what === 'saveOver'
              ? t(ask.changed ? 'acc.items.changedAsk' : 'acc.items.existsAsk', { name: ask.there.name, date: new Date(ask.there.updated_at).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' }) })
              : ask.what === 'flow' ? t('acc.items.flowAsk') : t('acc.items.modelAsk', { name: ask.local.name })}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            {back}
            {ask.what === 'saveOver' && (
              <>
                <button type="button" className="btn btn-secondary" disabled={busy} onClick={saveCopy} data-testid="items-copy">{t('acc.items.asCopy')}</button>
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => replace(ask.there)} data-testid="items-replace">{t('acc.items.replaceAccount')}</button>
              </>
            )}
            {ask.what === 'flow' && (
              <>
                <button type="button" className="btn btn-secondary" data-testid="items-replace-local" onClick={() => useFlow(ask.flow)}>{t('acc.items.replaceHere')}</button>
                <button type="button" className="btn btn-primary" data-testid="items-download-first" onClick={() => {
                  downloadBlob(new Blob([serializeFlow(useBatchFlow.getState().flow)], { type: 'application/json' }), 'fluxo.pysqa-fluxo')
                  useFlow(ask.flow)
                }}>{t('acc.items.downloadFirst')}</button>
              </>
            )}
            {ask.what === 'model' && (
              <>
                <button type="button" className="btn btn-secondary" onClick={() => replaceModel(ask.model, ask.local)}>{t('acc.items.replaceHere')}</button>
                <button type="button" className="btn btn-primary" data-testid="items-add-copy" onClick={() => {
                  const taken = new Set(useStore.getState().batchModels.map((m) => m.name.trim()))
                  addModel({ ...ask.model, name: freeName(ask.model.name, taken, MAX_MODEL_NAME) })
                }}>{t('acc.items.addCopy')}</button>
              </>
            )}
          </div>
        </div>
      ) : (
        <>
          {canSave && (
            <form onSubmit={save} className="flex flex-col gap-1.5">
              <label className="flex flex-col gap-1 text-[11px] text-muted">
                <span>{t(isFlow ? 'acc.items.saveFlow' : 'acc.items.saveModel')}</span>
                <span className="flex gap-2">
                  <input value={name} maxLength={max} placeholder={t('acc.items.namePlaceholder')} onChange={(e) => setName(e.target.value)} className={itemField} data-testid="items-name" />
                  <button type="submit" disabled={busy || !name.trim()} className="btn btn-primary shrink-0" data-testid="items-save">{t('acc.items.save')}</button>
                </span>
              </label>
              {isFlow && flowNamesFiles(flow) && <p className="text-[11px] text-amber-300">{t('acc.items.fileNames')}</p>}
            </form>
          )}
          <div className="flex flex-col gap-1">
            <h3 className="eyebrow">{t('acc.items.inAccount')}</h3>
            <SavedList kind={kind} onOpen={open} reload={reload} />
          </div>
        </>
      )}
    </Modal>
  )
}
