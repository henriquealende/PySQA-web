/** Once in Layout: the sign-in dialog, the renewed acceptance of the policy and the message of a sign-in that failed. */
import { useState } from 'react'
import { useLocation } from 'react-router'
import Modal from './Modal'
import SignInDialog from './SignInDialog'
import GateDialog from './GateDialog'
import OfferDialog from './OfferDialog'
import '../../api/accountGate'     // registers what continues after a sign-in (#383)
import { useSignOut } from './useSignOut'
import Notice from '../Notice'
import { useAccount } from '../../store/useAccount'
import { acceptPolicy, SignedOutError } from '../../api/accountApi'
import { messageOf } from '../../api/errors'
import { toast } from '../../store/useToast'
import { useBusyWhile } from '../../store/useBusy'
import { needsConsent } from '../../utils/account'
import { PRIVACY_PATH } from '../../utils/privacy'
import { useT } from '../../i18n'

const loadedAt = String(Date.now())       // the notice of one return is not the notice of the next

export function LoginErrorNotice() {
  const t = useT()
  const { loginError, status, me, openSignIn, clearLoginError } = useAccount()
  if (!loginError) return null
  return (
    <div className="px-3 pt-2 shrink-0">
      <Notice id="account.login" signature={`${loginError}.${loadedAt}`} tone={loginError === 'login_cancelled' ? 'info' : 'warn'} testId="login-error"
        actions={status === 'on' && !me && (
          <button type="button" className="underline whitespace-nowrap" onClick={() => { clearLoginError(); openSignIn() }}>{t('acc.error.retry')}</button>
        )}>
        {t(`acc.error.${loginError}`)}
      </Notice>
    </div>
  )
}

function ConsentDialog() {
  const t = useT()
  const { me, setMe, setConsentLater } = useAccount()
  const signOut = useSignOut()
  const [busy, setBusy] = useState(false)
  useBusyWhile(busy, t('busy.account'))
  const accept = async () => {
    setBusy(true)
    try { setMe(await acceptPolicy(me!.policy_version)) } catch (e) {
      if (e instanceof SignedOutError) setMe(null)
      toast.error(messageOf(e))
    } finally { setBusy(false) }
  }
  return (
    <Modal title={t('acc.consent.title')} onClose={setConsentLater} testId="consent-dialog">
      <p className="text-xs leading-relaxed text-fg-soft">{t('acc.consent.body', { version: me!.policy_version })}</p>
      <a href={PRIVACY_PATH} target="_blank" rel="noopener noreferrer" className="text-xs text-teal underline self-start">{t('acc.dialog.policy')}</a>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={() => void signOut()}>{t('acc.signOut')}</button>
        <button type="button" className="btn btn-secondary" onClick={setConsentLater}>{t('acc.consent.later')}</button>
        <button type="button" className="btn btn-primary" onClick={() => void accept()} disabled={busy} data-testid="consent-accept">{t('acc.consent.accept')}</button>
      </div>
    </Modal>
  )
}

export default function AccountHost() {
  const { status, me, dialog, consentLater } = useAccount()
  const onPolicy = useLocation().pathname.startsWith(PRIVACY_PATH)
  if (status !== 'on') return null
  return (
    <>
      {!dialog && !me && <GateDialog />}
      {dialog && !me && <SignInDialog />}
      {me && !needsConsent(me) && <OfferDialog key={me.created_at} account={me.created_at} />}
      {needsConsent(me) && !consentLater && !onPolicy && <ConsentDialog />}
    </>
  )
}
