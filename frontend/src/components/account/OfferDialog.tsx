/**
 * The first time an account is used in this browser with something here worth taking (#384): the offer to copy it to the
 * account. What differs from an item already there is asked, never overwritten on its own, and nothing is deleted here.
 */
import { useCallback, useEffect, useState } from 'react'
import Modal from './Modal'
import { useItemAction } from './useItemAction'
import { applyPrefs, localPrefs } from './preferences'
import { createItem, getItem, listItems, updateItem } from '../../api/itemsApi'
import { useStore } from '../../store/useStore'
import { useBatchFlow } from '../../store/useBatchFlow'
import { toast } from '../../store/useToast'
import {
  flowNamesFiles, freeName, MAX_ITEM_NAME, MAX_MODEL_NAME, offerNames, offerRows, parseAsked, readPrefs, worthModel,
  type ItemSummary, type OfferRow,
} from '../../utils/accountItems'
import { useT } from '../../i18n'

const ASKED = 'pysqa.accountAsked'
type Choice = 'take' | 'skip' | 'account' | 'replace' | 'copy' | 'use'

const askedBefore = (account: string) => { try { return parseAsked(localStorage.getItem(ASKED)).includes(account) } catch { return true } }
const remember = (account: string) => {
  try { localStorage.setItem(ASKED, JSON.stringify([...parseAsked(localStorage.getItem(ASKED)).filter((a) => a !== account), account])) } catch { /* asked again next time */ }
}

const local = () => ({ models: useStore.getState().batchModels, flow: useBatchFlow.getState().flow, prefs: localPrefs() })

export default function OfferDialog({ account }: { account: string }) {
  const t = useT()
  const { busy, run } = useItemAction()
  const [plan, setPlan] = useState<{ rows: OfferRow[]; names: ItemSummary[] } | null>(null)
  const [choice, setChoice] = useState<Record<string, Choice>>({})

  const build = useCallback(async () => {
    const flowName = t('acc.offer.flowName'), unnamed = t('pp.batch.modelUnnamed')
    const wanted = offerNames(local(), flowName, unnamed)
    if (!wanted.length) return { rows: [] as OfferRow[], names: [] as ItemSummary[] }
    const names = await listItems()
    const there = names.filter((i) => wanted.some((w) => w.kind === i.kind && w.name === i.name))
    const items = []
    for (const head of there) items.push(await getItem(head.id))     // one at a time: the server has a small pool
    return { rows: offerRows(local(), items, flowName, unnamed), names }
  }, [t])

  useEffect(() => {
    if (!account || askedBefore(account)) return
    let timer = 0, gone = false
    build().then((found) => {
      if (gone) return
      if (!found.rows.length) { remember(account); return }
      const show = () => {     // after whatever dialog is open (a tour, a question)
        if (document.querySelector('[role="dialog"][aria-modal="true"]')) { timer = window.setTimeout(show, 1000); return }
        remember(account)
        setPlan(found)
      }
      show()
    }).catch(() => { /* accounts away: asked again another time, nothing on screen */ })
    return () => { gone = true; window.clearTimeout(timer) }
  }, [account])   // eslint-disable-line react-hooks/exhaustive-deps

  if (!plan) return null
  const chosen = (r: OfferRow): Choice => choice[r.key] ?? (r.remote ? 'account' : 'take')
  const close = () => setPlan(null)
  const acts = plan.rows.some((r) => !['skip', 'account'].includes(chosen(r)))
  const label = (r: OfferRow) => (r.kind === 'preferences' ? t('acc.offer.prefs') : t(r.kind === 'batch_flow' ? 'acc.offer.flow' : 'acc.offer.model', { name: r.name }))

  const take = () => void run(async () => {
    const taken = new Set(plan.names.map((i) => `${i.kind}/${i.name}`))
    try {
      for (const r of plan.rows) {
        const c = chosen(r)
        if (c === 'take') await createItem(r.kind, r.name, r.payload)
        else if (c === 'replace') await updateItem(r.remote!.id, r.remote!.revision, { payload: r.payload })
        else if (c === 'copy') {
          const max = r.kind === 'batch_model' ? MAX_MODEL_NAME : MAX_ITEM_NAME
          const names = new Set([...taken].filter((k) => k.startsWith(`${r.kind}/`)).map((k) => k.slice(r.kind.length + 1)))
          const name = freeName(r.name, names, max)
          taken.add(`${r.kind}/${name}`)
          await createItem(r.kind, name, r.payload)
        } else if (c === 'use') { const p = readPrefs(r.remote!.payload); if (p) applyPrefs(p) }
      }
      toast.success(t('acc.offer.done'))
      close()
    } catch (e) {
      // what already went is not offered again; a change made elsewhere is asked about anew
      setChoice({})
      await build().then((next) => (next.rows.length ? setPlan(next) : close()), () => {})
      throw e
    }
  })

  const select = 'w-full bg-panel border border-field rounded px-2 py-1.5 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal'
  return (
    <Modal title={t('acc.offer.title')} onClose={close} testId="offer-dialog">
      <p className="text-xs leading-relaxed text-fg-soft">{t('acc.offer.text')}</p>
      <ul className="flex flex-col gap-2.5">
        {plan.rows.map((r) => (
          <li key={r.key} className="text-xs text-fg" data-testid={`offer-${r.key}`}>
            {r.remote ? (
              <label className="flex flex-col gap-1">
                <span className="break-words">{label(r)}</span>
                <span className="text-[11px] text-amber-300">{t('acc.offer.differs')}</span>
                <select value={chosen(r)} onChange={(e) => setChoice({ ...choice, [r.key]: e.target.value as Choice })} className={select}>
                  <option value="account">{t('acc.offer.keep')}</option>
                  <option value="replace">{t('acc.offer.replace')}</option>
                  {r.kind === 'preferences' ? <option value="use">{t('acc.offer.use')}</option> : <option value="copy">{t('acc.offer.copy')}</option>}
                </select>
              </label>
            ) : (
              <label className="flex items-start gap-2">
                <input type="checkbox" className="accent-teal mt-0.5" checked={chosen(r) === 'take'} onChange={(e) => setChoice({ ...choice, [r.key]: e.target.checked ? 'take' : 'skip' })} />
                <span className="break-words min-w-0">{label(r)}</span>
              </label>
            )}
          </li>
        ))}
      </ul>
      {plan.rows.some((r) => r.kind === 'batch_flow') && flowNamesFiles(useBatchFlow.getState().flow) && <p className="text-[11px] text-amber-300">{t('acc.items.fileNames')}</p>}
      <p className="text-[11px] text-muted">{t('acc.offer.stays')}{useStore.getState().batchModels.some(worthModel) && ` ${t('acc.offer.session')}`}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={close} data-testid="offer-later">{t('acc.offer.later')}</button>
        <button type="button" className="btn btn-primary" onClick={take} disabled={busy || !acts} data-testid="offer-take">{t('acc.offer.take')}</button>
      </div>
    </Modal>
  )
}
