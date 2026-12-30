import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import Modal from './Modal'
import BrandPanel from './BrandPanel'
import { AudioLines, KeyRound, UserRound } from 'lucide-react'
import ProviderButton from './ProviderButton'
import Notice from '../Notice'
import InfoTip from '../ui/InfoTip'
import { useAccount } from '../../store/useAccount'
import { useStore } from '../../store/useStore'
import { useBusy } from '../../store/useBusy'
import { cancelResume, saveResume } from '../../api/resume'
import { loginUrl, safeReturnTo, type ProviderId } from '../../utils/account'
import { PRIVACY_PATH } from '../../utils/privacy'
import { useLang, useT } from '../../i18n'

/** What the dialog promises about the screen behind it: each page says only what was checked for it. */
const keepKey = (path: string) =>
  path.startsWith('/data-acquisition') ? 'acc.dialog.keepDaq' : path.startsWith('/listening-test') ? 'acc.dialog.keepJury' : 'acc.dialog.keep'

const FACTS = [[KeyRound, 'acc.dialog.fact1'], [UserRound, 'acc.dialog.fact2'], [AudioLines, 'acc.dialog.fact3']] as const

/** Choose a provider, accept the privacy policy, keep the screen and leave. */
export default function SignInDialog() {
  const t = useT()
  const lang = useLang((s) => s.lang)
  const navigate = useNavigate()
  const { dialog, providers, closeSignIn } = useAccount()
  const unsaved = useStore((s) => s.daqUnsaved)
  const calculating = useBusy((s) => s.tasks.length > 0)
  const [accepted, setAccepted] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [notKept, setNotKept] = useState(false)

  // "Back" from the provider can bring this very page back from the browser's cache: nothing was lost, so nothing to restore
  useEffect(() => {
    const show = (e: PageTransitionEvent) => { if (e.persisted) { cancelResume(); setLeaving(false) } }
    window.addEventListener('pageshow', show)
    return () => window.removeEventListener('pageshow', show)
  }, [])

  if (!providers) return null

  const go = async (p: ProviderId) => {
    setLeaving(true)
    const kept = await saveResume(dialog?.intent)
    if (!kept && !notKept) { setNotKept(true); setLeaving(false); return }
    window.location.assign(loginUrl(p, safeReturnTo(window.location.pathname, window.location.search), providers.policyVersion, lang))
  }

  return (
    <Modal title={t('acc.dialog.title')} onClose={closeSignIn} testId="sign-in-dialog"
      side={<BrandPanel leaving={leaving} />}>
      {dialog?.reason && <p className="text-sm text-fg">{dialog.reason}</p>}
      <ul className="home-rise flex flex-col gap-2" style={{ animationDelay: '80ms' }}>
        {FACTS.map(([Icon, key]) => (
          <li key={key} className="flex items-center gap-2.5 text-xs sm:text-[13px] leading-snug text-fg-soft">
            <span className="flex shrink-0 items-center justify-center w-7 h-7 rounded-lg bg-teal/15 text-teal"><Icon size={15} aria-hidden="true" /></span>
            {t(key)}
          </li>
        ))}
      </ul>
      {unsaved && (
        <Notice id="account.recording" tone="error" signature="open"
          actions={<button type="button" className="underline whitespace-nowrap" onClick={() => { closeSignIn(); navigate('/data-acquisition') }}>{t('acc.dialog.toRecording')}</button>}>
          {t('acc.dialog.recording')}
        </Notice>
      )}
      {calculating && !unsaved && <Notice id="account.busy">{t('acc.dialog.busy')}</Notice>}
      {notKept && <Notice id="account.notKept">{t('acc.dialog.notKept')} {t('acc.dialog.continueAnyway')}</Notice>}
      <label className="home-rise flex items-start gap-2.5 py-1 text-xs text-fg cursor-pointer" style={{ animationDelay: '160ms' }}>
        <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} data-testid="sign-in-accept" className="mt-0.5 w-4 h-4 shrink-0 accent-teal" />
        {/* a new tab: reading the policy must not close the dialog or the work */}
        <span>{t('acc.dialog.accept')} <a href={PRIVACY_PATH} target="_blank" rel="noopener noreferrer" className="text-teal underline">{t('acc.dialog.policy')}</a>.</span>
      </label>
      <div className="home-rise flex flex-col gap-2" style={{ animationDelay: '240ms' }}>
        {providers.providers.map((p) => <ProviderButton key={p} provider={p} disabled={!accepted || unsaved || leaving} onClick={() => void go(p)} />)}
      </div>
      <p role="status" className="home-rise text-[11px] leading-snug text-muted" style={{ animationDelay: '320ms' }}>
        {leaving ? t('acc.dialog.leaving') : !accepted ? t('acc.dialog.acceptFirst') : <>{t(keepKey(window.location.pathname))} <InfoTip label={t('acc.dialog.keepLabel')}>{t('acc.dialog.keepMore')}</InfoTip></>}
      </p>
    </Modal>
  )
}
