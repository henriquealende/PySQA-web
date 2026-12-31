import { useEffect, useState } from 'react'
import { Navigate } from 'react-router'
import { Download, LogIn, LogOut, Trash2, UserRound } from 'lucide-react'
import Card from '../../components/ui/Card'
import EmptyState from '../../components/ui/EmptyState'
import { HeroGlow, HeroWaves } from '../../components/HeroArt'
import Notice from '../../components/Notice'
import SavedList from '../../components/account/SavedList'
import PreferencesCard from '../../components/account/PreferencesCard'
import SensorsManager from '../../components/sensors/SensorsManager'
import SavedTargets from '../Batch/targets/SavedTargets'
import Modal from '../../components/account/Modal'
import { useSignOut } from '../../components/account/useSignOut'
import { useAccount } from '../../store/useAccount'
import { deleteAccount, exportAccount, saveProfile, SignedOutError } from '../../api/accountApi'
import { downloadBlob } from '../../api/exportApi'
import { messageOf } from '../../api/errors'
import { toast } from '../../store/useToast'
import { useBusyWhile } from '../../store/useBusy'
import { PROFILE_MAX, confirmsDelete, needsConsent, type Me, type ProfileField } from '../../utils/account'
import { useLang, useLocale, useT } from '../../i18n'

const field = 'w-full bg-panel border border-field rounded px-2 py-1.5 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal'
const PROVIDER_NAME = { google: 'Google', microsoft: 'Microsoft' } as const
const LABELS: [ProfileField, string][] = [['display_name', 'acc.profile.name'], ['company', 'acc.profile.company'], ['sector', 'acc.profile.sector'], ['intended_use', 'acc.profile.use']]

/** Runs one request of the page: the wait, the error with its next step, and signing out when the session is gone. */
function useAction() {
  const t = useT()
  const [busy, setBusy] = useState(false)
  useBusyWhile(busy, t('busy.account'))
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    try { await work() } catch (e) {
      if (e instanceof SignedOutError) useAccount.getState().setMe(null)
      toast.error(messageOf(e))
    } finally { setBusy(false) }
  }
  return { busy, run }
}

function Profile({ me }: { me: Me }) {
  const t = useT()
  const lang = useLang((s) => s.lang)
  const { busy, run } = useAction()
  const initial = () => ({ display_name: me.display_name, company: me.company, sector: me.sector, intended_use: me.intended_use })
  const [form, setForm] = useState(initial)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setForm(initial()) }, [me])
  const save = (e: React.FormEvent) => {
    e.preventDefault()
    void run(async () => { useAccount.getState().setMe(await saveProfile({ ...form, language: lang })); toast.success(t('acc.profile.saved')) })
  }
  return (
    <Card title={t('acc.profile.title')} bodyClassName="px-3 pb-3">
      <form onSubmit={save} className="flex flex-col gap-2.5">
        {LABELS.map(([k, label]) => (
          <label key={k} className="flex flex-col gap-1 text-[11px] text-muted">
            <span>{t(label)}{k !== 'display_name' && <span> ({t('acc.profile.optional')})</span>}</span>
            {k === 'intended_use'
              ? <textarea rows={3} maxLength={PROFILE_MAX[k]} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} className={field} data-testid={`profile-${k}`} />
              : <input type="text" maxLength={PROFILE_MAX[k]} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} className={field} data-testid={`profile-${k}`} />}
          </label>
        ))}
        <button type="submit" disabled={busy} className="btn btn-primary self-start" data-testid="profile-save">{t('acc.profile.save')}</button>
      </form>
    </Card>
  )
}

function DeleteDialog({ onClose, onExport }: { onClose: () => void; onExport: () => void }) {
  const t = useT()
  const { busy, run } = useAction()
  const [typed, setTyped] = useState('')
  const word = t('acc.delete.word')
  const ok = confirmsDelete(typed, word)
  const remove = (e: React.FormEvent) => {
    e.preventDefault()
    if (!ok) return
    void run(async () => { await deleteAccount(); useAccount.getState().setMe(null); toast.success(t('acc.delete.done')) })
  }
  return (
    <Modal title={t('acc.delete.dialogTitle')} onClose={onClose} testId="delete-dialog">
      <p className="text-xs text-fg">{t('acc.delete.lost')}</p>
      <ul className="list-disc pl-5 text-xs leading-relaxed text-fg-soft">
        {[1, 2, 3, 4].map((i) => <li key={i}>{t(`acc.delete.lost${i}`)}</li>)}
      </ul>
      <p className="text-xs leading-relaxed text-fg-soft">{t('acc.delete.stays')}</p>
      <button type="button" onClick={onExport} className="btn btn-secondary btn-sm self-start"><Download size={14} aria-hidden="true" />{t('acc.delete.exportFirst')}</button>
      <form onSubmit={remove} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-[11px] text-muted">
          <span>{t('acc.delete.type', { word })}</span>
          <input type="text" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} className={field} data-testid="delete-word" />
        </label>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>{t('acc.delete.cancel')}</button>
          <button type="submit" disabled={!ok || busy} className="btn border border-red-400/60 bg-red-500/10 text-red-300" data-testid="delete-confirm">{t('acc.delete.confirm')}</button>
        </div>
      </form>
    </Modal>
  )
}

export default function AccountPage() {
  const t = useT()
  const locale = useLocale()
  const { status, me, openSignIn } = useAccount()
  const signOut = useSignOut()
  const { busy, run } = useAction()
  const [deleting, setDeleting] = useState(false)
  useEffect(() => { if (!me) setDeleting(false) }, [me])

  if (status === 'loading') return null
  if (status === 'off') return <Navigate to="/post-processing" replace />     // a site without accounts has no such page

  const doExport = () => void run(async () => { downloadBlob(await exportAccount(), 'pysqa-account.json') })

  if (!me) {
    return (
      <div className="flex-1 overflow-y-auto p-3 sm:p-6 flex justify-center items-start">
        <EmptyState testId="account-signed-out" title={t('acc.page.signedOutTitle')} steps={[t('acc.page.step1'), t('acc.page.step2')]} note={t('acc.page.signedOutNote')}
          actions={<button type="button" className="btn btn-primary" onClick={() => openSignIn()}><LogIn size={14} aria-hidden="true" />{t('acc.signIn')}</button>} />
      </div>
    )
  }
  const accepted = me.consent && !needsConsent(me)
  return (
    <div className="flex-1 overflow-y-auto p-3 sm:p-6" data-testid="account-page">
      <div className="mx-auto w-full max-w-[620px] flex flex-col gap-3">
        <header className="relative shrink-0 overflow-hidden rounded-xl border border-border bg-surface">
          <HeroGlow />
          <HeroWaves className="absolute inset-x-0 bottom-0 w-full h-8 opacity-60" />
          <div className="relative flex items-center gap-4 px-4 pt-4 pb-7">
            <span className="flex shrink-0 items-center justify-center w-14 h-14 rounded-full border border-teal/50 bg-teal/15 text-xl font-semibold text-teal" aria-hidden="true">
              {me.display_name.trim().charAt(0).toUpperCase() || <UserRound size={24} />}
            </span>
            <div className="min-w-0">
              <h1 className="text-lg font-semibold text-fg">{t('acc.page.title')}</h1>
              {me.display_name && <p className="text-sm text-fg truncate">{me.display_name}</p>}
              <p className="text-xs text-fg-soft break-all">{me.identities.find((i) => i.email)?.email}</p>
            </div>
          </div>
        </header>
        {needsConsent(me) && (
          <Notice id="account.consent" signature={me.policy_version}
            actions={<button type="button" className="underline whitespace-nowrap" onClick={() => useAccount.setState({ consentLater: false })}>{t('acc.consent.review')}</button>}>
            {t('acc.consent.pending')}
          </Notice>
        )}
        <Profile me={me} />
        <Card title={t('acc.saved.title')} bodyClassName="px-3 pb-3 flex flex-col gap-2" testId="saved-card">
          <p className="text-[11px] text-muted">{t('acc.saved.text')}</p>
          <SavedTargets />
          {(['batch_flow', 'batch_model'] as const).map((kind) => (
            <div key={kind} className="flex flex-col gap-1">
              <h4 className="eyebrow">{t(kind === 'batch_flow' ? 'acc.saved.flows' : 'acc.saved.models')}</h4>
              <SavedList kind={kind} />
            </div>
          ))}
        </Card>
        <Card title={t('sens.title')} bodyClassName="px-3 pb-3 flex flex-col gap-2" testId="sensors-card">
          <p className="text-[11px] text-muted">{t('sens.accountText')}</p>
          <SensorsManager />
        </Card>
        <PreferencesCard />
        <Card title={t('acc.identity.title')} bodyClassName="px-3 pb-3 flex flex-col gap-1.5">
          {me.identities.map((i) => (
            <p key={i.provider} className="text-xs text-fg break-all">{PROVIDER_NAME[i.provider]} · <span className="text-fg-soft">{i.email ?? t('acc.identity.noEmail')}</span></p>
          ))}
          {accepted && me.consent!.accepted_at && (
            <p className="text-[11px] text-muted">{t('acc.identity.consent', { version: me.consent!.policy_version, date: new Date(me.consent!.accepted_at).toLocaleDateString(locale) })}</p>
          )}
          <button type="button" onClick={() => void signOut()} className="btn btn-secondary btn-sm self-start mt-1"><LogOut size={14} aria-hidden="true" />{t('acc.signOut')}</button>
        </Card>
        <Card title={t('acc.data.title')} bodyClassName="px-3 pb-3 flex flex-col gap-2">
          <p className="text-xs text-fg-soft">{t('acc.data.text')}</p>
          <button type="button" onClick={doExport} disabled={busy} className="btn btn-secondary btn-sm self-start" data-testid="account-export"><Download size={14} aria-hidden="true" />{t('acc.data.export')}</button>
        </Card>
        <Card title={t('acc.delete.title')} bodyClassName="px-3 pb-3 flex flex-col gap-2">
          <p className="text-xs text-fg-soft">{t('acc.delete.text')}</p>
          <button type="button" onClick={() => setDeleting(true)} className="btn btn-sm self-start border border-red-400/60 text-red-300 hover:bg-red-500/10" data-testid="account-delete"><Trash2 size={14} aria-hidden="true" />{t('acc.delete.open')}</button>
        </Card>
      </div>
      {deleting && <DeleteDialog onClose={() => setDeleting(false)} onExport={doExport} />}
    </div>
  )
}
