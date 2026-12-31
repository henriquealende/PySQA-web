/** The saved items of one kind: open (where it applies), rename and delete. Used by the dialog and by My account. */
import { useCallback, useEffect, useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { deleteItem, listItems, updateItem } from '../../api/itemsApi'
import { SignedOutError } from '../../api/accountApi'
import { messageOf } from '../../api/errors'
import { useAccount } from '../../store/useAccount'
import { MAX_ITEM_NAME, MAX_MODEL_NAME, type ItemKind, type ItemSummary } from '../../utils/accountItems'
import { useLocale, useT } from '../../i18n'
import { useItemAction } from './useItemAction'
import { MAX_SET_NAME } from '../../utils/targetSets'

export const itemField = 'w-full min-w-0 bg-panel border border-field rounded px-2 py-1.5 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal'

export default function SavedList({ kind, onOpen, openLabel, reload = 0 }: { kind: ItemKind; onOpen?: (item: ItemSummary) => void; openLabel?: string; reload?: number }) {
  const t = useT()
  const locale = useLocale()
  const { busy, run } = useItemAction()
  const [items, setItems] = useState<ItemSummary[] | null>(null)
  const [error, setError] = useState('')
  const [edit, setEdit] = useState<{ id: string; name: string } | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)

  const load = useCallback(async () => {
    try { setItems(await listItems(kind)); setError('') } catch (e) {
      if (e instanceof SignedOutError) useAccount.getState().setMe(null)
      setError(messageOf(e))
    }
  }, [kind])
  useEffect(() => { void load() }, [load, reload])

  const rename = (item: ItemSummary) => (e: React.FormEvent) => {
    e.preventDefault()
    const name = edit!.name.trim()
    if (!name || name === item.name) { setEdit(null); return }
    void run(async () => {
      try { await updateItem(item.id, item.revision, { name }); setEdit(null) } finally { await load() }
    })
  }
  const remove = (id: string) => void run(async () => { try { await deleteItem(id); setRemoving(null) } finally { await load() } })

  if (error) {
    return (
      <p className="text-xs text-amber-300" role="status" data-testid="saved-error">
        {error} <button type="button" className="underline" onClick={() => void load()}>{t('acc.items.again')}</button>
      </p>
    )
  }
  if (!items) return <p className="text-xs text-teal animate-pulse">{t('acc.items.loading')}</p>
  if (!items.length) return <p className="text-[11px] text-muted" data-testid="saved-empty">{t(`acc.items.none.${kind}`)}</p>
  return (
    <ul className="flex flex-col divide-y divide-border" data-testid={`saved-${kind}`}>
      {items.map((item) => (
        <li key={item.id} className="py-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          {edit?.id === item.id ? (
            <form onSubmit={rename(item)} className="flex flex-1 flex-wrap items-center gap-2">
              <input autoFocus value={edit.name} maxLength={kind === 'batch_model' ? MAX_MODEL_NAME : kind === 'targets' ? MAX_SET_NAME : MAX_ITEM_NAME} aria-label={t('acc.items.newName')}
                onChange={(e) => setEdit({ id: item.id, name: e.target.value })} className={`${itemField} flex-1 basis-40`} />
              <button type="submit" disabled={busy || !edit.name.trim()} className="btn btn-primary btn-sm">{t('acc.items.saveName')}</button>
              <button type="button" onClick={() => setEdit(null)} className="btn btn-ghost btn-sm">{t('acc.items.cancel')}</button>
            </form>
          ) : removing === item.id ? (
            <>
              <span className="flex-1 basis-40 text-xs text-fg break-words">{t('acc.items.deleteAsk', { name: item.name })}</span>
              <button type="button" onClick={() => remove(item.id)} disabled={busy} data-testid="saved-delete-yes"
                className="btn btn-sm border border-red-400/60 text-red-300 hover:bg-red-500/10">{t('acc.items.delete')}</button>
              <button type="button" onClick={() => setRemoving(null)} className="btn btn-ghost btn-sm">{t('acc.items.cancel')}</button>
            </>
          ) : (
            <>
              <span className="flex-1 min-w-0 basis-32">
                <span className="block text-xs text-fg break-words">{item.name}</span>
                {item.updated_at && <span className="block text-[11px] text-muted">{new Date(item.updated_at).toLocaleDateString(locale)}</span>}
              </span>
              {onOpen && <button type="button" onClick={() => onOpen(item)} disabled={busy} className="btn btn-secondary btn-sm" data-testid="saved-open">{openLabel ?? t('acc.items.open')}</button>}
              <button type="button" onClick={() => { setEdit({ id: item.id, name: item.name }); setRemoving(null) }} title={t('acc.items.rename')}
                aria-label={`${t('acc.items.rename')}: ${item.name}`} className="icon-btn icon-btn-ghost w-8 h-8" data-testid="saved-rename"><Pencil size={14} /></button>
              <button type="button" onClick={() => { setRemoving(item.id); setEdit(null) }} title={t('acc.items.delete')}
                aria-label={`${t('acc.items.delete')}: ${item.name}`} className="icon-btn icon-btn-ghost w-8 h-8" data-testid="saved-delete"><Trash2 size={14} /></button>
            </>
          )}
        </li>
      ))}
    </ul>
  )
}
