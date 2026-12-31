/**
 * Target sets (#402): choose one (from the account or a file), see what applying it changes, and keep what is on screen as a set.
 * Files work without an account; the account is only offered where accounts exist.
 */
import { useRef, useState } from 'react'
import { Download, Save, Upload } from 'lucide-react'
import Modal from '../../../components/account/Modal'
import SavedList, { itemField } from '../../../components/account/SavedList'
import { useItemAction } from '../../../components/account/useItemAction'
import { createItem, getItem, ItemError, listItems, updateItem } from '../../../api/itemsApi'
import { downloadBlob } from '../../../api/exportApi'
import { useAccount } from '../../../store/useAccount'
import { toast } from '../../../store/useToast'
import { useLocale, useT } from '../../../i18n'
import {
  cleanSetText, fileErrorKey, MAX_DESCRIPTION, MAX_SET_NAME, MAX_TARGETS_BYTES, parseTargetSet, readTargetSet, serializeTargetSet, setFileName,
  TargetError, targetsPayload, TARGETS_EXT, type SetDraft, type TargetSet,
} from '../../../utils/targetSets'
import { freeName, type ItemSummary } from '../../../utils/accountItems'
import { applySet, previewSet } from './applySet'
import { columnName, flowLimitText, limitText, savedText, unitText } from './words'
import { describeLimit } from '../../../utils/batchLimits'

export const downloadSet = (set: TargetSet) => downloadBlob(new Blob([serializeTargetSet(set)], { type: 'application/json' }), setFileName(set.name))

/** A file of the person's: read and checked here, never sent anywhere by opening it. */
export async function readSetFile(file: File): Promise<TargetSet> {
  if (file.size > MAX_TARGETS_BYTES) throw new TargetError('tg.err.size')
  return parseTargetSet(await file.text())
}
export function setFromItem(payload: unknown, name: string): TargetSet | null {
  const set = readTargetSet(payload)
  return set && { ...set, name: cleanSetText(name, MAX_SET_NAME) || set.name }      // renamed in the account: its name there
}

function Preview({ set, columns, onApply, onBack }: { set: TargetSet; columns: string[]; onApply: () => void; onBack: () => void }) {
  const t = useT()
  const locale = useLocale()
  const plan = previewSet(set, columns)
  const note = 'block text-[11px]'
  return (
    <div className="flex flex-col gap-3" data-testid="targets-preview">
      <div>
        <p className="text-sm font-semibold text-fg break-words">{set.name}</p>
        {set.savedAt && <p className="text-[11px] text-muted">{t('tg.savedOn', { date: savedText(set, locale) })}</p>}
        {set.description && <p className="text-xs text-fg-soft break-words">{set.description}</p>}
      </div>
      {plan.table.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="eyebrow">{t('tg.tableLimits')}</h3>
          <ul className="flex flex-col divide-y divide-border">
            {plan.table.map(s => (
              <li key={s.limit.metric} className="py-1 text-xs text-fg break-words">
                {limitText(t, s.limit, locale)}
                {s.old && <span className={`${note} text-amber-300`}>{t('tg.replaces', { old: describeLimit(s.old, locale) })}</span>}
                {s.oldStat && <span className={`${note} text-amber-300`} data-testid="targets-stat-change">{t('tg.statChange', { from: t('pp.batch.stat.' + s.oldStat), to: t('pp.batch.stat.' + s.limit.stat) })}</span>}
                {!s.inTable && <span className={`${note} text-amber-300`}>{t('tg.noColumn')}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {set.flow.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="eyebrow">{t('tg.flowLimits')}</h3>
          <ul className="flex flex-col divide-y divide-border">
            {set.flow.map((l, i) => {
              const kind = plan.flow.steps.find(s => s.index === i)?.kind ?? 'left'
              return (
                <li key={i} className="py-1 text-xs text-fg break-words">
                  {flowLimitText(t, l)}
                  <span className={`${note} ${kind === 'add' ? 'text-muted' : 'text-amber-300'}`}>{t('tg.flow.' + kind)}</span>
                  {l.limit.need_cal === false && <span className={`${note} text-amber-300`}>{t('tg.judgesUncal')}</span>}
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {plan.dropped.length > 0 && (
        <p className="text-xs text-amber-300 break-words" data-testid="targets-dropped">{t('tg.dropped', { list: plan.dropped.map(k => columnName(t, k)).join(', ') })}</p>
      )}
      {plan.flow.removed > 0 && <p className="text-xs text-amber-300">{t('tg.otherSetBlocks', { n: plan.flow.removed })}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={onBack}>{t('tg.back')}</button>
        <button type="button" className="btn btn-primary" data-testid="targets-apply" onClick={() => { applySet(set, columns); toast.success(t('tg.applied', { name: set.name })); onApply() }}>{t('tg.apply')}</button>
      </div>
    </div>
  )
}

function SaveForm({ draft, labelOfLeft, start, onDone, onBack }: {
  draft: SetDraft; labelOfLeft: (key: string) => string; start: { name: string; description: string }; onDone: () => void; onBack: () => void
}) {
  const t = useT()
  const locale = useLocale()
  const signedIn = useAccount(s => s.status === 'on' && !!s.me)
  const accounts = useAccount(s => s.status === 'on')
  const { busy, run } = useItemAction()
  const [name, setName] = useState(start.name)
  const [description, setDescription] = useState(start.description)
  const [over, setOver] = useState<ItemSummary | null>(null)
  const made = (as = name): TargetSet | null => {
    const n = cleanSetText(as, MAX_SET_NAME)
    return n ? readTargetSet(targetsPayload({ name: n, description: cleanSetText(description, MAX_DESCRIPTION), savedAt: new Date().toISOString(), limits: draft.limits, flow: draft.flow })) : null
  }
  const empty = !draft.limits.length && !draft.flow.length
  const saved = () => { toast.success(t('acc.items.saved')); onDone() }
  const askOver = async () => setOver((await listItems('targets')).find(i => i.name === cleanSetText(name, MAX_SET_NAME)) ?? null)
  const save = (e: React.FormEvent) => {
    e.preventDefault()
    const set = made()
    if (!set || !signedIn) return
    void run(async () => {
      try { await createItem('targets', set.name, targetsPayload(set)); saved() } catch (err) {
        if (err instanceof ItemError && err.code === 'item_exists') await askOver()
        else throw err
      }
    })
  }
  const replace = () => void run(async () => {
    try { await updateItem(over!.id, over!.revision, { payload: targetsPayload(made()!) }); saved() } catch (err) {
      if (err instanceof ItemError && (err.code === 'item_conflict' || err.code === 'item_not_found')) await askOver()
      else throw err
    }
  })
  const copy = () => void run(async () => {
    const free = freeName(name, new Set((await listItems('targets')).map(i => i.name)), MAX_SET_NAME)
    await createItem('targets', free, targetsPayload(made(free)!)); saved()
  })

  if (over) {
    return (
      <div className="flex flex-col gap-3" role="alert" data-testid="targets-question">
        <p className="text-xs text-fg break-words">{t('acc.items.existsAsk', { name: over.name, date: new Date(over.updated_at).toLocaleDateString(locale) })}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={() => setOver(null)}>{t('acc.items.cancel')}</button>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={copy}>{t('acc.items.asCopy')}</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={replace} data-testid="targets-replace">{t('acc.items.replaceAccount')}</button>
        </div>
      </div>
    )
  }
  return (
    <form onSubmit={save} className="flex flex-col gap-2.5" data-testid="targets-save-form">
      <label className="flex flex-col gap-1 text-[11px] text-muted">
        <span>{t('tg.name')}</span>
        <input value={name} maxLength={MAX_SET_NAME} placeholder={t('tg.namePlaceholder')} onChange={e => setName(e.target.value)} className={itemField} data-testid="targets-name" />
      </label>
      <label className="flex flex-col gap-1 text-[11px] text-muted">
        <span>{t('tg.description')}</span>
        <textarea value={description} maxLength={MAX_DESCRIPTION} rows={2} onChange={e => setDescription(e.target.value)} className={itemField} data-testid="targets-description" />
      </label>
      <ul className="flex flex-col divide-y divide-border" data-testid="targets-draft">
        {draft.limits.map(l => <li key={l.metric} className="py-1 text-xs text-fg break-words">{limitText(t, l, locale)}</li>)}
        {draft.flow.map((l, i) => <li key={i} className="py-1 text-xs text-fg break-words">{flowLimitText(t, l)}</li>)}
      </ul>
      {empty && <p className="text-xs text-amber-300">{t('tg.nothing')}</p>}
      {draft.left.length > 0 && (
        <ul className="text-[11px] text-amber-300 flex flex-col gap-0.5" data-testid="targets-left-out">
          {draft.left.map(l => <li key={l.key}>{t('tg.left.' + l.reason, { name: labelOfLeft(l.key) })}</li>)}
        </ul>
      )}
      <p className="text-[11px] text-muted">{draft.limits.map(l => unitText(l.metric, l.unit)).some(u => u === 'dBFS') ? t('tg.dbfsNote') : t('tg.fileNote')}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={onBack}>{t('tg.back')}</button>
        <button type="button" className="btn btn-secondary" disabled={empty || !name.trim()} data-testid="targets-download"
          onClick={() => { const set = made(); if (set) downloadSet(set) }}><Download size={13} aria-hidden="true" />{t('tg.download')}</button>
        {signedIn && <button type="submit" className="btn btn-primary" disabled={busy || empty || !name.trim()} data-testid="targets-save"><Save size={13} aria-hidden="true" />{t('tg.saveAccount')}</button>}
      </div>
      {accounts && !signedIn && (
        <button type="button" className="self-end text-[11px] text-muted underline hover:text-teal" onClick={() => useAccount.getState().openSignIn()}>{t('tg.signInToKeep')}</button>
      )}
    </form>
  )
}

export default function TargetsDialog({ columns, draft, labelOfLeft, current, onClose }: {
  columns: string[]; draft: () => SetDraft; labelOfLeft: (key: string) => string; current: TargetSet | null; onClose: () => void
}) {
  const t = useT()
  const signedIn = useAccount(s => s.status === 'on' && !!s.me)
  const accounts = useAccount(s => s.status === 'on')
  const { run } = useItemAction()
  const [view, setView] = useState<'home' | 'save'>('home')
  const [chosen, setChosen] = useState<TargetSet | null>(null)
  const [error, setError] = useState('')
  const file = useRef<HTMLInputElement>(null)

  const open = (item: ItemSummary) => void run(async () => {
    const set = setFromItem((await getItem(item.id)).payload, item.name)
    if (set) { setChosen(set); setError('') } else setError(t('tg.err.unreadable'))
  })
  const openFile = async (f: File | undefined) => {
    if (file.current) file.current.value = ''
    if (!f) return
    try { setChosen(await readSetFile(f)); setError('') } catch (e) { setError(t(fileErrorKey(e))) }
  }

  return (
    <Modal title={t(chosen ? 'tg.applyTitle' : view === 'save' ? 'tg.saveTitle' : 'tg.title')} onClose={onClose} testId="targets-dialog">
      {chosen ? <Preview set={chosen} columns={columns} onApply={onClose} onBack={() => setChosen(null)} />
        : view === 'save' ? <SaveForm draft={draft()} labelOfLeft={labelOfLeft} start={{ name: current?.name ?? '', description: current?.description ?? '' }} onDone={onClose} onBack={() => setView('home')} />
          : (
            <>
              <p className="text-[11px] text-muted">{t('tg.what')}</p>
              {signedIn && (
                <div className="flex flex-col gap-1">
                  <h3 className="eyebrow">{t('acc.items.inAccount')}</h3>
                  <SavedList kind="targets" onOpen={open} />
                </div>
              )}
              {error && <p className="text-xs text-red-400" role="alert" data-testid="targets-error">{error}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-secondary" onClick={() => file.current?.click()} data-testid="targets-open-file"><Upload size={13} aria-hidden="true" />{t('tg.openFile')}</button>
                <input ref={file} type="file" accept={`${TARGETS_EXT},.json,application/json`} className="hidden" data-testid="targets-file" onChange={e => void openFile(e.target.files?.[0])} />
                <button type="button" className="btn btn-primary" onClick={() => setView('save')} data-testid="targets-save-screen"><Save size={13} aria-hidden="true" />{t('tg.saveScreen')}</button>
              </div>
              {accounts && !signedIn && (
                <button type="button" className="self-start text-[11px] text-muted underline hover:text-teal" onClick={() => { onClose(); useAccount.getState().openSignIn() }}>{t('tg.signInToKeep')}</button>
              )}
            </>
          )}
    </Modal>
  )
}
