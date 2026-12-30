/** My account: take the preferences of this browser to the account, or bring the account's here. Always by hand. */
import { useCallback, useEffect, useState } from 'react'
import Card from '../ui/Card'
import { useItemAction } from './useItemAction'
import { applyPrefs } from './preferences'
import { createItem, deleteItem, getItem, ItemError, listItems, updateItem } from '../../api/itemsApi'
import { SignedOutError } from '../../api/accountApi'
import { messageOf } from '../../api/errors'
import { useAccount } from '../../store/useAccount'
import { usePrefs } from '../../store/usePrefs'
import { toast } from '../../store/useToast'
import { PREFERENCES_NAME, prefsPayload, readPrefs, samePrefs, type Item, type SyncedPrefs } from '../../utils/accountItems'
import { useLang, useT } from '../../i18n'

export default function PreferencesCard() {
  const t = useT()
  const { busy, run } = useItemAction()
  const theme = usePrefs((s) => s.theme)
  const startPage = usePrefs((s) => s.startPage)
  const language = useLang((s) => s.lang)
  const mine: SyncedPrefs = { theme, language, startPage }
  const [item, setItem] = useState<Item | null | undefined>(undefined)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const head = (await listItems('preferences')).find((i) => i.name === PREFERENCES_NAME)
      setItem(head ? await getItem(head.id) : null); setError('')
    } catch (e) {
      if (e instanceof SignedOutError) useAccount.getState().setMe(null)
      setError(messageOf(e))
    }
  }, [])
  useEffect(() => { void load() }, [load])

  const theirs = item ? readPrefs(item.payload) : null
  const same = !!theirs && samePrefs(mine, theirs)
  const describe = (p: Partial<SyncedPrefs>) => [
    p.theme && `${t('set.theme')}: ${t(`acc.prefs.theme.${p.theme}`)}`,
    p.language && `${t('set.language')}: ${p.language === 'pt' ? 'Português' : 'English'}`,
    p.startPage && `${t('set.start')}: ${t(p.startPage === 'home' ? 'set.startHome' : 'set.startPost')}`,
  ].filter(Boolean).join(' · ')

  const save = () => void run(async () => {
    try {
      if (item) await updateItem(item.id, item.revision, { payload: prefsPayload(mine) })
      else await createItem('preferences', PREFERENCES_NAME, prefsPayload(mine))
      toast.success(t('acc.prefs.saved'))
    } catch (e) {
      // saved elsewhere meanwhile: show what is there now and let the person choose again
      if (!(e instanceof ItemError) || !['item_conflict', 'item_exists', 'item_not_found'].includes(e.code)) throw e
      toast.error(messageOf(e))
    }
    await load()
  })
  const forget = () => void run(async () => { await deleteItem(item!.id); await load() })

  return (
    <Card title={t('acc.prefs.title')} bodyClassName="px-3 pb-3 flex flex-col gap-2" testId="prefs-card">
      <p className="text-[11px] text-muted">{t('acc.prefs.what')}</p>
      {error ? (
        <p className="text-xs text-amber-300" role="status">{error} <button type="button" className="underline" onClick={() => void load()}>{t('acc.items.again')}</button></p>
      ) : item === undefined ? <p className="text-xs text-teal animate-pulse">{t('acc.items.loading')}</p> : (
        <>
          <dl className="text-xs flex flex-col gap-1">
            <div><dt className="inline text-muted">{t('acc.prefs.here')}: </dt><dd className="inline text-fg">{describe(mine)}</dd></div>
            <div><dt className="inline text-muted">{t('acc.prefs.account')}: </dt><dd className="inline text-fg">{theirs ? (same ? t('acc.prefs.same') : describe(theirs)) : t('acc.prefs.none')}</dd></div>
          </dl>
          <div className="flex flex-wrap gap-2">
            {theirs && !same && <button type="button" className="btn btn-secondary btn-sm" onClick={() => { applyPrefs(theirs); toast.success(t('acc.prefs.applied')) }} data-testid="prefs-apply">{t('acc.prefs.apply')}</button>}
            {!same && <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={save} data-testid="prefs-save">{t(item ? 'acc.prefs.replace' : 'acc.prefs.save')}</button>}
            {item && <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={forget}>{t('acc.prefs.forget')}</button>}
          </div>
        </>
      )}
    </Card>
  )
}
